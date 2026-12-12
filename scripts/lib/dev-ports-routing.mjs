/**
 * Which local server answers a request, when several dev servers sit behind
 * one origin. Pure: no sockets and no files.
 *
 * A port's dev server serves only its own tree, `/en/<slug>/latest/`. It loads
 * its scripts and styles from root-level paths that carry no port
 * (`/src/...`, `/@vite/client`, `/@fs/...`, `/node_modules/...`), and its
 * live-reload socket connects to `/` with the `vite-hmr` subprotocol. A socket
 * handshake carries no Referer, and a module imported by another module can
 * carry that module's URL, so the Referer does not always name a port. The
 * proxy remembers the last port page it served in a cookie and uses it then.
 *
 * Every other page under `/en/` belongs to the root shell's dev server, then
 * to the assembled static site when the shell has no such page.
 */

export const LOCALE_ROOT = '/en/'
export const COOKIE = 'libtmux-dev-port'

/**
 * What the proxy sits in front of.
 *
 * @typedef {object} Upstreams
 * @property {Record<string, number>} servers Dev server port by port slug, in the order named; the first is the default for a root-level request that names no page.
 * @property {number} [root] The root shell's dev server.
 * @property {number} [assembled] The assembled static site.
 * @property {Record<string, string>} [names] Display name by port slug.
 */

/**
 * One server to try, in order.
 *
 * @typedef {object} Step
 * @property {number} port
 * @property {string} [slug] Set on a page that loads root-level modules: the cookie names it.
 */

/**
 * @typedef {{ redirect: string } | { chain: Step[], document: boolean, shell: boolean }} Route
 */

/**
 * A page the browser opens, as opposed to a script, style, image or socket a
 * page asked for. Browsers send `Sec-Fetch-Dest`; a client that does not is
 * judged by its `Accept` header.
 *
 * @param {Record<string, string | string[] | undefined>} headers
 */
export function isDocument(headers) {
  const dest = headers['sec-fetch-dest']
  if (dest) return dest === 'document'
  return String(headers.accept ?? '').includes('text/html')
}

const pathname = (url) => url.split(/[?#]/, 1)[0]

/** The port whose tree this path is in. */
function portOfPath(path, servers) {
  const slug = /^\/en\/([^/]+)\//.exec(path)?.[1]
  return slug !== undefined && Object.hasOwn(servers, slug) ? slug : undefined
}

/** Which server a page that sent this Referer belongs to. */
function serverOfReferer(referer, upstreams) {
  if (!referer) return undefined
  let path
  try { path = new URL(referer).pathname } catch { return undefined }
  const own = portOfPath(path, upstreams.servers)
  if (own) return own
  return upstreams.root !== undefined && path.startsWith(LOCALE_ROOT) ? 'root' : undefined
}

const serverOfCookie = (cookie = '') => new RegExp(`(?:^|;\\s*)${COOKIE}=([\\w-]+)`).exec(cookie)?.[1]

const portOf = (slug, upstreams) => slug === 'root' ? upstreams.root : Object.hasOwn(upstreams.servers, slug) ? upstreams.servers[slug] : undefined

/**
 * Decide where a request goes.
 *
 * A `redirect` sends `/` to the locale root. Otherwise `chain` lists the
 * servers to try in order: the next one is tried only when the previous answers
 * 404 to a request without a body. `shell` marks a page the root shell or the
 * static site would serve: when the last of them answers 404 to a `document`,
 * the caller shows the not-built page instead of a bare 404.
 *
 * @param {{ url?: string, headers?: Record<string, string | string[] | undefined> }} request
 * @param {Upstreams} upstreams
 * @returns {Route}
 */
export function route(request, upstreams) {
  const url = request.url ?? '/'
  const headers = request.headers ?? {}
  const path = pathname(url)
  const upgrade = Boolean(headers.upgrade)
  // A live-reload socket connects to `/`, so only a plain request is redirected.
  if (!upgrade && (path === '/' || path === '/index.html')) return { redirect: LOCALE_ROOT }

  const document = !upgrade && isDocument(headers)
  const own = portOfPath(path, upstreams.servers)
  if (own) return { chain: [{ port: upstreams.servers[own], slug: own }], document, shell: false }

  const inLocale = path.startsWith(LOCALE_ROOT)
  // Anything outside the locale root, and every socket, is a dev server's own.
  if (upgrade || (!document && !inLocale)) {
    const requested = serverOfReferer(headers.referer, upstreams) ?? serverOfCookie(headers.cookie)
    const slug = portOf(requested, upstreams) === undefined
      ? (Object.keys(upstreams.servers)[0] ?? 'root')
      : requested
    const port = portOf(slug, upstreams)
    return { chain: port === undefined ? [] : [{ port }], document: false, shell: false }
  }

  // The static site keeps every page and asset under the locale root, so a
  // document outside it can only be a miss there.
  const shell = []
  if (inLocale && upstreams.root !== undefined) shell.push({ port: upstreams.root, slug: document ? 'root' : undefined })
  if (upstreams.assembled !== undefined) shell.push({ port: upstreams.assembled })
  return { chain: shell, document, shell: true }
}

/** The names this address answers to: loopback, and BrowserStack's name for it. */
const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]', 'bs-local.com'])

const isLocal = (host, listen) => {
  const match = /^(\[[^\]]+\]|[^:]+)(?::(\d+))?$/.exec(String(host ?? '').toLowerCase())
  return !!match && LOCAL_HOSTS.has(match[1]) && Number(match[2] ?? 80) === listen
}

/**
 * Whether a request is for this address. Rewriting `Host` (see `upstreamHeaders`)
 * turns off each dev server's own host check, which keeps a page on another site
 * whose name resolves to this machine (DNS rebinding) from reading the servers'
 * files, so the proxy makes that check itself. A request that names an `Origin`,
 * as every WebSocket does, must come from a page on this address.
 *
 * @param {Record<string, string | string[] | undefined>} headers
 * @param {number} listen
 */
export function allowedRequest(headers, listen) {
  if (!isLocal(headers.host, listen)) return false
  if (headers.origin === undefined) return true
  try {
    const origin = new URL(String(headers.origin))
    return origin.protocol === 'http:' && isLocal(origin.host, listen)
  } catch {
    return false
  }
}

/**
 * The headers to send upstream. A dev server accepts only its own host, and a
 * BrowserStack device arrives as `bs-local.com`, so the host is rewritten once
 * `allowedRequest` has accepted it.
 *
 * @param {Record<string, string | string[] | undefined>} headers
 * @param {number} port
 */
export function upstreamHeaders(headers, port) {
  return { ...headers, host: `127.0.0.1:${port}` }
}

/** The cookie that remembers which port's page the browser last opened. */
export const portCookie = (slug) => `${COOKIE}=${slug}; Path=/; SameSite=Lax`

const escapeHtml = (text) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

/**
 * The page for a path no local server has: it names the language and links to
 * the same path on libtmux.org, in place of a bare 404.
 *
 * @param {string} path
 * @param {Upstreams} upstreams
 */
export function notBuiltPage(path, upstreams) {
  const slug = /^\/en\/([^/]+)\//.exec(path)?.[1]
  const names = upstreams.names ?? {}
  const name = slug ? (names[slug] ?? slug) : 'This page'
  const live = `https://libtmux.org${path}`
  const served = Object.keys(upstreams.servers).map((entry) => {
    const label = escapeHtml(names[entry] ?? entry)
    return `<li><a href="${LOCALE_ROOT}${escapeHtml(entry)}/latest/">${label}</a></li>`
  }).join('\n')
  return `<!doctype html>
<meta charset="utf-8">
<meta name="color-scheme" content="light dark">
<title>${escapeHtml(name)}: not built locally</title>
<style>body{font:1rem/1.5 system-ui,sans-serif;max-width:40rem;margin:4rem auto;padding:0 1rem}code{font-size:.9em}</style>
<h1>${escapeHtml(name)} is not built locally</h1>
<p>This local site runs ${served ? 'these ports from their dev servers' : 'no port dev server'}${upstreams.root === undefined ? '' : ', plus the shared pages'}. <code>${escapeHtml(path)}</code> has no local build.</p>
<p><a href="${escapeHtml(live)}">Open the same page on libtmux.org</a></p>
${served ? `<ul>\n${served}\n</ul>` : ''}
`
}
