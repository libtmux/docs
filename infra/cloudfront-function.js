/**
 * Viewer-request function for the libtmux.org CloudFront distribution.
 * Runtime: cloudfront-js-2.0.
 *
 * The site is one tree in English: shared pages at `/`, a port at `/<port>/`,
 * tmux's documents at `/tmux/<version>/`. It used to sit below a language
 * (`/en/go/latest/core/`) and give each port a folder per release. A link to
 * an old address answers with its new one, in one hop.
 *
 * Stay under CloudFront Functions' 10 KB quota, which counts these comments.
 * Re-check `wc -c` after editing.
 */

/**
 * Whether browsers may remember where an old address moved. They keep a
 * permanent redirect for good, so it stays false until the new addresses
 * have served for a week.
 */
const PERMANENT = false

/** `/go/latest`, `/py/v0.46.2`: a port, then the release names it used to have a folder for. tmux keeps its versions. */
const RELEASE = /^(\/(?!tmux\/|pr-)[a-z]+)(?:\/(?:latest|next|stable|v?\d+(?:\.(?:\d+|x))+[\w.+-]*))+(?=\/|$)/

/**
 * Every extension the assembled tree emits. An object, not a Set: property
 * lookup is the cheapest membership test in this runtime. It stays above
 * `handler`, which CloudFront calls before anything written after it exists.
 *
 * A missing extension is not cosmetic. `objects.inv` is how every external
 * Sphinx project resolves an intersphinx reference into this site; redirected
 * to a trailing slash it 403s, and cross-references from other projects stop
 * resolving with nothing here reporting it.
 *
 * `scripts/check-edge-extensions.mjs` holds this list to what the build
 * actually emits, because a hand-kept list drifts the moment a generator adds
 * a file type.
 */
const ASSET_EXTENSIONS = {
    html: 1, htm: 1, xml: 1, txt: 1, json: 1, js: 1, mjs: 1, map: 1, css: 1,
    java: 1, kt: 1, scala: 1,
    svg: 1, png: 1, jpg: 1, jpeg: 1, gif: 1, webp: 1, avif: 1, ico: 1,
    woff: 1, woff2: 1, ttf: 1, otf: 1, eot: 1,
    md: 1, pdf: 1, zip: 1, gz: 1, wasm: 1, pf_meta: 1, pf_fragment: 1,
    pf_index: 1, pf_filter: 1, pagefind: 1, log: 1, yml: 1, yaml: 1,
    doccarchive: 1, inv: 1, buildinfo: 1, webmanifest: 1,
}

/** The address a request's page has, or null for one that would leave the site. */
function addressOf(uri) {
    let to = uri
    // Repeated, because links were once written with the language twice.
    const localized = /^(?:\/(?:en|ja))+(?=\/|$)(.*)$/.exec(uri)
    if (localized) {
        to = localized[1] || '/'
        // `/en//example.com` must not become `//example.com`.
        if (/^\/[\/\\]/.test(to)) return null
        to = to.replace(/^\/dotnet(?=\/|$)/, '/csharp')
            .replace(/^\/(guides|topics|concepts|examples)(?=\/|\.md$|$)/, '/tmux/$1')
    }
    to = to.replace(RELEASE, '$1')
    if (to !== uri) to = to.replace(/\/index\.html$/, '/')
    // A tmux version has no page of its own, so its address opens the manual.
    return to.replace(/^(\/tmux\/(?:latest|\d+\.\d+\w*))\/?$/, '$1/manual/')
}

function redirect(request, target, moved) {
    const parameters = []
    Object.keys(request.querystring || {}).forEach((key) => {
        const item = request.querystring[key]
        const values = item.multiValue || [item]
        values.forEach((value) => parameters.push(`${key}=${value.value}`))
    })
    const query = parameters.join('&')
    const temporary = moved && !PERMANENT
    return {
        statusCode: temporary ? 302 : 301,
        statusDescription: temporary ? 'Found' : 'Moved Permanently',
        headers: {
            location: { value: `${target}${query ? `?${query}` : ''}` },
            'cache-control': { value: temporary ? 'no-store' : 'public, max-age=86400' },
        },
    }
}

function handler(event) {
    const request = event.request
    const uri = request.uri

    // A Location built from //host or /\host is protocol-relative and leaves
    // the site, so such a path goes to the origin unchanged and gets the 404.
    if (/^\/[\/\\]/.test(uri)) return request

    const address = addressOf(uri)
    if (address === null) return request

    // A page's address ends in a slash. A redirect rather than a rewrite keeps
    // one address per page, which is what the canonical tag and sitemap assume.
    //
    // "Is this a file?" is decided by the extension, not by "contains a dot":
    // a .NET type name ("/csharp/api/libtmux.client") carries one and is a
    // page.
    const name = address.slice(address.lastIndexOf('/') + 1)
    const dot = name.lastIndexOf('.')
    const ext = dot === -1 ? '' : name.slice(dot + 1).toLowerCase()
    const target = address.endsWith('/') || ASSET_EXTENSIONS[ext] === 1 ? address : `${address}/`
    if (target !== uri) return redirect(request, target, address !== uri)

    // The bucket has no directory index of its own.
    if (uri.endsWith('/')) request.uri = `${uri}index.html`
    return request
}

/**
 * The rule each URL shape takes lives in infra/README.md under
 * "Viewer-request rules", out of this file's 10 KB source quota.
 */
