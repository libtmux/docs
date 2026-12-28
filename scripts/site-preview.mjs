#!/usr/bin/env node
// Previews of pull requests: this repository's site at pr-<n>/ in the
// documentation bucket, and a port's tree at pr-<port>-<n>/.
//
// preview.yml publishes the first when a maintainer asks; pr-preview-cleanup.yml
// deletes it when its time is up or its pull request closes. The port's
// workflow publishes the second with preview/action.yml, and the bucket's own
// rule deletes it.
//
//   request           check who asked and for what, and find the tested build
//   request-port      the same for one port, from the port's own repository
//   current           stop unless the pull request is still open at that build
//   keep DIR          drop every tree under DIR except $PORT and the shared pages
//   empty [FOLDER]    delete everything under pr-$PR/, or under a port's preview
//   due               print the previews to delete, as a JSON list of numbers
//   clean             delete pr-$PR/ if it is due, or always with FORCE=true
//
// A preview's expiry is the name of an object in it. The cleanup role can list
// the bucket but not read from it.

import { execFile, execFileSync } from 'node:child_process'
import { appendFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'

/** The repository that owns each port. Not ports.ts, which exists only once a build has laid the ports' docs out. */
const PORTS = JSON.parse(readFileSync(new URL('../site/src/data/ports.json', import.meta.url), 'utf8'))

const DAY = 86_400
const MAX_DAYS = 7
// S3 deletes at most this many objects in one call.
const BATCH = 1000
const PARALLEL_BATCHES = 4

function fail(message) {
  throw new Error(`site-preview: ${message}`)
}

function pullNumber(value) {
  if (!/^[1-9][0-9]*$/.test(value ?? '')) fail(`expected a pull request number, not ${JSON.stringify(value)}`)
  return Number(value)
}

function knownPort(port) {
  if (!Object.hasOwn(PORTS, port)) fail(`unknown port ${JSON.stringify(port)}`)
}

/** The object whose name says when a preview expires, in Unix seconds. */
export const expiryKey = (pr, expires) => `pr-${pr}/_preview/expires-${expires}.json`

/**
 * The build a preview request may publish. `workflow` and `artifact` name what tested and kept it. `days` is for a
 * preview that carries its own expiry, and `defaultBranch` for a workflow that no role ties to one branch.
 *
 * @param {{ pr: string, actor: string, repository: string, days?: string, port?: string, ref?: string, defaultBranch?: string, workflow?: string, artifact?: string }} asked
 * @param {{ gh: (path: string) => any, now: number }} world
 */
export function resolveRequest(asked, { gh, now }) {
  const { workflow = 'test.yml', artifact = 'preview-dist' } = asked
  if (asked.defaultBranch !== undefined && asked.ref !== `refs/heads/${asked.defaultBranch}`) fail(`start this workflow from ${asked.defaultBranch}, not ${asked.ref}`)
  if (!/^[A-Za-z0-9][A-Za-z0-9-]*(\[bot\])?$/.test(asked.actor)) fail('expected an account name')
  const pr = pullNumber(asked.pr)
  if (asked.days !== undefined && (!/^[0-9]$/.test(asked.days) || Number(asked.days) < 1 || Number(asked.days) > MAX_DAYS)) fail(`a preview lasts 1 to ${MAX_DAYS} days`)
  if (asked.port) knownPort(asked.port)

  // Anyone with write access can start a workflow, so the role decides.
  const role = gh(`repos/${asked.repository}/collaborators/${asked.actor}/permission`).role_name
  if (role !== 'maintain' && role !== 'admin') fail(`only a maintainer or an administrator can publish a preview; ${asked.actor} has the role ${role}`)

  const pull = gh(`repos/${asked.repository}/pulls/${pr}`)
  if (pull.state !== 'open') fail(`pull request ${pr} is not open`)
  if (pull.head.repo?.full_name !== asked.repository) fail(`pull request ${pr} comes from a fork`)
  const head = pull.head.sha

  const runs = gh(`repos/${asked.repository}/actions/workflows/${workflow}/runs?event=pull_request&status=success&head_sha=${head}&per_page=20`).workflow_runs
  const run = runs.find(({ pull_requests: pulls }) => pulls.some(({ number }) => number === pr))
  if (!run) fail(`pull request ${pr} has no passing test run at ${head}; wait for it, or run the checks again`)
  const build = gh(`repos/${asked.repository}/actions/runs/${run.id}/artifacts?name=${artifact}`).artifacts.find(({ expired }) => !expired)
  if (!build) fail(`run ${run.id}'s build is no longer kept; run its checks again`)

  return { head, 'run-id': run.id, 'artifact-id': build.id, ...(asked.days === undefined ? {} : { expires: now + Number(asked.days) * DAY }) }
}

/** Stop unless the pull request is still open at the commit that was tested. */
export function checkCurrent({ pr, head, repository }, { gh }) {
  const pull = gh(`repos/${repository}/pulls/${pullNumber(pr)}`)
  if (pull.state !== 'open' || pull.head.sha !== head) fail(`pull request ${pr} closed or changed since ${head} was tested`)
}

/** Drop every port's tree but one, and tmux's documents, from a built site. */
export function keepOnly(dist, port) {
  knownPort(port)
  for (const tree of [...Object.keys(PORTS), 'tmux']) {
    if (tree !== port) rmSync(join(dist, tree), { recursive: true, force: true })
  }
}

const list = async (aws, bucket, prefix, ...rest) =>
  await aws(['s3api', 'list-objects-v2', '--bucket', bucket, '--prefix', prefix, ...rest]) ?? []

const listKeys = (aws, bucket, prefix) => list(aws, bucket, prefix, '--query', 'Contents[].Key')

/** Whether a preview's pull request is closed or its newest expiry has passed. */
async function isDue(pr, { bucket, repository }, { gh, aws, now }) {
  if (gh(`repos/${repository}/pulls/${pr}`).state !== 'open') return true
  const names = await listKeys(aws, bucket, `pr-${pr}/_preview/expires-`)
  const expiries = names.map((name) => Number(/expires-(\d+)\.json$/.exec(name)?.[1])).filter(Number.isFinite)
  return expiries.length > 0 && Math.max(...expiries) <= now
}

/** The numbers of the previews to delete. */
export async function due(where, world) {
  const numbers = []
  // The role may list pr-1*, pr-2* and so on, never pr-*, which would reach
  // the ports' previews at pr-<port>-<n>/.
  for (let digit = 1; digit <= 9; digit += 1) {
    const folders = await list(world.aws, where.bucket, `pr-${digit}`, '--delimiter', '/', '--query', 'CommonPrefixes[].Prefix')
    for (const folder of folders) {
      const pr = /^pr-([1-9][0-9]*)\/$/.exec(folder)?.[1]
      if (pr) numbers.push(Number(pr))
    }
  }
  const result = []
  for (const pr of numbers.sort((a, b) => a - b)) {
    try {
      if (await isDue(pr, where, world)) result.push(pr)
    } catch (error) {
      console.error(`::warning::pr-${pr} was left alone: ${error.message.split('\n')[0]}`)
    }
  }
  return result
}

/** Delete everything under pr-<n>/ and return how many files that was. */
export const empty = async (pr, where, world) => emptyFolder(`pr-${pullNumber(pr)}`, where, world)

/** Delete everything in a preview's folder, `pr-12` or a port's `pr-go-12`, and return how many files that was. */
export async function emptyFolder(folder, { bucket }, { aws }) {
  const port = /^pr-(?:([a-z]+)-)?[1-9][0-9]*$/.exec(folder) ?? fail(`${JSON.stringify(folder)} is not a preview's folder`)
  if (port[1]) knownPort(port[1])
  const keys = await listKeys(aws, bucket, `${folder}/`)
  const batches = []
  for (let start = 0; start < keys.length; start += BATCH) batches.push(keys.slice(start, start + BATCH))
  const scratch = mkdtempSync(join(tmpdir(), 'site-preview-'))
  try {
    await Promise.all(Array.from({ length: PARALLEL_BATCHES }, async (_, worker) => {
      const request = join(scratch, `${worker}.json`)
      for (let batch = batches.shift(); batch; batch = batches.shift()) {
        writeFileSync(request, JSON.stringify({ Objects: batch.map((Key) => ({ Key })), Quiet: true }))
        // S3 answers 200 for a batch it only partly deleted.
        const refused = (await aws(['s3api', 'delete-objects', '--bucket', bucket, '--delete', `file://${request}`]))?.Errors ?? []
        if (refused.length) fail(`could not delete ${refused.length} files, such as ${refused[0].Key}: ${refused[0].Code}`)
      }
    }))
  } finally {
    rmSync(scratch, { recursive: true, force: true })
  }
  return keys.length
}

/** Empty a preview that is still due, or any preview when forced. */
export async function clean(pr, where, world) {
  if (!where.force && !await isDue(pullNumber(pr), where, world)) return 0
  return empty(pr, where, world)
}

const LARGE_OUTPUT = { encoding: 'utf8', maxBuffer: 512 * 1024 * 1024 }

/** @param {string} path */
const gh = (path) => JSON.parse(execFileSync('gh', ['api', path], LARGE_OUTPUT))

/** @param {string[]} args */
const aws = async (args) => {
  const { stdout } = await promisify(execFile)('aws', [...args, '--output', 'json'], LARGE_OUTPUT)
  return stdout.trim() ? JSON.parse(stdout) : null
}

async function main([command, directory]) {
  const env = process.env
  const world = { gh, aws, now: Math.floor(Date.now() / 1000) }
  const where = { bucket: env.BUCKET, repository: env.GITHUB_REPOSITORY, force: env.FORCE === 'true' }
  switch (command) {
    case 'request': {
      const build = resolveRequest({
        pr: env.PR, days: env.DAYS, port: env.PORT ?? '', actor: env.GITHUB_TRIGGERING_ACTOR,
        repository: env.GITHUB_REPOSITORY, ref: env.GITHUB_REF, defaultBranch: env.DEFAULT_BRANCH,
      }, world)
      appendFileSync(env.GITHUB_OUTPUT, Object.entries(build).map(([name, value]) => `${name}=${value}\n`).join(''))
      return `pr-${env.PR} from run ${build['run-id']} at ${build.head}, until ${new Date(build.expires * 1000).toISOString()}`
    }
    case 'request-port': {
      knownPort(env.PORT)
      if (PORTS[env.PORT] !== env.GITHUB_REPOSITORY) fail(`only ${PORTS[env.PORT]} previews ${env.PORT}`)
      const workflow = /\/([\w.-]+)@/.exec(env.GITHUB_WORKFLOW_REF)?.[1] ?? fail('expected the workflow that runs this')
      const build = resolveRequest({
        pr: env.PR, actor: env.GITHUB_TRIGGERING_ACTOR, repository: env.GITHUB_REPOSITORY, workflow, artifact: `docs-${env.PORT}`,
      }, world)
      const prefix = `pr-${env.PORT}-${env.PR}`
      appendFileSync(env.GITHUB_OUTPUT, Object.entries({ ...build, prefix }).map(([name, value]) => `${name}=${value}\n`).join(''))
      return `${prefix} from run ${build['run-id']} at ${build.head}`
    }
    case 'current': return checkCurrent({ pr: env.PR, head: env.HEAD, repository: env.GITHUB_REPOSITORY }, world)
    case 'keep': return keepOnly(directory, env.PORT)
    case 'empty': return `deleted ${await (directory ? emptyFolder(directory, where, world) : empty(env.PR, where, world))} files`
    case 'due': return JSON.stringify(await due(where, world))
    case 'clean': return `deleted ${await clean(env.PR, where, world)} files`
    default: return fail(`unknown command ${command}`)
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main(process.argv.slice(2)).then((line) => { if (line) console.log(line) }, (error) => {
    console.error(`::error::${error.message}`)
    process.exitCode = 1
  })
}
