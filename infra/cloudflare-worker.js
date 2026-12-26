/**
 * Runs the CloudFront viewer-request function above it as a Cloudflare Worker,
 * so both hosts answer an address the same way. Join `cloudfront-function.js`
 * and this file, in that order, to deploy it.
 *
 * Cloudflare serves a file that exists without running this, at no charge. It
 * runs for the rest: an old address, a missing slash, a catalog kept
 * compressed, or a missing page.
 */
/* global handler */
export default {
    async fetch(request, env) {
        const url = new URL(request.url)
        const querystring = {}
        for (const key of new Set(url.searchParams.keys())) {
            const values = url.searchParams.getAll(key).map((value) => ({ value: encodeURIComponent(value) }))
            querystring[encodeURIComponent(key)] = { value: values[0].value, multiValue: values }
        }
        const answer = handler({ request: { method: request.method, uri: url.pathname, querystring, headers: {} } })
        if (answer.statusCode) {
            const headers = Object.entries(answer.headers).map(([name, { value }]) => [name, value])
            return new Response(null, { status: answer.statusCode, headers })
        }

        // Compressed because the file itself is over the 25 MiB limit.
        if (/\.(?:json|inv)$/.test(url.pathname)) {
            const packed = await env.ASSETS.fetch(new URL(`${url.pathname}.gz`, url))
            if (packed.ok) {
                const headers = new Headers(packed.headers)
                headers.set('content-type', url.pathname.endsWith('.json') ? 'application/json' : 'application/octet-stream')
                headers.set('content-encoding', 'gzip')
                return new Response(packed.body, { headers, encodeBody: 'manual' })
            }
        }
        return env.ASSETS.fetch(request)
    },
}
