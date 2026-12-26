#!/usr/bin/env node
/**
 * The decisions action.yml makes: `plan` settles which port a run builds, where it goes and whether the run may
 * publish it, `companions` lists the other repositories that port is built with, and `verify` checks the finished
 * tree before anything signs in to AWS.
 */
import { appendFileSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { LEAN_EXPORTER } from '../site/src/lib/lean-revisions.ts'
import { PORT_BY_SLUG, portTree } from '../site/src/lib/ports.ts'
import { checkoutIdentity, verifyBuild } from './publication-provenance.mjs'

const DOCS = 'libtmux/docs'
const fail = (message) => { throw new Error(message) }

export function plan(env) {
  const port = PORT_BY_SLUG[env.INPUT_PORT] ?? fail(`unknown port '${env.INPUT_PORT}'`)
  if (!/^[0-9a-f]{40}$/.test(env.ACTION_REF ?? '')) fail(`pin ${DOCS} to a full commit, not '${env.ACTION_REF}'`)
  if (!['true', 'false'].includes(env.INPUT_PUBLISH)) fail(`publish must be true or false, not '${env.INPUT_PUBLISH}'`)
  if (!/^https:\/\/[a-z0-9.-]+$/.test(env.INPUT_SITE)) fail(`site must be an https origin, not '${env.INPUT_SITE}'`)
  const source = resolve(env.INPUT_PATH)
  const { repository, sha, dirty } = checkoutIdentity(source)
  if (repository !== port.repo) fail(`${port.slug} is built from ${port.repo}, not ${repository}`)
  const publish = env.INPUT_PUBLISH === 'true'
  if (publish) {
    if (env.GITHUB_REPOSITORY !== port.repo) fail(`only ${port.repo} publishes ${port.slug}`)
    if (/^pull_request/.test(env.GITHUB_EVENT_NAME)) fail('a pull request builds the site; it does not publish it')
    if (!env.INPUT_ROLE_ARN || !env.INPUT_BUCKET) fail('publishing needs role-arn and bucket')
    if (dirty) fail(`${source} has uncommitted changes, so no commit describes what would be published`)
  }
  const prefix = portTree(port.slug, 'latest').slice(0, -1)
  return { port: port.slug, prefix, url: `${env.INPUT_SITE}/${prefix}/`, publish, source, 'source-sha': sha, 'docs-sha': env.ACTION_REF }
}

/** Each line names the variable a checkout is found by, its repository and its commit. */
export function companions(slug) {
  const { repo } = PORT_BY_SLUG[slug]
  if (slug === 'lean') return [['LIBTMUX_DOCS_CHECKOUT_LEAN_EXPORTER', repo, LEAN_EXPORTER]]
  if (slug !== 'py') return []
  // tmuxp and libtmux-mcp are documented beside libtmux, at the commits this revision's models describe.
  const { sources } = JSON.parse(readFileSync(new URL('../site/src/data/api/py.json', import.meta.url), 'utf8'))
  return sources.filter((source) => source.product !== 'core')
    .map((source) => [`LIBTMUX_DOCS_${source.product.toUpperCase()}_PY`, source.repo, source.extractedRevision ?? source.revision])
}

function main([command, tree]) {
  const env = process.env
  if (command === 'plan') {
    appendFileSync(env.GITHUB_OUTPUT, Object.entries(plan(env)).map(([name, value]) => `${name}=${value}\n`).join(''))
  } else if (command === 'companions') {
    process.stdout.write(companions(env.PORT).map((line) => `${line.join(' ')}\n`).join(''))
  } else if (command === 'verify') {
    verifyBuild(tree, { port: env.PORT, version: 'latest', prefix: env.PREFIX, repository: PORT_BY_SLUG[env.PORT].repo,
      sourceSha: env.SOURCE_SHA, publisherRepository: DOCS, publisherSha: env.DOCS_SHA })
  } else fail(`unknown command: ${command}`)
}

try { main(process.argv.slice(2)) } catch (error) {
  console.error(`::error::${error.message}`)
  process.exit(1)
}
