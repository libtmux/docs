#!/usr/bin/env node
// Plan a publish.yml dispatch: which reviewed port workflows and inputs to use.
// One dispatch publishes any set of ports. `latest` builds each port's default
// branch; any other ref is one port's exact source. Either way it becomes the
// port's one tree.
//
// Dispatch capability and the caller branch come from the port catalog.
// User-selected source refs never choose which workflow revision executes.
//
// Prints the matrix as JSON on stdout and a Markdown table on stderr.

import { execFileSync } from 'node:child_process'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')

function fail(message) {
  throw new Error(`publish-plan: ${message}`)
}

/**
 * The dispatches one publish.yml run makes.
 *
 * @param {{ ports: string, ref: string }} inputs
 * @param {readonly { slug: string, repo: string, docsDispatch?: { workflow: string, ref?: string, language?: string } }[]} catalog
 * @param {(repo: string) => string} defaultBranchOf
 */
export function plan(inputs, catalog, defaultBranchOf) {
  const dispatchable = catalog.filter((port) => port.docsDispatch)
  const wanted = inputs.ports.trim() === 'all'
    ? dispatchable
    : inputs.ports.split(',').map((slug) => slug.trim()).filter(Boolean).map((slug) => {
      const port = catalog.find((candidate) => candidate.slug === slug)
      if (!port) fail(`unknown port ${slug}`)
      if (!dispatchable.includes(port)) fail(`${slug} has no dispatchable docs workflow`)
      return port
    })
  if (wanted.length === 0) fail('no ports selected')

  const ref = inputs.ref.trim()
  if (!ref) fail('source ref is required')
  if (ref !== 'latest' && wanted.length !== 1) fail(`an exact ref (${ref}) names one port's source; select one port`)

  const entries = []
  const branches = new Map()
  for (const port of wanted) {
    const repository = /^([A-Za-z0-9][A-Za-z0-9-]*)\/([A-Za-z0-9_.-]+)$/.exec(port.repo)
    if (!repository) fail(`invalid repository for ${port.slug}: ${port.repo}`)
    const dispatch = port.docsDispatch
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]*\.ya?ml$/.test(dispatch.workflow)) {
      fail(`invalid docs workflow for ${port.slug}: ${dispatch.workflow}`)
    }
    if (dispatch.ref !== undefined && !/^[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(dispatch.ref)) {
      fail(`invalid docs workflow ref for ${port.slug}: ${dispatch.ref}`)
    }
    if (dispatch.language !== undefined && dispatch.language !== port.slug) {
      fail(`docs language for ${port.slug} must select itself`)
    }
    if (!branches.has(port.repo)) branches.set(port.repo, defaultBranchOf(port.repo))
    const defaultBranch = branches.get(port.repo)
    entries.push({ port: port.slug, repo: port.repo, repoOwner: repository[1], repoName: repository[2],
      workflow: dispatch.workflow, dispatchRef: dispatch.ref ?? defaultBranch, language: dispatch.language ?? '',
      sourceRef: ref === 'latest' ? defaultBranch : ref })
  }
  return entries
}

/** The Markdown summary of a plan. */
export function summary(entries, dryRun) {
  const rows = entries.map((e) =>
    `| ${e.port} | \`${e.repo}/${e.workflow}@${e.dispatchRef}\` | \`${e.sourceRef}\` |`)
  return [
    `### ${dryRun ? 'Dry run: would publish' : 'Publishing'} ${entries.length} port(s)`,
    '',
    '| Port | Caller | Source |',
    '| --- | --- | --- |',
    ...rows,
    '',
  ].join('\n')
}

function defaultBranchOf(repo) {
  const url = `https://github.com/${repo}`
  const head = execFileSync('git', ['ls-remote', '--symref', url, 'HEAD'], { encoding: 'utf8' })
  const defaultBranch = /^ref: refs\/heads\/(\S+)\s+HEAD$/m.exec(head)?.[1]
  if (!defaultBranch) fail(`cannot read ${repo}'s default branch`)
  return defaultBranch
}

async function main() {
  const env = process.env
  const { PORTS } = await import(resolve(root, 'site/src/lib/ports.ts'))
  const entries = plan({ ports: env.INPUT_PORTS ?? 'all', ref: env.INPUT_REF ?? 'latest' }, PORTS, defaultBranchOf)
  process.stdout.write(`${JSON.stringify({ include: entries })}\n`)
  process.stderr.write(summary(entries, env.INPUT_DRY_RUN !== 'false'))
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((error) => {
    process.stderr.write(`${error.message}\n`)
    process.exit(1)
  })
}
