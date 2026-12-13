#!/usr/bin/env node
// Run several ports' Astro dev servers behind one local origin.
//
//   pnpm dev:ports rs go ts --worktree go=../docs-go --worktree ts=../docs-ts --worktree root=../docs-root
//
// Each port's dev server serves only its own tree, so the language picker and
// the cross-port links need a proxy in front. Routing lives in
// lib/dev-ports-routing.mjs. This file plans the servers, starts them on free
// internal ports, runs the proxy, and stops every child on SIGINT or SIGTERM.
//
// Standard output carries the URL and the servers' own output, each line
// prefixed with the server's name. Standard error carries diagnostics. The
// exit status is 0 after a signal, and 1 when a server fails to start or
// exits first.

import { spawn } from 'node:child_process'
import { existsSync, readFileSync, realpathSync } from 'node:fs'
import http from 'node:http'
import net from 'node:net'
import { basename, dirname, join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { PORTS } from '../site/src/lib/ports.ts'
import { checkoutCandidates, checkoutVariable } from './lib/port-checkout.mjs'
import { allowedRequest, notBuiltPage, portCookie, route, upstreamHeaders } from './lib/dev-ports-routing.mjs'

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const DEFAULT_LISTEN = 4322
const STARTUP_MS = 180_000
const KILL_AFTER_MS = 5_000
const SIGNALS = ['SIGINT', 'SIGTERM']

const USAGE = `Usage: pnpm dev:ports <port>... [options]

Run the named ports' dev servers and the root shell behind one address.

  <port>               A port slug from site/src/lib/ports.ts, such as rs, go or ts.
  --worktree NAME=DIR  Run NAME's server in DIR, another checkout of this
                       repository. NAME is a port slug or "root". Repeatable.
                       At most one server may use this checkout.
  --listen PORT        Port of the one address (default ${DEFAULT_LISTEN}).
  --no-root            Do not start the root shell. The assembled site in
                       _site/, when present, serves the shared pages.
  -h, --help           Print this help.
`

function fail(message) {
  throw new Error(`dev:ports: ${message}`)
}

/**
 * @param {string[]} argv
 */
export function parseArgs(argv) {
  const options = { slugs: [], worktrees: {}, listen: DEFAULT_LISTEN, root: true, help: false }
  for (let i = 0; i < argv.length; i += 1) {
    const argument = argv[i]
    if (argument === '-h' || argument === '--help') options.help = true
    else if (argument === '--no-root') options.root = false
    else if (argument === '--listen') {
      const value = argv[++i]
      options.listen = Number(value)
      if (!Number.isInteger(options.listen) || options.listen < 1 || options.listen > 65535) fail(`--listen takes a port from 1 to 65535, not "${value}"`)
    } else if (argument === '--worktree') {
      const [name, ...rest] = (argv[++i] ?? '').split('=')
      if (!name || !rest.length || !rest.join('=')) fail('--worktree takes NAME=DIR, such as --worktree go=../docs-go')
      options.worktrees[name] = rest.join('=')
    } else if (argument.startsWith('-')) fail(`unknown option ${argument}\n\n${USAGE}`)
    else options.slugs.push(argument)
  }
  if (!options.help && !options.slugs.length) fail(`name at least one port\n\n${USAGE}`)
  return options
}

const realpathOrSelf = (path) => {
  try { return realpathSync(path) } catch { return resolve(path) }
}

/**
 * The environment a port's dev server needs to serve `/en/<slug>/latest/`,
 * and the root shell's for `/en/`.
 */
const serverEnv = (name, checkout) => name === 'root'
  ? {
    LIBTMUX_DOCS_PORT: '',
    LIBTMUX_DOCS_BASE: '/en/',
    LIBTMUX_DOCS_ROOT: '/en/',
    LIBTMUX_DOCS_LOCALE: 'en',
    LIBTMUX_DOCS_PORT_ROOT: '/en',
    LIBTMUX_DOCS_SKIP_PAGEFIND: 'true',
  }
  : {
    LIBTMUX_DOCS_PORT: name,
    LIBTMUX_DOCS_BASE: `/en/${name}/latest/`,
    LIBTMUX_DOCS_ROOT: '/en',
    LIBTMUX_DOCS_PORT_ROOT: '/en',
    ...(checkout ? { [checkoutVariable(name)]: checkout } : {}),
  }

/**
 * Decide what runs where, before anything starts.
 *
 * Servers cannot share a checkout. In dev, Astro keeps the content store in
 * `<checkout>/site/.astro/data-store.json` (`getDataStoreFile` in
 * `astro/dist/content/paths.js`). Every dev server reloads it when the file
 * changes, and a store entry whose source is unchanged keeps its rendered
 * HTML (`content/loaders/glob.js`), which carries the building port's base
 * path (`rehype-site-root.mjs`). Two servers on one checkout therefore show
 * each other's links.
 *
 * @param {object} options
 * @param {string[]} options.slugs Port slugs, in the order named.
 * @param {boolean} [options.root] Whether the root shell runs too.
 * @param {string} [options.home] The checkout this script lives in.
 * @param {Record<string, string>} [options.worktrees] Checkout by server name; relative paths resolve against `base`.
 * @param {string} [options.base]
 * @param {Record<string, string | undefined>} [options.env]
 * @param {(path: string) => boolean} [options.exists]
 * @param {(path: string) => string} [options.realpath]
 * @returns {{ servers: { name: string, cwd: string, env: Record<string, string> }[], warnings: string[] }}
 */
export function planServers({
  slugs, root = true, home = REPO_ROOT, worktrees = {}, base = home,
  env = process.env, exists = existsSync, realpath = realpathOrSelf,
}) {
  const known = PORTS.map((port) => port.slug)
  const named = [...new Set(slugs)]
  for (const slug of named) {
    if (slug === 'root') fail('"root" is not a port: the root shell starts by default, and --no-root leaves it out')
    if (!known.includes(slug)) fail(`unknown port "${slug}". Known ports: ${known.join(', ')}`)
  }
  const names = [...named, ...(root ? ['root'] : [])]
  for (const name of Object.keys(worktrees)) {
    if (!names.includes(name)) fail(`--worktree ${name}=...: no server named "${name}". Servers: ${names.join(', ')}`)
  }

  const servers = names.map((name) => ({ name, cwd: realpath(resolve(base, worktrees[name] ?? home)) }))
  const sharing = Map.groupBy(servers, (server) => server.cwd)
  const crowded = [...sharing.values()].filter((group) => group.length > 1)
  if (crowded.length) {
    const moved = crowded.flatMap((group) => group.slice(1).map((server) => server.name))
    const flags = moved.map((name) => `--worktree ${name}=../${basename(home)}-${name}`)
    fail([
      `${crowded.map((group) => group.map((server) => server.name).join(', ')).join('; ')} would run in one checkout.`,
      'Astro keeps each dev server\'s content in site/.astro/data-store.json and renders pages with its port\'s base path,',
      'so servers that share a checkout overwrite each other\'s pages. Give each server its own checkout of this repository:',
      '',
      ...moved.flatMap((name) => [`  git worktree add --detach ../${basename(home)}-${name}`, `  pnpm --dir ../${basename(home)}-${name} install`]),
      `  pnpm dev:ports ${named.join(' ')}${root ? '' : ' --no-root'} ${flags.join(' ')}`,
    ].join('\n'))
  }
  for (const server of servers) {
    if (!exists(join(server.cwd, 'site', 'node_modules'))) fail(`${server.name}: no installed dependencies in ${server.cwd}. Run pnpm install there.`)
  }

  const warnings = []
  const planned = servers.map((server) => {
    if (server.name === 'root') return { ...server, env: serverEnv('root') }
    const checkout = checkoutCandidates(server.name, { env }).find(exists)
    if (!checkout) warnings.push(`${server.name}: no source checkout found, so its examples and source links may be missing. Set ${checkoutVariable(server.name)} to one.`)
    return { ...server, env: serverEnv(server.name, checkout) }
  })
  return { servers: planned, warnings }
}

/** The pid of an Astro dev server already running in this checkout, if any. */
function runningDevServer(cwd) {
  try {
    const { pid } = JSON.parse(readFileSync(join(cwd, 'site', '.astro', 'dev.json'), 'utf8'))
    process.kill(pid, 0)
    return pid
  } catch {
    return undefined
  }
}

/**
 * How to start one server. `--ignore-lock` keeps Astro from detaching the
 * server when an agent runs this script, and from refusing a checkout that a
 * stale lock file names; `planServers` and `runningDevServer` guard the checkout.
 */
function devCommand(server, port) {
  if (server.name === 'static') return { command: 'bash', args: [join(server.cwd, 'scripts', 'serve.sh'), String(port)] }
  const args = ['--filter', '@libtmux/site', 'dev', '--port', String(port), '--host', '127.0.0.1', '--ignore-lock']
  const entry = process.env.npm_execpath
  return /\.[cm]?js$/.test(entry ?? '') ? { command: process.execPath, args: [entry, ...args] } : { command: entry ?? 'pnpm', args }
}

/** Distinct ports the system has free right now. */
async function freePorts(count) {
  const servers = await Promise.all(Array.from({ length: count }, () => new Promise((resolvePort, reject) => {
    const probe = net.createServer()
    probe.once('error', reject)
    probe.listen(0, '127.0.0.1', () => resolvePort(probe))
  })))
  const ports = servers.map((probe) => probe.address().port)
  await Promise.all(servers.map((probe) => new Promise((done) => probe.close(done))))
  return ports
}

const canConnect = (port) => new Promise((resolveConnect) => {
  const socket = net.connect(port, '127.0.0.1')
  socket.once('connect', () => { socket.destroy(); resolveConnect(true) })
  socket.once('error', () => resolveConnect(false))
})

/** Wait until something accepts connections on `port`, the process exits, or time runs out. */
async function listening(port, exit, timeoutMs) {
  let exited = false
  void exit.then(() => { exited = true })
  const deadline = Date.now() + timeoutMs
  while (!exited && Date.now() < deadline) {
    if (await canConnect(port)) return 'ready'
    await new Promise((resolveWait) => setTimeout(resolveWait, 100))
  }
  return exited ? 'exited' : 'timeout'
}

/**
 * The proxy. It forwards each request to the first server of its route's
 * chain and moves to the next on a 404 or a refused connection, for a request
 * without a body. A miss in the root shell and the static site, for a page the
 * browser opens, gets the not-built page.
 */
function createProxy(upstreams, sockets, listen) {
  const attempt = (req, res, decision, index, fresh = false) => {
    const step = decision.chain[index]
    const last = index >= decision.chain.length - 1
    const miss = () => {
      if (decision.shell && decision.document) {
        res.writeHead(404, { 'content-type': 'text/html; charset=utf-8' })
        return res.end(notBuiltPage(req.url.split(/[?#]/, 1)[0], upstreams))
      }
      res.writeHead(404, { 'content-type': 'text/plain' })
      res.end(`dev:ports: no local server for ${req.url}\n`)
    }
    if (!step) return miss()
    const upstream = http.request({
      host: '127.0.0.1', port: step.port, path: req.url, method: req.method,
      headers: upstreamHeaders(req.headers, step.port),
      agent: fresh ? false : undefined,
    }, (reply) => {
      if (reply.statusCode === 404 && decision.shell && last) {
        reply.resume()
        return miss()
      }
      if (reply.statusCode === 404 && !last) {
        reply.resume()
        return attempt(req, res, decision, index + 1)
      }
      const headers = { ...reply.headers, 'x-dev-upstream': String(step.port) }
      // Later root-level requests of this page find their server by this cookie.
      if (step.slug && String(reply.headers['content-type'] ?? '').includes('text/html')) {
        headers['set-cookie'] = [...[].concat(reply.headers['set-cookie'] ?? []), portCookie(step.slug)]
      }
      res.writeHead(reply.statusCode ?? 502, headers)
      reply.pipe(res)
      res.once('close', () => reply.destroy())
      // An upstream that drops mid-body would leave the browser waiting.
      reply.once('close', () => { if (!reply.complete) res.destroy() })
    })
    upstream.on('error', (error) => {
      if (res.destroyed) return
      if (res.headersSent) return res.destroy()
      // The dev server can close an idle socket as Node reuses it. A fresh socket gets one try.
      if (upstream.reusedSocket && error.code === 'ECONNRESET' && (req.method === 'GET' || req.method === 'HEAD')) {
        return attempt(req, res, decision, index, true)
      }
      if (!last) return attempt(req, res, decision, index + 1)
      if (!res.headersSent) res.writeHead(502, { 'content-type': 'text/plain' })
      res.end(`dev:ports: ${req.url} -> ${step.port}: ${error.message}\n`)
    })
    if (req.readableEnded || !['POST', 'PUT', 'PATCH'].includes(req.method)) upstream.end()
    else req.pipe(upstream)
  }

  const server = http.createServer((req, res) => {
    if (!allowedRequest(req.headers, listen)) {
      res.writeHead(403, { 'content-type': 'text/plain' })
      return res.end(`dev:ports: this address answers only to 127.0.0.1, localhost and bs-local.com on port ${listen}\n`)
    }
    const decision = route(req, upstreams)
    if ('redirect' in decision) {
      res.writeHead(302, { location: decision.redirect })
      return res.end()
    }
    const bodiless = req.method === 'GET' || req.method === 'HEAD'
    attempt(req, res, bodiless ? decision : { ...decision, chain: decision.chain.slice(0, 1) }, 0)
  })

  server.on('upgrade', (req, socket, head) => {
    if (!allowedRequest(req.headers, listen)) return socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n')
    const decision = route(req, upstreams)
    const step = 'chain' in decision ? decision.chain[0] : undefined
    if (!step) return socket.destroy()
    const upstream = net.connect(step.port, '127.0.0.1', () => {
      const headers = Object.entries(upstreamHeaders(req.headers, step.port)).map(([key, value]) => `${key}: ${value}`).join('\r\n')
      upstream.write(`${req.method} ${req.url} HTTP/${req.httpVersion}\r\n${headers}\r\n\r\n`)
      if (head?.length) upstream.write(head)
      upstream.pipe(socket)
      socket.pipe(upstream)
    })
    for (const pipe of [socket, upstream]) {
      sockets.add(pipe)
      pipe.once('close', () => sockets.delete(pipe))
    }
    upstream.on('error', () => socket.destroy())
    socket.on('error', () => upstream.destroy())
  })
  return server
}

/**
 * Start the servers and the proxy; resolve once every server accepts
 * connections and the proxy listens. On any failure, stop what started and reject.
 *
 * @param {object} options
 * @param {{ name: string, cwd: string, env?: Record<string, string>, quiet?: boolean }[]} options.servers Dev servers by port slug or "root", plus "static" for the assembled site.
 * @param {number} [options.listen]
 * @param {Record<string, string>} [options.names] Display name by port slug.
 * @param {(server: object, port: number) => { command: string, args: string[] }} [options.command]
 * @param {(line: string, error?: boolean) => void} [options.print]
 * @param {number} [options.startupMs]
 * @returns {Promise<{ url: string, stop: () => Promise<void>, closed: Promise<number> }>}
 */
export async function start({ servers, listen = DEFAULT_LISTEN, names, command = devCommand, print = (line, error) => (error ? console.error(line) : console.log(line)), startupMs = STARTUP_MS }) {
  const internal = await freePorts(servers.length)
  const upstreams = { servers: {}, names }
  servers.forEach((server, index) => {
    if (server.name === 'root') upstreams.root = internal[index]
    else if (server.name === 'static') upstreams.assembled = internal[index]
    else upstreams.servers[server.name] = internal[index]
  })

  const sockets = new Set()
  const proxy = createProxy(upstreams, sockets, listen)
  await new Promise((done, reject) => {
    proxy.once('error', (error) => reject(error.code === 'EADDRINUSE' ? new Error(`dev:ports: port ${listen} is in use. Choose another with --listen.`) : error))
    proxy.listen(listen, '127.0.0.1', done)
  })

  const children = servers.map((server, index) => {
    const { command: file, args } = command(server, internal[index])
    const child = spawn(file, args, { cwd: server.cwd, env: { ...process.env, ...server.env }, detached: true, stdio: ['ignore', 'pipe', 'pipe'] })
    const exit = new Promise((done) => {
      child.once('error', (error) => done({ code: 1, error }))
      child.once('exit', (code, signal) => done({ code, signal }))
    })
    if (!server.quiet) {
      createInterface({ input: child.stdout }).on('line', (line) => print(`[${server.name}] ${line}`))
      createInterface({ input: child.stderr }).on('line', (line) => print(`[${server.name}] ${line}`, true))
    } else {
      child.stdout.resume()
      child.stderr.resume()
    }
    return { server, child, exit, port: internal[index] }
  })

  let stopping
  let status = 0
  let interrupted = false
  let firstExit
  const signalGroups = (signal) => {
    for (const { child } of children) {
      if (!child.pid) continue
      try { process.kill(-child.pid, signal) } catch (error) {
        if (error.code !== 'ESRCH') throw error
      }
    }
  }
  const stop = () => stopping ??= (async () => {
    signalGroups('SIGTERM')
    const forced = setTimeout(() => signalGroups('SIGKILL'), KILL_AFTER_MS)
    for (const socket of sockets) socket.destroy()
    proxy.close()
    proxy.closeAllConnections()
    await Promise.all(children.map(({ exit }) => exit))
    clearTimeout(forced)
    for (const signal of SIGNALS) process.off(signal, onSignal)
    process.off('exit', killGroups)
  })()
  const onSignal = () => {
    interrupted = true
    void stop()
  }
  // The children are detached, so a crash of this process would orphan them.
  const killGroups = () => signalGroups('SIGKILL')
  for (const signal of SIGNALS) process.on(signal, onSignal)
  process.on('exit', killGroups)

  const closed = Promise.all(children.map(({ exit }) => exit)).then(() => status)
  for (const { server, exit } of children) {
    void exit.then(({ code, signal, error }) => {
      if (stopping) return
      status = 1
      firstExit ??= server.name
      print(`dev:ports: ${server.name} ${error ? `did not start: ${error.message}` : `exited (${signal ?? `code ${code}`})`}. Stopping the rest.`, true)
      void stop()
    })
  }

  const outcomes = await Promise.all(children.map(async ({ server, exit, port }) => [server.name, await listening(port, exit, startupMs)]))
  const failed = outcomes.find(([, outcome]) => outcome !== 'ready')
  if (failed) {
    await stop()
    throw new Error(interrupted ? 'dev:ports: stopped before every server was ready.'
      : firstExit ? `dev:ports: ${firstExit} exited before every server listened. Its output is above.`
        : `dev:ports: ${failed[0]} did not listen within ${startupMs / 1000} seconds.`)
  }
  return { url: `http://127.0.0.1:${listen}/en/`, stop, closed }
}

async function main() {
  const options = parseArgs(process.argv.slice(2))
  if (options.help) {
    console.log(USAGE)
    return
  }
  const { servers, warnings } = planServers({ ...options, base: process.env.INIT_CWD ?? process.cwd() })
  for (const server of servers) {
    const pid = runningDevServer(server.cwd)
    if (pid) fail(`${server.name}: an Astro dev server (pid ${pid}) already runs in ${server.cwd}. Stop it, or give ${server.name} another checkout with --worktree.`)
  }
  for (const warning of warnings) console.error(`dev:ports: ${warning}`)
  const assembled = existsSync(join(REPO_ROOT, '_site', 'en', 'index.html'))
  if (!assembled) console.error('dev:ports: no assembled site in _site/ (pnpm build:site), so pages the dev servers lack show "not built locally".')
  const running = await start({
    servers: [...servers, ...(assembled ? [{ name: 'static', cwd: REPO_ROOT, quiet: true }] : [])],
    listen: options.listen,
    names: Object.fromEntries(PORTS.map((port) => [port.slug, port.name])),
  })
  console.log(`Open ${running.url}`)
  console.log(servers.filter((server) => server.name !== 'root').map((server) => `  ${running.url}${server.name}/latest/`).join('\n'))
  console.log('Ctrl-C stops every server.')
  process.exitCode = await running.closed
}

if (import.meta.url === pathToFileURL(resolve(process.argv[1] ?? '')).href) {
  main().catch((error) => {
    console.error(error.message)
    process.exitCode = 1
  })
}
