#!/usr/bin/env node
/**
 * The decisions action.yml makes: `plan` settles which port a run builds, where it goes and whether the run may
 * publish it, `companions` lists the other repositories that port is built with, and `verify` checks the finished
 * tree before anything signs in to AWS. `plan` runs before any port's documentation is laid out, so it knows a port
 * only by the repository that owns its address.
 */
import { appendFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { LEAN_EXPORTER } from '../site/src/lib/lean-revisions.ts'
import { checkoutIdentity } from './lib/checkout-identity.mjs'
import { readConfig, registry } from './port-docs.mjs'

const DOCS = 'libtmux/docs'
const fail = (message) => { throw new Error(message) }

export function plan(env) {
  const port = env.INPUT_PORT
  const repo = registry()[port] ?? fail(`unknown port '${port}'`)
  if (!/^[0-9a-f]{40}$/.test(env.ACTION_REF ?? '')) fail(`pin ${DOCS} to a full commit, not '${env.ACTION_REF}'`)
  if (!['true', 'false'].includes(env.INPUT_PUBLISH)) fail(`publish must be true or false, not '${env.INPUT_PUBLISH}'`)
  if (!/^https:\/\/[a-z0-9.-]+$/.test(env.INPUT_SITE)) fail(`site must be an https origin, not '${env.INPUT_SITE}'`)
  const source = resolve(env.INPUT_PATH)
  const { repository, sha, dirty } = checkoutIdentity(source)
  if (repository !== repo) fail(`${port} is built from ${repo}, not ${repository}`)
  const publish = env.INPUT_PUBLISH === 'true'
  const pull = env.INPUT_PULL_REQUEST
  if (pull && !/^[1-9][0-9]*$/.test(pull)) fail(`expected a pull request's number, not '${pull}'`)
  if (publish) {
    if (env.GITHUB_REPOSITORY !== repo) fail(`only ${repo} publishes ${port}`)
    if (pull || /^pull_request/.test(env.GITHUB_EVENT_NAME)) fail('a pull request builds the site; it does not publish it')
    const worker = env.INPUT_CLOUDFLARE_WORKER
    if (!env.INPUT_ROLE_ARN !== !env.INPUT_BUCKET) fail('publishing to AWS needs role-arn and bucket')
    if (!env.INPUT_BUCKET && !worker) fail('publishing needs role-arn and bucket, or cloudflare-worker')
    if (worker && !/^[a-z0-9][a-z0-9-]*$/.test(worker)) fail(`'${worker}' is not a Worker's name`)
    if (dirty) fail(`${source} has uncommitted changes, so no commit describes what would be published`)
  }
  // A pull request's pages name the address its preview would have, so the tree that was checked can be the one that is
  // previewed. portTree() in ports.ts gives the same folder.
  const prefix = pull ? `pr-${port}-${pull}` : port
  return { port, prefix, version: pull ? `pr-${pull}` : 'latest', kind: pull ? 'pr' : 'trunk', url: `${env.INPUT_SITE}/${prefix}/`,
    publish, source, 'source-sha': sha, 'docs-sha': env.ACTION_REF }
}

/** The variables the generators find another repository's checkout by. */
const COMPANIONS = {
  'tmux-python/tmuxp': 'LIBTMUX_DOCS_WORKSPACE_PY',
  'tmux-python/libtmux-mcp': 'LIBTMUX_DOCS_MCP_PY',
}

/** Each line names the variable a checkout is found by, its repository and its commit. */
export function companions(slug, source) {
  if (slug === 'lean') return [['LIBTMUX_DOCS_CHECKOUT_LEAN_EXPORTER', registry().lean, LEAN_EXPORTER]]
  return Object.entries(readConfig(join(source, 'docs')).companions).map(([repository, sha]) => {
    if (!COMPANIONS[repository]) fail(`nothing in this build reads ${repository}`)
    if (!/^[0-9a-f]{40}$/.test(sha)) fail(`name ${repository} by a full commit, not '${sha}'`)
    return [COMPANIONS[repository], repository, sha]
  })
}

async function main([command, tree]) {
  const env = process.env
  if (command === 'plan') {
    appendFileSync(env.GITHUB_OUTPUT, Object.entries(plan(env)).map(([name, value]) => `${name}=${value}\n`).join(''))
  } else if (command === 'companions') {
    process.stdout.write(companions(env.PORT, env.SOURCE).map((line) => `${line.join(' ')}\n`).join(''))
  } else if (command === 'verify') {
    const { verifyBuild } = await import('./publication-provenance.mjs')
    verifyBuild(tree, { port: env.PORT, version: env.DOCS_VERSION, prefix: env.PREFIX, repository: registry()[env.PORT],
      sourceSha: env.SOURCE_SHA, publisherRepository: DOCS, publisherSha: env.DOCS_SHA })
  } else fail(`unknown command: ${command}`)
}

try { await main(process.argv.slice(2)) } catch (error) {
  console.error(`::error::${error.message}`)
  process.exit(1)
}
