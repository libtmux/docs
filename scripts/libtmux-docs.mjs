#!/usr/bin/env node
/**
 * Write a port's documentation with the site running beside it.
 *
 *   npx github:libtmux/docs dev [PORT] [--docs DIR] [--listen N] [--offline]
 *
 * or, with a clone of this repository, `node ../docs/scripts/libtmux-docs.mjs dev`.
 *
 * Run in the port's checkout. Pages, data and overrides come from its docs folder, and a change to any of them shows in
 * the browser. The API reference and everything else a build makes from the port's source come from what the port last
 * published, so this needs none of the port's own toolchain. PORT is needed only where docs/libtmux-docs.toml describes
 * several. --offline uses the published data an earlier run kept.
 */
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, watch } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const cache = join(process.env.XDG_CACHE_HOME || join(homedir(), '.cache'), 'libtmux-docs')
const fail = (message) => { console.error(`libtmux-docs: ${message}`); process.exit(1) }

/**
 * npm leaves the lockfile out, Node reads no TypeScript inside node_modules, and Astro builds in its own folder. So a
 * copy that npm installed fetches the whole of its commit, once.
 */
async function unpacked() {
  const at = here.lastIndexOf(`${sep}node_modules${sep}`)
  if (at < 0) return here
  const { packages } = JSON.parse(readFileSync(join(here.slice(0, at), 'node_modules/.package-lock.json'), 'utf8'))
  const resolved = packages[here.slice(at + 1).replaceAll(sep, '/')]?.resolved
  const [, repository, commit] = /github\.com[/:]([^#]+?)(?:\.git)?#([0-9a-f]{40})$/.exec(resolved ?? '') ?? fail(`npm does not say which commit it installed: ${resolved}`)
  const target = join(cache, commit)
  if (existsSync(target)) return target
  const partial = `${target}.${process.pid}`
  mkdirSync(partial, { recursive: true })
  const response = await fetch(`https://codeload.github.com/${repository}/tar.gz/${commit}`)
  if (!response.ok) fail(`could not download ${repository} at ${commit}: HTTP ${response.status}`)
  const { status } = spawnSync('tar', ['-xzf', '-', '--strip-components=1', '-C', partial], { input: Buffer.from(await response.arrayBuffer()), stdio: ['pipe', 'inherit', 'inherit'] })
  if (status !== 0) fail('could not unpack the site')
  renameSync(partial, target)
  return target
}

function install(root) {
  if (existsSync(join(root, 'node_modules/.modules.yaml'))) return
  const { packageManager } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
  const args = ['install', '--frozen-lockfile', '--prefer-offline']
  const own = spawnSync('pnpm', ['--version'], { encoding: 'utf8' }).status === 0
  const { status } = own ? spawnSync('pnpm', args, { cwd: root, stdio: 'inherit' }) : spawnSync('npx', ['--yes', packageManager, ...args], { cwd: root, stdio: 'inherit' })
  if (status !== 0) fail('could not install the site\'s dependencies')
}

const [command, ...rest] = process.argv.slice(2)
const option = (name, fallback) => (rest.includes(name) ? rest[rest.indexOf(name) + 1] : fallback)
if (command !== 'dev') fail('usage: libtmux-docs dev [PORT] [--docs DIR] [--listen N] [--offline]')

const root = await unpacked()
install(root)
const { lay, readConfig } = await import(join(root, 'scripts/port-docs.mjs'))
const docs = resolve(option('--docs', 'docs'))
let slugs
try { ({ slugs } = readConfig(docs)) } catch (error) { fail(error.message) }
const named = rest.find((arg, index) => !arg.startsWith('--') && !['--docs', '--listen'].includes(rest[index - 1]))
const port = named ?? (slugs.length === 1 ? slugs[0] : fail(`${docs} describes ${slugs.join(', ')}; name one`))
const site = process.env.LIBTMUX_DOCS_SITE || 'https://libtmux.org'
const bundles = join(cache, 'published', new URL(site).host)
const env = { ...process.env, LIBTMUX_DOCS_SITE: site, LIBTMUX_DOCS_PORT: port, LIBTMUX_DOCS_ROOT: '/', LIBTMUX_DOCS_BASE: `/${port}/`,
  LIBTMUX_DOCS_VERSION: 'latest', LIBTMUX_DOCS_VERSION_KIND: 'trunk', ASTRO_TELEMETRY_DISABLED: '1' }
const node = (script, ...args) => { if (spawnSync(process.execPath, [join(root, 'scripts', script), ...args], { env, stdio: ['ignore', 'ignore', 'inherit'] }).status !== 0) fail(`${script} failed`) }

if (!rest.includes('--offline')) {
  mkdirSync(cache, { recursive: true })
  const fresh = `${bundles}.${process.pid}`
  node('fetch-published.mjs', fresh, '--data')
  rmSync(bundles, { recursive: true, force: true })
  renameSync(fresh, bundles)
} else if (!existsSync(bundles)) fail('nothing is kept from an earlier run; leave out --offline once')

const layOut = () => lay({ root, own: port, docs, bundles, dev: true })
const { absent } = layOut()
if (absent.length) console.log(`libtmux-docs: without ${absent.join(', ')}, whose published data this version cannot read`)
rmSync(join(root, 'site/src/content/docs/_staged'), { recursive: true, force: true })
const derive = () => { node('gen-example-sources.mjs'); node('gen-workspace-entities.mjs'); node('gen-mentions.mjs') }
node('stage-port-docs.mjs', '--cached')
derive()

// Without --ignore-lock, Astro allows one server for each copy of the site, and hides it when an AI agent starts it.
console.log(`libtmux-docs: starting ${port} from ${docs}`)
const server = spawn(process.execPath, [join(root, 'site/node_modules/astro/bin/astro.mjs'), 'dev', '--ignore-lock', '--port', option('--listen', '4321')],
  { cwd: join(root, 'site'), env, stdio: 'inherit' })
let waiting
const watcher = watch(docs, { recursive: true }, () => {
  clearTimeout(waiting)
  waiting = setTimeout(() => { try { layOut() } catch (error) { console.error(`libtmux-docs: ${error.message}`) } }, 50)
})
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => server.kill(signal))
server.on('exit', (code) => { watcher.close(); process.exit(code ?? 0) })
