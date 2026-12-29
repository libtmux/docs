import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { describe, expect, it } from 'vitest'

const source = readFileSync(new URL('../../infra/cloudfront-function.js', import.meta.url), 'utf8')
interface Answer { statusCode?: number; uri?: string; headers?: Record<string, { value: string }> }
/** CloudFront calls the handler before anything written after it has run, so only the text up to its end counts. */
const load = (text: string) => runInNewContext(`${text.slice(0, text.indexOf('\n}\n', text.indexOf('function handler(')) + 3)}\nhandler`) as (event: { request: { uri: string; querystring?: Record<string, unknown> } }) => Answer
const handler = load(source)
const ask = (uri: string, querystring?: Record<string, unknown>) => handler({ request: { uri, querystring } })
/** Where a request ends up: the address it is sent to, or the object it reads. */
const landing = (uri: string) => { const answer = ask(uri); return answer.headers?.location.value ?? answer.uri }

describe('old addresses at the edge', () => {
  it.each([
    ['/en/', '/'], ['/en', '/'], ['/ja/', '/'], ['/en/index.html', '/'], ['/en/en/go/', '/go/'],
    ['/en/go/latest/core/', '/go/core/'], ['/ja/go/latest/core/', '/go/core/'], ['/en/go/', '/go/'], ['/en/go', '/go/'],
    ['/go/latest/', '/go/'], ['/go/latest', '/go/'], ['/py/v0.46.2/api/', '/py/api/'], ['/py/0.62.0a1/', '/py/'], ['/lua/v0.x/core/', '/lua/core/'],
    ['/en/rs/next/reference/pane/index.html', '/rs/reference/pane/'], ['/en/rs/stable/reference/pane.md', '/rs/reference/pane.md'],
    ['/en/py/latest/objects.inv', '/py/objects.inv'], ['/en/targets.json', '/targets.json'],
    ['/en/dotnet/latest/reference/libtmux-server/', '/csharp/reference/libtmux-server/'], ['/en/dotnet', '/csharp/'],
    ['/en/csharp/v0.46.2/api/libtmux.client', '/csharp/api/libtmux.client/'],
    ['/en/mise-tmux/', '/mise-tmux/'], ['/en/setup-tmux/inputs/', '/setup-tmux/inputs/'],
    ['/en/guides/start', '/tmux/guides/start/'], ['/en/topics.md', '/tmux/topics.md'], ['/en/examples/index.html', '/tmux/examples/'],
  ])('sends %s to %s in one hop, for good', (uri, target) => {
    const answer = ask(uri)
    expect(answer.headers?.location.value).toBe(target)
    expect([answer.statusCode, answer.headers?.['cache-control'].value]).toEqual([301, 'public, max-age=86400'])
    expect(ask(target).statusCode).toBeUndefined()
  })

  it.each([
    ['/go/brand/go/library/logo.svg', '/brand/go/library/logo.svg'],
    ['/en/go/latest/brand/go/library/logo-512.png', '/brand/go/library/logo-512.png'],
    ['/ja/rs/v0.1.0/brand/rust/library/site.webmanifest', '/brand/rust/library/site.webmanifest'],
    ['/en/dotnet/latest/brand/catalog.json', '/brand/catalog.json'], ['/en/brand/catalog.json', '/brand/catalog.json'],
  ])('sends a logo a port used to carry, %s, to the shared one', (uri, target) => {
    const answer = ask(uri)
    expect([answer.statusCode, answer.headers?.location.value]).toEqual([301, target])
    expect(ask(target)).toEqual({ uri: target })
  })

  it.each(['/py/api/_static/brand/icon.svg', '/tmux/latest/brand/icon.svg', '/pr-go-12/brand/icon.svg', '/go/reference/brand/icon.svg'])('leaves %s where it is', (uri) => {
    expect(ask(uri)).toEqual({ uri })
  })

  it.each(['3.2a', '3.7c', 'latest'])('keeps tmux version %s', (version) => {
    expect(landing(`/en/tmux/${version}/manual/`)).toBe(`/tmux/${version}/manual/`)
    expect(landing(`/tmux/${version}/manual/`)).toBe(`/tmux/${version}/manual/index.html`)
  })

  it.each(['3.2a', '3.7c', 'latest'])('starts a reader of tmux version %s at its manual', (version) => {
    const manual = `/tmux/${version}/manual/`
    for (const uri of [`/tmux/${version}/`, `/tmux/${version}`, `/en/tmux/${version}/`, `/ja/tmux/${version}/index.html`]) expect(landing(uri)).toBe(manual)
    expect(ask(manual).statusCode).toBeUndefined()
  })

  it('preserves encoded query values, repeated parameters and empty values', () => {
    const answer = ask('/en/guides/getting-started/', {
      prompt: { value: 'session%20switcher' }, tag: { multiValue: [{ value: 'a%2Fb' }, { value: 'a%26b' }] }, empty: { value: '' },
    })
    expect(answer.headers?.location.value).toBe('/tmux/guides/getting-started/?prompt=session%20switcher&tag=a%2Fb&tag=a%26b&empty=')
  })

  // Each of these, redirected, would send the reader to another host.
  it.each(['//example.com', '//example.com/en/guides', '//3627733339', '/\\example.com', '/\\/example.com', '/en//example.com', '/en//example.com/', '/en/\\example.com', '/ja/en//example.com'])(
    'passes %s to the origin rather than redirecting off the site', (uri) => {
      const answer = ask(uri)
      expect(answer.statusCode).toBeUndefined()
      expect(answer.uri).toBe(uri)
    })
})

describe('current addresses at the edge', () => {
  it.each(['/', '/go/', '/go/core/', '/tmux/guides/', '/mise-tmux/', '/setup-tmux/inputs/', '/pr-12/go/', '/pr-go-12/core/', '/entry/', '/japan/', '/reference/symbols/', '/dotnet/', '/go/latest-news/'])('serves %s from its index', (uri) => {
    expect(ask(uri)).toEqual({ uri: `${uri}index.html` })
  })
  it.each(['/objects.inv', '/go/targets.json', '/go/core.md', '/mise-tmux/versions.md', '/_astro/page.abc123.js', '/tmux/latest/search.ndjson.gz'])('serves the file %s', (uri) => {
    expect(ask(uri)).toEqual({ uri })
  })
  it.each(['/go', '/mise-tmux', '/go/core', '/go/json', '/go/constructor', '/csharp/api/libtmux.client'])('adds the slash to %s for good', (uri) => {
    const answer = ask(uri)
    expect(answer.headers?.location.value).toBe(`${uri}/`)
    expect([answer.statusCode, answer.headers?.['cache-control'].value]).toEqual([301, 'public, max-age=86400'])
  })
  it('keeps the complete function below the CloudFront source limit', () => {
    expect(Buffer.byteLength(source)).toBeLessThanOrEqual(10_240)
  })
})
