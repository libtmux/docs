#!/usr/bin/env node
/**
 * Publish a folder to a Cloudflare Worker that already exists: publish-cloudflare.mjs WORKER FOLDER [--prefix PORT]
 * [--not-found 404.html]. The files answer below PREFIX, and infra/'s viewer function answers the rest.
 *
 * The shared pages are more files than one Worker holds. publish-cloudflare.mjs --shared SITE FOLDER spreads them over
 * the Workers in infra/cloudflare-workers.json, each named SITE-<name>, and leaves alone those it has no files for.
 * Each --only NAME limits it to that folder of FOLDER.
 *
 * It needs a token that may deploy those Workers. Addresses belong to whoever creates the Worker, so nothing here
 * asks for them. Cloudflare says which files it lacks, so a second run sends only what changed.
 */
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { extname, join, relative } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { parseArgs } from 'node:util'
import { gzipSync } from 'node:zlib'

const LIMIT = 25 * 1024 * 1024
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.md': 'text/markdown; charset=utf-8', '.txt': 'text/plain; charset=utf-8',
  '.json': 'application/json', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.xml': 'application/xml',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.wasm': 'application/wasm', '.gz': 'application/gzip', '.mp4': 'video/mp4',
  '.webm': 'video/webm', '.webmanifest': 'application/manifest+json', '.yml': 'text/yaml', '.yaml': 'text/yaml',
}
const IMMUTABLE = 'Cache-Control: public, max-age=31536000, immutable'
const fail = (message) => { throw new Error(message) }
const infra = (name) => readFileSync(new URL(`../infra/${name}`, import.meta.url), 'utf8')
const base = process.env.CLOUDFLARE_API_BASE_URL || 'https://api.cloudflare.com/client/v4'

/** What Cloudflare is sent for a file: a catalog over its size limit goes compressed, and the Worker unpacks it. */
function content(path) {
  const body = readFileSync(path)
  return body.length > LIMIT && /\.(?:json|inv)$/.test(path) ? { body: gzipSync(body, { level: 9 }), suffix: '.gz' } : { body, suffix: '' }
}

function list(folder, prefix, notFound, only = ['']) {
  const manifest = {}, files = new Map()
  const add = (path, address) => {
    const { body, suffix } = content(path)
    if (body.length > LIMIT) return console.log(`::warning::${address} is over Cloudflare's 25 MiB limit and is left out`)
    // Cloudflare keeps one type with each hash, so the same bytes under another extension need another hash.
    const hash = createHash('sha256').update(extname(address + suffix)).update('\0').update(body).digest('hex').slice(0, 32)
    manifest[address + suffix] = { hash, size: body.length }
    files.set(hash, { path, type: TYPES[extname(address + suffix)] ?? 'application/octet-stream' })
  }
  for (const name of only) {
    const root = join(folder, name)
    if (!existsSync(root)) fail(`${folder} has no ${name}`)
    for (const entry of readdirSync(root, { recursive: true, withFileTypes: true })) {
      if (entry.isDirectory()) continue
      const path = join(entry.parentPath, entry.name)
      add(path, `${prefix ? `/${prefix}` : ''}/${relative(folder, path)}`)
    }
  }
  if (notFound) add(notFound, '/404.html')
  return { manifest, files }
}

/** One API call, repeated when Cloudflare is busy or the connection drops. `body` makes a fresh body for each try. */
async function call(method, path, token, body) {
  for (let attempt = 1; ; attempt += 1) {
    let status, answer = {}, wait = 0
    try {
      const response = await fetch(base + path, { method, headers: { authorization: `Bearer ${token}` }, body: body(), signal: AbortSignal.timeout(120_000) })
      status = response.status
      wait = 1000 * (Number(response.headers.get('retry-after')) || 0)
      answer = await response.json()
      if (response.ok && answer.success) return answer.result
    } catch (error) { status ??= error.cause?.code ?? error.name }
    const passing = typeof status === 'string' || status === 429 || status >= 500
    if (!passing || attempt === 7) fail(`Cloudflare refused ${path.split('/').at(-1)}: ${status} ${JSON.stringify(answer.errors ?? [])}`)
    await sleep(wait || (status === 429 ? 5000 * attempt : 500 * 2 ** attempt))
  }
}

/** The files of each shared Worker. The most specific address wins, as in Cloudflare's routes. */
function spread({ manifest, files }, site) {
  const addresses = Object.entries(JSON.parse(infra('cloudflare-workers.json')))
    .flatMap(([name, patterns]) => patterns.map((pattern) => ({ name, start: `/${pattern.slice(0, -1)}` })))
  const parts = new Map()
  for (const [address, file] of Object.entries(manifest)) {
    const { name } = addresses.filter(({ start }) => address.startsWith(start)).sort((a, b) => b.start.length - a.start.length)[0]
    if (!parts.has(name)) parts.set(name, {})
    parts.get(name)[address] = file
  }
  const missing = manifest['/404.html']
  // A deploy removes what the Worker held, so a build without the home page must not reach the Worker that has it.
  const stray = Object.keys(parts.get('root') ?? {}).find((address) => address !== '/404.html')
  if (!manifest['/index.html']) {
    if (stray) fail(`${stray} has no Worker of its own; give it one in infra/cloudflare-workers.json`)
    parts.delete('root')
  }
  const order = [...new Set(addresses.map(({ name }) => name))].filter((name) => parts.has(name))
  return order.map((name) => ({ worker: `${site}-${name}`, files, manifest: { ...missing && { '/404.html': missing }, ...parts.get(name) } }))
}

async function main() {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: {
    shared: { type: 'string' }, only: { type: 'string', multiple: true }, prefix: { type: 'string' }, 'not-found': { type: 'string' },
  } })
  const [worker, folder] = values.shared ? [values.shared, ...positionals] : positionals
  if (!worker || !folder) fail('usage: publish-cloudflare.mjs (WORKER FOLDER [--prefix PORT] | --shared SITE FOLDER [--only NAME]...) [--not-found 404.html]')
  const secret = (name) => process.env[name] || fail(`${name} is not set`)
  const token = secret('CLOUDFLARE_API_TOKEN'), account = `/accounts/${secret('CLOUDFLARE_ACCOUNT_ID')}`
  const listed = list(folder.replace(/\/+$/, ''), values.prefix, values['not-found'], values.only)
  for (const part of values.shared ? spread(listed, worker) : [{ worker, ...listed }]) await deploy(part, token, account)
}

async function deploy({ worker, manifest, files }, token, account) {
  const script = `${account}/workers/scripts/${worker}`, started = Date.now()
  const session = await call('POST', `${script}/assets-upload-session`, token, () => new Blob([JSON.stringify({ manifest })], { type: 'application/json' }))
  // Nothing to send leaves the session's own token as the proof; otherwise the last upload answers with it.
  const queue = [...session.buckets ?? []], sent = queue.flat().length
  let proof = queue.length ? undefined : session.jwt
  await Promise.all(Array.from({ length: 6 }, async () => {
    for (let bucket; (bucket = queue.shift());) {
      const answer = await call('POST', `${account}/workers/assets/upload?base64=true`, session.jwt, () => {
        const form = new FormData()
        for (const hash of bucket) {
          const { path, type } = files.get(hash)
          form.append(hash, new File([content(path).body.toString('base64')], hash, { type }))
        }
        return form
      })
      proof = answer?.jwt ?? proof
    }
  }))
  if (!proof) fail('Cloudflare did not confirm the upload')

  // Only libtmux.org belongs in search engines; every other address is a copy of it.
  const robots = process.env.SITE === 'https://libtmux.org' ? '' : '/*\n  X-Robots-Tag: noindex\n'
  // One rule for each folder of hashed files: Cloudflare drops a rule whose address has two wildcards.
  const hashed = [...new Set(Object.keys(manifest).flatMap((address) => address.match(/^.*\/_astro\//)?.[0] ?? []))].sort()
  await call('PUT', script, token, () => {
    const form = new FormData()
    form.append('metadata', new Blob([JSON.stringify({
      main_module: 'worker.mjs', compatibility_date: '2026-12-01',
      // Otherwise a browser opening an old address gets the 404 page, and the Worker that redirects it never runs.
      compatibility_flags: ['assets_navigation_has_no_effect'], bindings: [{ type: 'assets', name: 'ASSETS' }],
      assets: { jwt: proof, config: {
        html_handling: 'auto-trailing-slash', not_found_handling: '404-page',
        _headers: robots + hashed.map((folder) => `${folder}*\n  ${IMMUTABLE}\n`).join(''),
      } },
    })], { type: 'application/json' }))
    form.append('worker.mjs', new File([infra('cloudfront-function.js'), infra('cloudflare-worker.js')], 'worker.mjs', { type: 'application/javascript+module' }))
    return form
  })
  console.log(`${worker}: ${Object.keys(manifest).length} files, ${sent} sent, in ${Math.round((Date.now() - started) / 1000)} s`)
}

try { await main() } catch (error) {
  console.error(`::error::${error.message}`)
  process.exit(1)
}
