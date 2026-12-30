#!/usr/bin/env node
import { newCheckContext, newCheckPage } from './browser-context.mjs'
import assert from 'node:assert/strict'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { dev } from 'astro'
import { chromium, firefox, webkit } from 'playwright'
import { API_MODEL_PORTS, PORTS, productAvailable, productChips } from '../src/lib/ports.ts'
import { checkClipboard, checkCompleteApiExamples } from './check-clipboard.mjs'
import { checkApiAnchorArrival, checkApiExampleOwnership, checkApiNavigation, checkApiNavigationFail, checkApiStickyHeadings, checkApiStickyHeadingsFail, checkReferenceSidebarBounds, checkReferenceSidebarBoundsFail, checkSidebarScrollbars, checkSidebarScrollbarsFail, checkDocumentationNavigation, checkMcpInstallRevisit, checkNavigation, checkPermalinkReveal, checkPermalinkRevealFail } from './check-navigation.mjs'
import { checkReferencePreferences, checkGlobalHeader, checkHeaderLinksFail, checkHeaderLinksRender, checkHeaderLinksRenderFail } from './check-reference-preferences.mjs'
import { checkHeaderMenuSections, checkHeaderMenuSectionsFail } from './check-header-menu-sections.mjs'
import { checkStatusBadges, checkStatusBadgesFail } from './check-status-badges.mjs'
import { checkProductNotice, checkProductNoticeFail } from './check-product-notice.mjs'
import { checkHomeLauncher } from './check-home-launcher.mjs'
import { checkHomeTaskReset } from './check-home-task-reset.mjs'
import { checkColorScheme } from './check-color-scheme.mjs'
import { checkLanguageIconScheme } from './check-language-icon-scheme.mjs'
import { checkHomeExampleOptions } from './check-home-example-options.mjs'
import { checkDevSample, checkRowPermalinks } from './check-dev-sample.mjs'
import { checkFolderTab, checkFolderTabPages, checkDeclarationControlAlignment, checkDeclarationControlsLevel, checkMemberBodyInsets, checkNativeSignatureGeometry, checkNativeSignatureLinks } from './check-native-layout.mjs'
import { checkBadgeCentring, checkMentionDensity, checkUsageChips } from './check-badge-centring.mjs'
import { checkPlayerRail } from './check-player-rail.mjs'
import { checkBlockLinksUndecorated, checkKindBadgeLinks, checkKindBadgeLinksFail, checkExternalLinkFirstPaint, checkRequiredAppearance, checkTmuxReferencePreviews, checkTmuxReferencePreviewsFail, checkWebAnalytics, checkWebAnalyticsTransitions } from './check-page-readiness.mjs'
import { checkTypeParameters } from './check-type-parameters.mjs'
import { checkTmuxKeys, TMUX_KEY_PAGES } from './check-tmux-keys.mjs'
import { checkSidebarDemo } from './check-sidebar-demo.mjs'
import { checkGuideRedirect } from './check-navigation.mjs'

const apiNavigationOnly = process.argv.includes('--api-navigation')
const apiAnchorsOnly = process.argv.includes('--api-anchors')
const apiStickyOnly = process.argv.includes('--api-sticky')
const permalinkRevealOnly = process.argv.includes('--permalink-reveal')
const typeParametersOnly = process.argv.includes('--type-parameters')
const requiredAppearanceOnly = process.argv.includes('--required-appearance')
const apiSignaturesOnly = process.argv.includes('--api-signatures')
const referenceLayoutOnly = process.argv.includes('--reference-layout')
const memberBodiesOnly = process.argv.includes('--member-bodies')
const keywordHelpOnly = process.argv.includes('--keyword-help')
const signaturePorts = apiSignaturesOnly ? API_MODEL_PORTS
  : API_MODEL_PORTS.filter((port) => ['py', 'ts'].includes(port.slug))
const referencePreferencesOnly = process.argv.includes('--reference-preferences')
const globalHeaderOnly = process.argv.includes('--global-header')
const headerMenuSectionsOnly = process.argv.includes('--header-menu-sections')
const statusBadgesOnly = process.argv.includes('--status-badges')
const productNoticeOnly = process.argv.includes('--product-notice')
const badgeCentringOnly = process.argv.includes('--badge-centring')
const folderTabOnly = process.argv.includes('--folder-tab')
const playerRailOnly = process.argv.includes('--player-rail')
const referencePreviewsOnly = process.argv.includes('--reference-previews')
const homeLauncherOnly = process.argv.includes('--home-launcher')
const homeControlsOnly = process.argv.includes('--home-controls')
const sampleOnly = process.argv.includes('--sample')
const tmuxKeysOnly = process.argv.includes('--tmux-keys')
const serveOnly = process.argv.includes('--serve')
const requestedBrowserPort = process.env.LIBTMUX_DOCS_BROWSER_PORT
assert(requestedBrowserPort === undefined || /^\d+$/.test(requestedBrowserPort)
  && Number(requestedBrowserPort) >= 1 && Number(requestedBrowserPort) <= 65535,
  'LIBTMUX_DOCS_BROWSER_PORT must be an integer from 1 to 65535')
const documentationNavigationOnly = process.argv.includes('--documentation-navigation')
const guideRedirectOnly = process.argv.includes('--guide-redirect')
const sidebarDemoOnly = process.argv.includes('--sidebar-demo')
const shardArg = process.argv.find((arg) => arg.startsWith('--shard='))
const listShardsArg = process.argv.find((arg) => arg.startsWith('--list-shards='))
const parseShardSpec = (spec) => {
  const match = /^(\d+)\/(\d+)$/.exec(spec)
  assert(match, `--shard must have the form <index>/<total>: ${spec}`)
  const index = Number(match[1])
  const total = Number(match[2])
  assert(total >= 1 && index >= 1 && index <= total, `invalid shard range: ${spec}`)
  return { index, total }
}
const shardSpec = shardArg ? parseShardSpec(shardArg.slice('--shard='.length)) : undefined
const CHECK_SHARD_NAMES = [
  'quick-and-misc',
  'header-menu-sections',
  'global-header',
  'kind-badges',
  'product-notice',
  'reference-suite',
  'navigation-suite',
  'main-walk',
  'api-sticky-and-types',
  'badges-and-layout',
  'previews-and-status',
  'api-navigation-and-anchors',
]
if (listShardsArg) {
  const total = Number(listShardsArg.slice('--list-shards='.length))
  assert(Number.isInteger(total) && total >= 1, `--list-shards must be a positive integer: ${listShardsArg}`)
  for (let i = 1; i <= total; i += 1) {
    const names = CHECK_SHARD_NAMES.filter((_, idx) => idx % total === i - 1)
    console.log(`shard ${i}/${total}: ${names.join(', ')}`)
  }
  process.exit(0)
}
const workspacePortCount = PORTS.filter((port) => productAvailable(port, 'workspace')).length

Object.assign(process.env, {
  LIBTMUX_DOCS_SITE: 'https://libtmux.org',
  LIBTMUX_DOCS_BASE: '/', LIBTMUX_DOCS_ROOT: '/',
  LIBTMUX_DOCS_PORT: '',
  LIBTMUX_DOCS_VERSION: 'latest',
})
// Astro always writes root/.astro, so a separate cacheDir alone cannot isolate it.
const source = fileURLToPath(new URL('../', import.meta.url))
// Astro resolves external component styles against the nearest shared path.
// Keep the isolated root beside its dependencies, rather than under /tmp.
const cache = join(source, '../node_modules/.cache')
mkdirSync(cache, { recursive: true })
const mirror = mkdtempSync(join(cache, 'libtmux-docs-browser-'))
process.on('exit', () => rmSync(mirror, { recursive: true, force: true }))
const root = join(mirror, 'site')
mkdirSync(root)
cpSync(join(source, 'src'), join(root, 'src'), { recursive: true })
writeFileSync(join(root, 'src/pages/sidebar-free-layout.astro'), `---
import DocsLayout from '../layouts/DocsLayout.astro'
---
<DocsLayout title="Empty table of contents" description="A reading page without section headings." pagePath="sidebar-free-layout">
  <p>This article has no sections, so its content should fill the available column.</p>
</DocsLayout>
`)
for (const file of ['astro.config.ts', 'ec.config.mjs', 'package.json', 'tsconfig.json']) cpSync(join(source, file), join(root, file))
for (const file of ['public', 'node_modules']) symlinkSync(join(source, file), join(root, file), 'dir')
for (const file of ['scripts', 'packages', 'node_modules']) symlinkSync(join(source, '..', file), join(mirror, file), 'dir')
// Keep browser component fixtures outside the native tmux content tree.
mkdirSync(join(root, 'src/browser-probes'))
cpSync(join(source, 'test/fixtures/browser-code-tabs.md'), join(root, 'src/browser-probes/code-tabs.md'))
writeFileSync(join(root, 'src/pages/code-tabs-probe.astro'), `---
import DocsLayout from '../layouts/DocsLayout.astro'
import { Content } from '../browser-probes/code-tabs.md'
import { withRoot } from '../lib/site-root'
---
<DocsLayout title="Code tabs browser fixture" pagePath="code-tabs-probe" tableOfContents={false}>
  <p><a href={withRoot('/code-tabs-probe/?from=client')}>Open the code tabs fixture</a></p>
  <Content />
</DocsLayout>
`)
const analyticsProbe = join(root, 'src/pages/analytics-router-probe')
mkdirSync(analyticsProbe)
writeFileSync(join(analyticsProbe, '[page].astro'), `---
import { ClientRouter } from 'astro:transitions'
import { initializeWebAnalytics } from '../../lib/web-analytics'
import { withRoot } from '../../lib/site-root'
export function getStaticPaths() {
  return ['first', 'second'].map((page) => ({ params: { page } }))
}
const { page } = Astro.params
---
<html lang="en"><head><ClientRouter fallback="swap" /><title>Analytics router probe</title>
  <script is:inline set:html={\`(\${initializeWebAnalytics.toString()})(\${JSON.stringify(withRoot('/_shell/web-analytics.json'))});\`} />
</head>
<body><main><h1>{page} analytics article</h1><p><code>libtmux.Server()</code></p>
  <a href="/analytics-router-probe/second/" id="analytics-next">Next article</a>
  <a href="https://example.com/">External link</a>
</main></body></html>
`)
// Exercise the production reference page in the root server. Its port and
// owner id are the same props its port route supplies, without another Vite boot.
writeFileSync(join(root, 'src/pages/api-example-probe.astro'), `---
import Reference from './reference/[...slug].astro'
---
<Reference port="ts" ownerId="pane.Pane.capture" />
`)
writeFileSync(join(root, 'src/pages/api-body-probe.astro'), `---
import ApiEntry from '../components/api/ApiEntry.astro'
import DocsLayout from '../layouts/DocsLayout.astro'
import { API_MODELS, indexFor } from '../lib/api-models'
import '../styles/api.css'
import '../styles/vendor/gp-sphinx-api.css'
const model = API_MODELS.scala
const owner = model.symbols.find((symbol) => symbol.name === 'PaneFields')
const cases = [
  { name: 'hidden', showSummary: false },
  { name: 'visible', showSummary: true },
  { name: 'description', showSummary: false, body: 'Retained declaration description.' },
]
---
<DocsLayout title="Declaration body visibility" tableOfContents={false}>
  {cases.map(({ name, showSummary, body }) => <section data-body-case={name}>
    <ApiEntry symbol={{ ...owner, id: 'body.' + name, doc: { ...owner.doc, body } }}
      index={indexFor(model, (entry) => '#' + entry.id)} language="scala" showSummary={showSummary} />
  </section>)}
</DocsLayout>
`)
writeFileSync(join(root, 'src/pages/api-signature-probe.astro'), `---
import ApiEntry from '../components/api/ApiEntry.astro'
import DocsLayout from '../layouts/DocsLayout.astro'
import { API_MODELS, indexFor } from '../lib/api-models'
import { API_MODEL_PORTS, referenceUrl } from '../lib/ports'
import { apiSignatureLayouts } from '../lib/code-layout'
import { nativeSignatureText, usesNativeSignatures } from '../lib/api-sections'
import '../styles/api.css'
import '../styles/vendor/gp-sphinx-api.css'
const entries = API_MODEL_PORTS.filter(({ slug }) => ${JSON.stringify(signaturePorts.map((port) => port.slug))}.includes(slug))
  .flatMap(({ slug: port }) => {
  const model = API_MODELS[port]
  const callable = model.symbols.filter((symbol) => symbol.signatures.some((signature) =>
    signature.params.length > 0 && signature.returns))
  let symbol = callable.find((symbol) => /capture/i.test(symbol.name)) ?? callable[0]
  if (!symbol) {
    // Native method records can omit inferred return types, as Julia does.
    const native = model.symbols.filter((entry) => usesNativeSignatures(entry, port) &&
      entry.signatures.some((signature) => signature.params.length > 0 ||
        (port === 'haskell' && entry.kind === 'function' && !signature.methodKind &&
          signature.raw?.includes(' :: ') && signature.raw.includes(' -> '))) &&
      entry.signatures.every((signature) => typeof signature.raw === 'string' && signature.raw.trim()))
    symbol = native.find((entry) => entry.kind === 'function' && /capture/i.test(entry.name)) ?? native[0]
  }
  if (!symbol) throw new Error('API signature fixture is missing a parameterized callable for ' + port)
  const scalar = model.symbols.find((symbol) => symbol.signatures.length === 0 && symbol.type && symbol.value)
  return [symbol, scalar].filter(Boolean).map((symbol) => ({ port, model, symbol }))
})
const nativeDeclarations = new Map()
for (const { port, symbol } of entries) {
  const layouts = await apiSignatureLayouts(symbol, port)
  nativeDeclarations.set(symbol, symbol.signatures.map((signature) =>
    layouts.get(signature)?.text ?? nativeSignatureText(symbol, signature, port)))
}
---
<DocsLayout title="API signature layout" tableOfContents={false}>
  {entries.map(({ port, model, symbol }) => (
    <section data-signature-port={port} data-signature-model={JSON.stringify(symbol)}
      data-signature-native={JSON.stringify(nativeDeclarations.get(symbol))}>
      <ApiEntry symbol={{ ...symbol, doc: undefined }} index={indexFor(model, (entry) => referenceUrl(port, entry.slug))} port={port} />
    </section>
  ))}
</DocsLayout>
`)
for (const { slug: port } of PORTS) {
  const directory = join(root, `src/pages/${port}/reference`)
  mkdirSync(directory, { recursive: true })
  writeFileSync(join(directory, '[...slug].astro'), `---
import Reference from '../../reference/[...slug].astro'
import { API_MODELS } from '../../../lib/api-models'
import { coreApiSymbols } from '../../../lib/product-api'
export function getStaticPaths() {
  const model = API_MODELS.${port}
  return [{ params: { slug: undefined }, props: { port: '${port}' } },
    ...coreApiSymbols(model).map((owner) => ({ params: { slug: owner.slug }, props: { port: '${port}', ownerId: owner.id } }))]
}
const { port, ownerId } = Astro.props
---
<Reference port={port} ownerId={ownerId} />
`)
  writeFileSync(join(directory, '[...slug].md.ts'), `
import { API_MODELS } from '../../../lib/api-models'
import { coreApiSymbols } from '../../../lib/product-api'
export { GET } from '../../reference/[...slug].md'
export function getStaticPaths() {
  const model = API_MODELS.${port}
  return coreApiSymbols(model).map((owner) => ({ params: { slug: owner.slug },
    props: { port: '${port}', id: owner.id } }))
}
`)
  writeFileSync(join(directory, 'glossary.astro'), `---
import ApiReference from '../../../components/api/ApiReference.astro'
import { API_MODELS } from '../../../lib/api-models'
---
<ApiReference model={API_MODELS.${port}} glossary />
`)
  for (const format of ['json', 'md']) writeFileSync(join(directory, `glossary.${format}.ts`), `
export { GET } from '../../reference/glossary.${format}'
`)
  writeFileSync(join(directory, '[...slug].preview.json.ts'), `
import { API_MODELS } from '../../../lib/api-models'
import { symbolPreview, glossaryPreview } from '../../../lib/link-preview'
import { PORT_BY_SLUG, referenceUrl } from '../../../lib/ports'
import { coreApiSymbols } from '../../../lib/product-api'
export { GET } from '../../[...slug].preview.json'
export function getStaticPaths() {
  const model = API_MODELS.${port}
  const glossary = referenceUrl(PORT_BY_SLUG.${port}, 'latest') + 'glossary/'
  return [{ params: { slug: 'glossary' }, props: { preview: glossaryPreview(glossary) } },
    ...coreApiSymbols(model).map((owner) => ({ params: { slug: owner.slug },
      props: { preview: symbolPreview(model, owner, 'latest') } }))]
}
`)
  writeFileSync(join(directory, 'tree.json.ts'), `
import { referenceTree } from '../../../lib/api-tree'
export const GET = () => new Response(JSON.stringify(referenceTree('${port}')), {
  headers: { 'Content-Type': 'application/json' },
})
`)
  // A port's own build writes these below its address. Here one server answers for every port, so a page's
  // redirect, which is relative to the build's address, names the port first.
  writeFileSync(join(root, `src/pages/${port}/[...slug].astro`), `---
import Page, { pathsFor } from '../[...slug].astro'
export const getStaticPaths = () => pathsFor('${port}')
const { redirect } = Astro.props
---
<Page {...Astro.props} redirect={redirect === undefined ? undefined : ['${port}', redirect].filter(Boolean).join('/')} />
`)
  for (const format of ['json', 'md', 'preview.json']) writeFileSync(join(root, `src/pages/${port}/[...slug].${format}.ts`), `
import { pathsFor } from '../[...slug].${format}'
export { GET } from '../[...slug].${format}'
export const getStaticPaths = () => pathsFor('${port}')
`)
  writeFileSync(join(root, `src/pages/${port}/index.astro`), `---
import Home from '../index.astro'
---
<Home port="${port}" />
`)
}
let server, browser
const terminate = async () => {
  await browser?.close()
  await server?.stop()
  process.exit(1)
}
process.on('SIGTERM', terminate)
process.on('SIGINT', terminate)
const startServer = () => dev({ root, cacheDir: join(mirror, 'cache'),
  devToolbar: { enabled: false },
  vite: { cacheDir: join(mirror, 'vite'),
    ...(serveOnly ? { plugins: [{ name: 'source-preview-aliases', configureServer(viteServer) {
      // Run before Astro's base-path guard, including requests for HTML.
      return () => viteServer.middlewares.stack.unshift({ route: '', handle(request, response, next) {
        const url = request.url ?? '/'
        const path = url.split('?')[0]
        if (path !== '/' && path !== '/demo' && !path.startsWith('/demo/')) return next()
        response.writeHead(302, { Location: url })
        response.end()
      } })
    } }] } : {}),
    ...(requestedBrowserPort === undefined ? {} : { server: { strictPort: true } }) }, logLevel: 'error',
  server: { host: '127.0.0.1', port: requestedBrowserPort === undefined
    ? (serveOnly ? 53971 : 0) : Number(requestedBrowserPort) } })
server = await startServer()
const base = `http://127.0.0.1:${server.address.port}`
if (serveOnly) {
  console.log(`Combined source preview: ${base}/`)
  await new Promise(() => {})
}

// Vite can reload once after its initial dependency optimization.
async function retryReload(check, page) {
  try {
    await check()
  } catch (error) {
    const message = String(error)
    const navigation = message.match(/Navigation to "([^"]+)" is interrupted by another navigation to "([^"]+)"/)
    const samePageReload = navigation && navigation[1] === navigation[2] && navigation[1].startsWith(`${base}/`)
    if (!/Execution context was destroyed|Appearance document changed during required-resource check/.test(message) && !samePageReload) throw error
    if (samePageReload && page) await page.waitForURL(navigation[2], { waitUntil: 'load' })
    await check()
  }
}

async function checkSignatureLayouts(browser, base) {
  const page = await newCheckPage(browser, base, { javaScriptEnabled: false })
  try {
    await page.goto(`${base}/api-signature-probe/`, { waitUntil: 'load' })
    const entries = page.locator('[data-signature-port]')
    assert.equal(new Set(await entries.evaluateAll((elements) => elements.map((entry) =>
      entry.dataset.signaturePort))).size, signaturePorts.length)
    for (const width of [1440, 768, 390]) {
      await page.setViewportSize({ width, height: 1000 })
      for (const entry of await entries.all()) {
        const port = await entry.getAttribute('data-signature-port')
        const model = JSON.parse(await entry.getAttribute('data-signature-model'))
        const signature = entry.locator('.gp-sphinx-api-signature:visible')
        assert.equal(await signature.count(), 1, `${port}: one visible signature at ${width}px`)
        const clean = (text) => text.replace(/\s+/g, ' ').trim()
        assert.equal(await entry.locator('.gp-sphinx-api-signature').count(), 1,
          `${port}: one declaration serves every layout`)
        for (const fold of await signature.locator('details').all()) {
          if (await fold.getAttribute('open') === null) {
            await fold.locator('summary').focus()
            await page.keyboard.press('Enter')
          }
        }
        const visibleText = clean(await signature.innerText())
        if (await signature.locator('.api-native-signature').count()) {
          const declarations = JSON.parse(await entry.getAttribute('data-signature-native'))
          assert(Array.isArray(declarations) && declarations.every((text) => typeof text === 'string' && text.trim()),
            `${port}: prepared native declarations are bound to the fixture`)
          assert.equal(declarations.length, model.signatures.length, `${port}: every native declaration is checked`)
          for (const declaration of declarations) assert(visibleText.includes(clean(declaration)),
            `${port}: native declaration survives at ${width}px`)
        } else {
          // A stub may name a family of repeated bool flags once ("12 more keyword flags"), because the parameter list shows each
          // (design system Signature): every other parameter is shown, in order, and the summary counts exactly the bool flags left out.
          const blocks = await signature.locator('.api-signature-parameters').evaluateAll((nodes) => nodes.map((node) => ({
            names: [...node.querySelectorAll('.sig-param > :is(.n, .api-parameter-name)')].map((name) => name.textContent),
            summarised: Number(/(\d+) more/.exec(node.querySelector('.api-signature-summary')?.textContent ?? '')?.[1] ?? 0),
          })))
          assert.equal(blocks.length, model.signatures.length, `${port}: one parameter list per declaration at ${width}px`)
          for (const [index, declaration] of model.signatures.entries()) {
            const { names, summarised } = blocks[index]
            const shown = declaration.params.filter((param) => names.includes(param.name))
            const left = declaration.params.filter((param) => !names.includes(param.name))
            assert.deepEqual(names, shown.map((param) => param.name), `${port}: all parameters survive at ${width}px, in order`)
            assert.equal(left.length, summarised, `${port}: the stub's summary counts every parameter it leaves out at ${width}px`)
            assert(left.every((param) => /\bbool\b/.test(param.type ?? '')), `${port}: only bool flags are summarised at ${width}px: ${left.map((param) => param.name)}`)
          }
          assert.deepEqual((await signature.locator('.sig-return-typehint').allTextContents()).map(clean),
            model.signatures.flatMap((declaration) => declaration.returns ? [clean(declaration.returns)] : []),
            `${port}: all return types survive at ${width}px`)
          for (const declaration of model.signatures) {
            for (const param of declaration.params) {
              if (param.default) assert(visibleText.includes(param.default), `${port}: default remains visible`)
            }
          }
          if (model.signatures.length === 0) {
            assert(visibleText.includes(clean(model.type)), `${port}: attribute type survives`)
            assert(visibleText.includes(model.value), `${port}: attribute value survives`)
          }
        }
        assert(await signature.evaluate((element) => element.getBoundingClientRect().right <= innerWidth + 1),
          `${port}: declaration fits at ${width}px`)
      }
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
        `API signatures fit at ${width}px`)
    }
    console.log(`API signatures: ${signaturePorts.length} ports retain declarations without JavaScript at 1440/768/390px`)
    await page.goto(`${base}/fsharp/reference/libtmux-fsharp-server/`, { waitUntil: 'load' })
    const module = page.locator('dt[data-symbol-id="LibTmux.FSharp.Server"]')
    for (const colorScheme of apiSignaturesOnly ? ['light', 'dark'] : ['light']) {
      await page.emulateMedia({ colorScheme })
      for (const width of [1440, 803, 390]) {
        await page.setViewportSize({ width, height: 900 })
        const header = await module.boundingBox()
        const toolbar = await module.locator('.gp-sphinx-api-layout-right').boundingBox()
        // Kind and source share a folder tab on the card's top edge; nothing of it is inside the header.
        assert(toolbar.x >= header.x && toolbar.x + toolbar.width <= header.x + header.width + 1
          && toolbar.y + toolbar.height <= header.y + 1,
        `${colorScheme}/${width}px: module folder tab stands above its header`)
        await checkFolderTab(module, `${colorScheme}/${width}px: module declaration`)
        assert(header.height < 50, `${colorScheme}/${width}px: short module header stays compact`)
      }
    }
    await page.goto(`${base}/fsharp/reference/libtmux-fsharp-server-tryfindclient/`, { waitUntil: 'load' })
    const declaration = page.locator('dt[data-symbol-id="LibTmux.FSharp.Server.tryFindClient"]')
    for (const colorScheme of apiSignaturesOnly ? ['light', 'dark'] : ['light']) {
      await page.emulateMedia({ colorScheme })
      for (const width of [1440, 803, 390]) {
        await page.setViewportSize({ width, height: 900 })
        const keyword = declaration.locator('.api-keyword', { hasText: 'val' })
        const name = declaration.locator('.api-declaration-name')
        assert.equal(await name.innerText(), 'tryFindClient')
        const colors = await Promise.all([keyword, name, declaration.locator('.api-parameter-name').first()]
          .map((token) => token.evaluate((element) => getComputedStyle(element).color)))
        assert.equal(new Set(colors).size, 3, `${colorScheme}/${width}px: keyword, function and parameters are distinct`)
        for (const arrow of await declaration.locator('.api-operator').all()) {
          assert.equal(await arrow.evaluate((element) => element.getClientRects().length), 1,
            `${colorScheme}/${width}px: arrows remain intact`)
        }
        assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
          `${colorScheme}/${width}px: F# signature fits`)
        if (width === 803) {
          // The formatted declaration breaks after the name, so the first argument is one row below.
          const first = await keyword.boundingBox()
          const parameter = await declaration.locator('.api-parameter-name').first().boundingBox()
          const lineHeight = await declaration.locator('.api-native-signature').evaluate((element) => Number.parseFloat(getComputedStyle(element).lineHeight))
          const rows = (parameter.y + parameter.height / 2 - first.y - first.height / 2) / lineHeight
          assert(Math.abs(rows - 1) < 0.25, 'F# source indentation does not force an empty signature row')
        }
      }
    }
    assert.equal(await page.locator('.gp-sphinx-api-parameters a', { hasText: 'System.ArgumentException' })
      .getAttribute('href'), 'https://learn.microsoft.com/dotnet/api/system.argumentexception')
    await page.goto(`${base}/kotlin/reference/`, { waitUntil: 'load' })
    const helper = page.locator('.api-index-card[id="io.github.libtmux.kotlin.withServer"]')
    assert.equal(await helper.count(), 1, 'Kotlin withServer has one index card')
    assert.equal(await page.locator('.api-index-section .gp-sphinx-api-container').count(), 0,
      'Browse pages link to declarations instead of expanding them inline')
    await helper.locator('.api-index-card__link').click()
    assert.match(page.url(), /\/reference\/io-github-libtmux-kotlin-withserver\/$/,
      'The function card opens its individual reference page')
    assert.equal(await page.locator('dt[data-symbol-id="io.github.libtmux.kotlin.withServer"]').count(), 1,
      'The individual page retains the complete declaration')
    const kotlin = page.locator('dt[data-symbol-id="io.github.libtmux.kotlin.withServer"]')
    for (const colorScheme of apiSignaturesOnly ? ['light', 'dark'] : ['light']) {
      await page.emulateMedia({ colorScheme })
      for (const width of apiSignaturesOnly ? [1920, 1440, 803, 768, 390, 320] : [803, 390]) {
        await page.setViewportSize({ width, height: 1000 })
        const header = await kotlin.boundingBox()
        const toolbar = await kotlin.locator('.gp-sphinx-api-layout-right').boundingBox()
        if (width === 803 || width === 1920) {
          const level = await checkDeclarationControlsLevel(kotlin, `${colorScheme}/${width}px: folder tab badges share a row`)
          assert.equal(level.mode, 'corner', `${colorScheme}/${width}px: kind and source share the declaration's folder tab`)
        }
        assert(toolbar.x >= header.x && toolbar.x + toolbar.width <= header.x + header.width + 1,
          `${colorScheme}/${width}px: the folder tab stays within the header's width`)
        await checkFolderTab(kotlin, `${colorScheme}/${width}px: Kotlin declaration`)
        assert(toolbar.height < 30, `${colorScheme}/${width}px: badges and links stay in one compact row`)
        assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
          `${colorScheme}/${width}px: declaration and toolbar fit without clipping`)
      }
    }
    console.log('Native browse layout: compact F# modules and linked Kotlin function cards work without JavaScript')
    const { measured } = await checkDeclarationControlAlignment(browser, base)
    console.log(`Declaration controls: ${measured.length} sampled headers keep their controls level, beside the first line or in the folder tab, at 1440/768/500/390px`)
  } finally {
    await page.close()
  }
}

async function checkKeywordHelp(browser, base) {
  const fullMatrix = apiSignaturesOnly || keywordHelpOnly
  for (const javaScriptEnabled of [false, true]) {
    const page = await newCheckPage(browser, base, { javaScriptEnabled })
    const errors = []
    page.on('pageerror', (error) => errors.push(error.message))
    page.setDefaultTimeout(5000)
    try {
      for (const colorScheme of fullMatrix ? ['light', 'dark'] : ['light']) {
        await page.emulateMedia({ colorScheme })
        for (const width of fullMatrix ? [803, 390] : [390]) {
          await page.setViewportSize({ width, height: 900 })
          await page.goto(`${base}/kotlin/reference/io-github-libtmux-kotlin-withserver/`)
          await page.evaluate(() => document.fonts.ready)
          const trigger = page.locator('dt.api-native-header .api-keyword-trigger').first()
          const id = await trigger.getAttribute('popovertarget')
          const panel = page.locator(`[id="${id}"]`)
          const declaration = page.locator('dt.api-native-header').first()
          await trigger.scrollIntoViewIfNeeded()
          const before = await declaration.boundingBox()
          await trigger.focus()
          if (!javaScriptEnabled) await page.keyboard.press('Enter')
          await panel.waitFor({ state: 'visible' })
          if (javaScriptEnabled) await page.evaluate(() => new Promise(requestAnimationFrame))
          const box = await panel.boundingBox()
          // Chromium can reserve a stable gutter while clientWidth still includes it.
          const viewport = await page.evaluate(() => {
            const { left, right, width } = document.documentElement.getBoundingClientRect()
            return { left, right, width, height: innerHeight }
          })
          assert(box.x >= viewport.left && box.y >= 0 && box.x + box.width <= viewport.right + 1 && box.y + box.height <= viewport.height + 1,
            `${colorScheme}/${width}px/JS=${javaScriptEnabled}: keyword help stays inside the viewport: ${JSON.stringify({ box, viewport })}`)
          if (!javaScriptEnabled) {
            assert(Math.abs(box.x + box.width / 2 - (viewport.left + viewport.right) / 2) < 1 && Math.abs(box.y + box.height / 2 - viewport.height / 2) < 1,
              `Native keyword help stays centered without JavaScript: ${JSON.stringify({ box, viewport })}`)
          }
          const after = await declaration.boundingBox()
          assert.equal(after.height, before.height, 'Keyword help does not change the signature height')
          const docs = panel.getByRole('link', { name: 'Language documentation' })
          assert.equal(await docs.getAttribute('href'), 'https://kotlinlang.org/docs/coroutines-basics.html#suspending-functions')
          const close = panel.getByRole('button', { name: 'Close preview', exact: true })
          await page.keyboard.press('Tab')
          assert(await close.evaluate((element) => element === document.activeElement), 'Tab reaches the close control first')
          await page.keyboard.press('Tab')
          assert(await docs.evaluate((element) => element === document.activeElement), 'Tab reaches the documentation link')
          await page.keyboard.press('Escape')
          await panel.waitFor({ state: 'hidden' })
          await page.setViewportSize({ width, height: 360 })
          await page.keyboard.press('Enter')
          await panel.waitFor({ state: 'visible' })
          if (javaScriptEnabled) await page.evaluate(() => new Promise(requestAnimationFrame))
          const reopened = await panel.boundingBox()
          assert(reopened.y >= 0 && reopened.y + reopened.height <= 361,
            'Keyboard reopening after a resize uses the current viewport')
          await page.keyboard.press('Escape')
          await panel.waitFor({ state: 'hidden' })
          await page.setViewportSize({ width, height: 900 })
          await trigger.click()
          await panel.waitFor({ state: 'visible' })
          await close.click()
          await panel.waitFor({ state: 'hidden' })
          if (javaScriptEnabled) {
            await page.mouse.move(0, 0)
            await trigger.evaluate((element) => element.blur())
            await trigger.hover()
            await panel.waitFor({ state: 'visible' })
            await docs.hover()
            assert(await panel.isVisible(), 'Hover help stays open while reaching its link')
            await docs.focus()
            await page.setViewportSize({ width, height: 360 })
            await page.evaluate(async () => {
              window.scrollTo(0, 0)
              await new Promise(requestAnimationFrame)
            })
            const resized = await panel.boundingBox()
            assert(resized.y >= 0 && resized.y + resized.height <= 361,
              'Open help remains in view after scrolling its keyword offscreen')
            await page.keyboard.press('Escape')
          }
        }
      }
      assert.deepEqual(errors, [], 'Keyword help does not raise JavaScript errors')
    } finally {
      await page.close()
    }
  }
  console.log('Keyword help: official docs, hover, keyboard, dismissal and viewport bounds pass with and without JavaScript')
}

async function checkMemberBodies(browser, base) {
  const measured = await checkMemberBodyInsets(browser, base)
  console.log(`Member bodies: ${measured} measured, padding alone sets the top and bottom inset at 1440/390px`)
}

async function checkReferenceAndHeroes(browser, base) {
  const page = await newCheckPage(browser, base, { reducedMotion: 'reduce' })
  page.setDefaultTimeout(process.env.CI ? 20000 : 10000)
  try {
    await page.goto(`${base}/api-body-probe/`)
    await page.locator('[data-body-case="visible"] .gp-sphinx-api-summary').waitFor({ state: 'visible' })
    assert.equal(await page.locator('[data-body-case="hidden"] dl.py > dd').count(), 0,
      'A suppressed summary does not create an empty declaration body')
    assert.match(await page.locator('[data-body-case="visible"] dl.py > dd').innerText(), /Typed fields/,
      'A visible summary retains its declaration body')
    assert.match(await page.locator('[data-body-case="description"] dl.py > dd').innerText(), /Retained declaration description/,
      'Other body content remains when the summary is suppressed')
    await page.goto(`${base}/scala/reference/io-github-libtmux-scaladsl-generated-panefields/`)
    assert.equal(await page.locator('.api-overview dl.py > dd').count(), 0,
      'PaneFields has a compact declaration without an empty body')
    assert.equal(await page.locator('.api-member-link').count(), 14, 'PaneFields keeps its members')
    const footerIcon = page.locator('footer a[aria-label="GitHub"]')
    await page.waitForFunction(() => document.querySelector('footer a[aria-label="GitHub"]')?.hasAttribute('data-external-link'))
    assert.equal(await footerIcon.evaluate((link) => getComputedStyle(link, '::after').content), 'none',
      'The external footer icon has no additional glyph')
    assert.match(await footerIcon.getAttribute('aria-description'), /^External site:/,
      'Icon links retain the external destination description')
    await page.goto(`${base}/go/reference/tmuxq-matching/`)
    const descriptionLink = page.getByRole('link', { name: 'Link to Description', exact: true })
    await descriptionLink.waitFor({ state: 'visible' })
    for (const width of [1035, 518, 390]) {
      await page.setViewportSize({ width, height: 897 })
      const placement = await descriptionLink.evaluate((link) => {
        const range = document.createRange()
        range.selectNodeContents(link.parentElement.firstChild)
        const label = range.getBoundingClientRect()
        const box = link.getBoundingClientRect()
        return { gap: box.left - label.right, width: box.width, height: box.height }
      })
      assert(placement.gap >= 0 && placement.gap <= 16, `${width}px: section permalink stays beside its heading`)
      assert(placement.width >= 24 && placement.height >= 24, `${width}px: section permalink has a comfortable target`)
    }
    await descriptionLink.focus()
    assert(await descriptionLink.evaluate((link) => parseFloat(getComputedStyle(link).outlineWidth) >= 2),
      'Section permalinks retain visible keyboard focus')
    await page.keyboard.press('Enter')
    assert.equal(new URL(page.url()).hash, '#tmuxq.Matching.description', 'The section permalink keeps its destination')
    await page.goto(`${base}/scala/reference/io-github-libtmux-scaladsl-window/`)
    const controls = page.locator('dt.api-native-header .gp-sphinx-api-layout-right').first()
    await controls.waitFor({ state: 'visible' })
    const centers = await controls.evaluate((row) => [...row.children].filter((node) => node.checkVisibility()).map((node) => {
      const box = node.getBoundingClientRect()
      return box.top + box.height / 2
    }))
    assert(centers.length >= 2 && Math.max(...centers) - Math.min(...centers) <= 1,
      'Declaration toolbar controls align vertically within their row')
    await checkApiExampleOwnership(page, base, 'api-example-probe/')
    for (const path of ['ts/workspace/', 'ruby/mcp/', 'cxx/workspace/', 'cxx/mcp/']) {
      await page.goto(`${base}/${path}`, { waitUntil: 'load' })
      const [slug, product] = path.split('/')
      const port = PORTS.find((entry) => entry.slug === slug)
      const hero = page.locator('.port-hero--product')
      assert.equal(await hero.count(), 1, `${path}: one product hero`)
      const heading = (await hero.locator('h1').textContent()).trim()
      assert.equal(heading, `tmux ${product === 'mcp' ? 'MCP server' : 'workspace manager'} for ${port.name}`, `${path}: the title names the product and the language`)
      assert(!heading.includes('(in development)'), `${path}: development stays in the callout`)
      assert.equal(await hero.locator('.port-link, .port-links').count(), 0, `${path}: a product hero has no link pills`)
      // The header's repository and registry chips open the shown product's directory and package (record 0093).
      const chips = await page.locator('[data-header-action][data-placement="bar"]:not([data-header-action="api"])').evaluateAll((links) => links.map((link) => link.getAttribute('href')))
      const own = productChips(port, product)
      assert.deepEqual(chips, [own.source.url, ...(own.package ? [own.package.registry.url] : [])], `${path}: header chips follow the product`)
      if (slug === 'cxx') {
        assert.equal(chips[0], `https://github.com/libtmux/libtmux-cxx/tree/master/apps/${product}`)
        assert.equal(chips.length, 1, 'C++ source applications do not advertise a registry package')
      }
      for (const width of [1440, 1024, 768, 600, 390, 344, 320]) {
        await page.setViewportSize({ width, height: 1000 })
        const mark = await hero.locator('img').boundingBox()
        const title = await hero.locator('h1').boundingBox()
        assert(mark && mark.width >= 40 && mark.width <= 72 && mark.width === mark.height, `${path}: ${width}px product mark`)
        assert(mark.x + mark.width <= title.x && title.y < mark.y + mark.height, `${path}: mark beside title`)
        assert(title.x + title.width <= width, `${path}: heading fits the viewport`)
        if (slug === 'ts') {
          const lead = await hero.locator('.port-hero__tagline').boundingBox()
          const credit = await hero.locator('[data-product-intro]').boundingBox()
          assert.equal(credit.x, lead.x, `${path}: the workspace credit lines up with the introduction`)
          assert.equal(lead.x, width < 480 ? mark.x : title.x, `${path}: the introduction uses the full phone width`)
          if (width < 480) {
            const heights = await page.locator('.page-end__links--products a').evaluateAll((links) =>
              links.map((link) => link.getBoundingClientRect().height))
            assert.equal(heights.length, 4, `${path}: both products and both links up`)
            assert(heights.every((height) => height >= 44), `${path}: ${width}px product and parent links reach 44px (${heights})`)
          }
          if (width >= 600) {
            const lines = await hero.locator('h1').evaluate((el) => el.offsetHeight / parseFloat(getComputedStyle(el).lineHeight))
            assert(Math.round(lines) <= 2, `${path}: ${width}px title fits on two lines`)
          }
        }
      }
    }
    console.log('Heroes: one product mark and heading, workspace credit aligned with the introduction, header links follow the product')
    await page.goto(`${base}/kotlin/reference/io-github-libtmux-kotlin-server-livestate/`)
    for (const width of [1440, 768, 390]) {
      await page.setViewportSize({ width, height: 900 })
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
        `Kotlin parameter and exception fields fit at ${width}px`)
      const copy = await page.getByRole('button', { name: 'Copy fully qualified name' }).boundingBox()
      const row = await page.locator('.api-source-details .api-qualified-name').boundingBox()
      assert(copy.y >= row.y - 1 && copy.y + copy.height <= row.y + row.height + 1,
        `The copy control sits inside the qualified-name row at ${width}px`)
      assert.equal(await page.locator('.api-reference-heading .api-qualified-name').count(), 0,
        `The heading carries no qualified-name line at ${width}px`)
    }
    for (const name of ['config', 'defaultTimeout', 'toKotlinDuration', 'Duration', 'CoroutineScope', 'StateFlow']) {
      assert(await page.locator('main a').filter({ hasText: new RegExp(`^${name}$`) }).count() > 0,
        `Kotlin liveState links ${name}`)
    }
    console.log('Native API: Kotlin call-chain links and parameter layout pass at 1440/768/390px')
    const qualified = page.locator('.api-source-details .api-qualified-name')
    const fullName = 'io.github.libtmux.kotlin.Server.liveState'
    const packageRow = page.locator('.api-source-details dt', { hasText: /^Package$/ }).locator('xpath=following-sibling::dd[1]')
    assert.equal(await packageRow.innerText(), 'io.github.libtmux.kotlin',
      'The source and package disclosure names the Kotlin package, which the heading no longer repeats')
    assert.equal(await qualified.locator('code').innerText(), fullName)
    for (const reject of [false, true]) {
      await page.evaluate((reject) => {
        Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
          writeText: async (text) => {
            window.__copiedQualifiedName = text
            if (reject) throw new Error('Clipboard denied')
          },
        } })
      }, reject)
      await qualified.getByRole('button', { name: 'Copy fully qualified name' }).click()
      await page.waitForFunction((reject) => document.querySelector('.api-copy-status').textContent
        .startsWith(reject ? 'Copy failed' : 'Name copied'), reject)
      assert.equal(await page.evaluate(() => window.__copiedQualifiedName), fullName)
    }
    const anchors = await page.locator('[id]').evaluateAll((elements) => elements.map((element) => element.id))
    assert.equal(anchors.filter((id) => id === fullName).length, 1, 'Page title and declaration have distinct anchors')
    console.log('Qualified names: a row of the source and package disclosure, exact copied identity and clipboard refusal pass')
    await page.setViewportSize({ width: 1440, height: 900 })
    // The section bar under the title is a symbol page's one outline (design system PageApiDetail, "Removed or moved").
    const contents = page.getByRole('navigation', { name: 'Reference sections', exact: true })
    assert(await contents.isVisible(), 'Wide reference pages show section navigation')
    assert.equal(await page.getByRole('navigation', { name: 'On this page', exact: true }).count(), 0, 'A symbol page draws no second outline')
    assert.deepEqual(await page.locator('[data-api-section-link]').evaluateAll((links) => links
      .map((link) => decodeURIComponent(link.hash.slice(1)))
      .filter((id) => [...document.querySelectorAll('[id]')].filter((element) => element.id === id).length !== 1)), [],
    'Every reference section link has exactly one target')
    await contents.getByRole('link', { name: 'Parameters', exact: true }).click()
    await page.waitForFunction(() => document.querySelector('.api-section-links a[aria-current="location"]')?.firstChild?.textContent === 'Parameters')
    await page.goto(`${base}/kotlin/reference/io-github-libtmux-kotlin-server/`)
    const memberNames = await page.locator('.api-member-link').allTextContents()
    assert.deepEqual(memberNames.slice(0, 3), ['sessions', 'windows', 'panes'])
    assert.equal(new Set(memberNames).size, memberNames.length, 'Grouped members appear once')
    // The Related types cards are the one place a symbol page names its related types (PageApiDetail, "Removed or moved").
    assert(await page.locator('.api-related-card > a[title="io.github.libtmux.kotlin.Session"]').count(), 'The Related types cards name Session')
    for (const width of [1440, 768, 390]) {
      await page.setViewportSize({ width, height: 900 })
      assert.equal(await page.locator('api-page-contents').isVisible(), false, `A symbol page draws no contents column at ${width}px`)
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `Reference columns fit at ${width}px`)
    }
    console.log('Reference contents: section targets, active links, related declarations and grouped member order pass')
    await page.goto(`${base}/scala/reference/io-github-libtmux-scaladsl-server-windows/`)
    const signature = page.locator('dt.api-native-header').first()
    const links = await checkNativeSignatureLinks(signature,
      JSON.parse(readFileSync(join(source, 'src/data/api/scala.json'), 'utf8')).symbols
        .find((symbol) => symbol.id === 'io.github.libtmux.scaladsl.Server.windows'))
    for (const name of ['def', 'extension', 'self', 'windows', 'id', 'expression']) {
      assert(!links.some((link) => link.name === name && !link.parameter), `${name} is a declaration token, not an API link`)
    }
    for (const name of ['Server', 'Window', 'io.github.libtmux.scaladsl.WindowId']) {
      assert(links.some((link) => link.name === name), `Scala signature links ${name}`)
    }
    assert(links.filter((link) => link.name === 'Vector').every((link) =>
      link.href === 'https://www.scala-lang.org/api/3.x/scala/collection/immutable/Vector.html'),
    'Scala Vector links to its own collection type')
    for (const width of [1440, 768, 390]) {
      await page.setViewportSize({ width, height: 900 })
      await checkNativeSignatureGeometry(signature)
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
        `Scala overloads fit at ${width}px`)
    }
    console.log('Scala overloads: local parameter targets, API links and available code width pass with aligned metadata')
    await page.goto(`${base}/kotlin/reference/io-github-libtmux-kotlin-server-session/`)
    const errors = page.locator('[id="io.github.libtmux.kotlin.Server.session.errors"] + dd')
    assert.match(await errors.innerText(), /NoMatch/)
    assert.match(await errors.innerText(), /MultipleMatches/)
    assert.match(await errors.innerText(), /session\(expression\)/, 'Errors identify the expression overload')
    const fieldIds = await page.locator('.gp-sphinx-api-parameters [id]').evaluateAll((elements) => elements.map((element) => element.id))
    assert.equal(fieldIds.length, new Set(fieldIds).size, 'Overload parameters retain unique anchors')
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'Overload field labels fit on a phone')
    await page.goto(`${base}/kotlin/reference/io-github-libtmux-kotlin-options-get/`)
    assert(await page.locator('[id="io.github.libtmux.kotlin.Options.get.returns"] + dd').innerText(),
      'The earlier get overload retains its return documentation')
    console.log('Overload contracts: earlier errors and returns render with their owning calls and unique anchors')
    // Titles follow documentationTitle: name, then language and kind, then the site while it fits TITLE_BUDGET (60).
    for (const [slug, qualifiedName, title] of [
      ['server-server', 'io.github.libtmux.Server', 'io.github.libtmux.Server | Java API reference | libtmux.org'],
      ['server-server-builder-dv7l', 'io.github.libtmux.Server.Builder', 'io.github.libtmux.Server.Builder | Java API reference'],
      ['server-server-sessions', 'io.github.libtmux.Server.sessions', 'io.github.libtmux.Server.sessions | Java API reference'],
    ]) {
      await page.goto(`${base}/java/reference/io-github-libtmux-${slug}/`)
      assert.equal(await page.title(), title)
      assert.equal(await page.locator('.api-source-details dt', { hasText: /^Package$/ }).locator('xpath=following-sibling::dd[1]').innerText(), 'io.github.libtmux',
        'The source and package disclosure names the Java package')
      assert.equal(await page.locator('.api-qualified-name [data-api-copy-name]').getAttribute('data-api-copy-name'), qualifiedName)
      const legacyId = qualifiedName.replace('libtmux.Server', 'libtmux.Server.Server')
      assert(await page.locator(`[id="${legacyId}"]`).evaluate((element) => element.matches('dt.gp-sphinx-api-header')),
        'The stable symbol fragment reaches its declaration')
      assert(await page.locator('.api-qualified-name').textContent().then((text) => text.includes(qualifiedName)),
        `${qualifiedName}: complete source name remains in accessible HTML`)
      if (!qualifiedName.endsWith('.sessions')) {
        const declaration = page.locator(`dt[data-symbol-id="${legacyId}"]`)
        assert.equal(await declaration.locator(':scope > .section-anchor-alias').getAttribute('id'), `${legacyId}.declaration`)
        for (const width of [1440, 390]) {
          await page.setViewportSize({ width, height: 900 })
          const signature = declaration.locator('.gp-sphinx-api-signature:visible')
          assert.equal((await signature.locator(':scope > .sig-prename, :scope > .sig-name').allTextContents()).join(''), qualifiedName,
            `${width}px ${qualifiedName}: visible declaration uses its source-qualified name`)
        }
      }
    }
    await page.goto(`${base}/java/mcp/reference/io-github-libtmux-mcp-main-main/`)
    const productDeclaration = page.locator('dt[data-symbol-id="io.github.libtmux.mcp.Main.Main"]')
    assert.equal(await productDeclaration.getAttribute('id'), 'io.github.libtmux.mcp.Main.Main')
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 900 })
      const signature = productDeclaration.locator('.gp-sphinx-api-signature:visible')
      assert.equal((await signature.locator(':scope > .sig-prename, :scope > .sig-name').allTextContents()).join(''), 'io.github.libtmux.mcp.Main',
        `${width}px Java product declaration uses its source-qualified name`)
    }
    const manifest = await page.request.get(`${base}/docs.json`).then((response) => response.json())
    const javaReference = manifest.pages.find((entry) => new URL(entry.url).pathname.endsWith('/java/reference/'))
    assert.equal(javaReference.title, 'API reference')
    assert.deepEqual(javaReference.symbols.find((entry) => entry.id === 'io.github.libtmux.Server.Server'), {
      id: 'io.github.libtmux.Server.Server', name: 'Server', kind: 'class',
      url: 'https://libtmux.org/java/reference/io-github-libtmux-server-server/',
      qualifiedName: 'io.github.libtmux.Server', namespace: 'io.github.libtmux',
    }, 'Java manifest records source identity alongside its stable declaration URL')
    await page.goto(`${base}/kotlin/reference/io-github-libtmux-kotlin-server/`)
    // The equivalent is a row of the In other ports table: the target's source name in code, led by its decorative kind badge.
    const javaEquivalent = page.locator('section:has(> #api-other-ports) .api-eq-table .api-elsewhere-value a[href$="/java/reference/io-github-libtmux-server-server/"]')
    const assertJavaEquivalent = async () => {
      assert.equal(await javaEquivalent.count(), 1, 'The In other ports table links the Java equivalent')
      assert.equal(await javaEquivalent.locator(':scope > code').count(), 1, 'The Java equivalent names its target in code')
      assert.equal(await javaEquivalent.locator(':scope > code').textContent(), 'io.github.libtmux.Server',
        'Equivalent Java API labels use the target source identity while retaining its stable URL')
      assert.equal(await javaEquivalent.locator(':scope > .api-badge--kind-class[aria-hidden="true"]').count(), 1,
        'The Java equivalent keeps its decorative kind badge')
      assert.equal(await javaEquivalent.locator(':scope > .api-badge--kind-class[aria-hidden="true"]').textContent(), 'C',
        'The decorative kind badge remains separate from the exact source name')
    }
    await assertJavaEquivalent()
    // The control: the same assertions fail once the badge or the code is gone.
    await javaEquivalent.locator(':scope > .api-badge--kind-class').evaluate((badge) => badge.remove())
    await assert.rejects(assertJavaEquivalent(), /keeps its decorative kind badge/)
    await javaEquivalent.locator(':scope > code').evaluate((code) => code.replaceWith(document.createElement('span')))
    await assert.rejects(assertJavaEquivalent(), /names its target in code/)
    console.log('Java names: source package and exact qualified names render without changing declaration anchors')
  } finally {
    await page.close()
  }
}

try {
  // Compile the initial pages during setup; navigation assertions measure
  // the running app. The outer loop still budgets this initial compilation.
  const firstPage = homeLauncherOnly || homeControlsOnly || playerRailOnly ? '/'
    : sidebarDemoOnly ? '/demo/sidebar/'
    : guideRedirectOnly ? '/ruby/guides/overview/'
    : keywordHelpOnly ? '/kotlin/reference/io-github-libtmux-kotlin-withserver/'
    : apiStickyOnly || permalinkRevealOnly ? '/swift/reference/server/'
    : badgeCentringOnly ? '/py/guides/attaching-to-tmux/'
    : folderTabOnly ? '/go/reference/tmux-pane-capture/'
    : referencePreviewsOnly ? '/cxx/reference/libtmux-server-panes/'
    : productNoticeOnly ? '/ocaml/workspace/'
    : documentationNavigationOnly || headerMenuSectionsOnly || statusBadgesOnly ? '/py/' : apiSignaturesOnly ? '/api-signature-probe/'
    : apiNavigationOnly ? '/lua/reference/libtmux-server/'
    : typeParametersOnly ? '/ts/reference/selection-selection-where/' : '/tmux/concepts/server-session-window-pane/'
  const fullRun = ![homeLauncherOnly, homeControlsOnly, keywordHelpOnly, apiSignaturesOnly, referenceLayoutOnly, globalHeaderOnly, headerMenuSectionsOnly, statusBadgesOnly, productNoticeOnly, badgeCentringOnly, folderTabOnly, playerRailOnly, referencePreviewsOnly,
    referencePreferencesOnly, documentationNavigationOnly, guideRedirectOnly, sidebarDemoOnly, apiNavigationOnly, apiAnchorsOnly, typeParametersOnly, permalinkRevealOnly, requiredAppearanceOnly].some(Boolean)
  const selectedTaskNames = new Set(shardSpec
    ? CHECK_SHARD_NAMES.filter((_, idx) => idx % shardSpec.total === shardSpec.index - 1)
    : CHECK_SHARD_NAMES)
  const setupPages = sampleOnly ? [firstPage, '/demo/widgets/pickers/', ...TMUX_KEY_PAGES]
    : [firstPage, ...(fullRun && selectedTaskNames.has('quick-and-misc') ? TMUX_KEY_PAGES : [])]
  const ready = Promise.all(setupPages.map(async (path) => {
    const response = await fetch(`${base}${path}`)
    assert(response.ok, `Browser setup: HTTP ${response.status} at ${path}`)
    await response.text()
  }))
  const engine = process.env.LIBTMUX_DOCS_BROWSER ?? 'chromium'
  const driver = { chromium, firefox, webkit }[engine]
  if (!driver) throw new Error(`Unknown browser: ${engine}`)
  browser = await driver.launch(engine === 'chromium' ? { channel: process.env.LIBTMUX_DOCS_BROWSER_CHANNEL } : {})
  await ready
  if (sampleOnly) {
    await retryReload(() => checkDevSample(browser, base))
    await checkWebAnalytics(browser, base)
    await checkWebAnalyticsTransitions(browser, base)
  } else if (tmuxKeysOnly) {
    await retryReload(() => checkTmuxKeys(browser, base))
  } else if (homeLauncherOnly) {
    await checkHomeLauncher(browser, base)
  } else if (homeControlsOnly) {
    await checkHomeTaskReset(browser, base)
    await checkColorScheme(browser, base)
    await checkLanguageIconScheme(browser, base)
    await checkHomeExampleOptions(browser, base)
    // Engines differ in which scheme an image's own rules follow and in how they paint forced
    // colors, so this mode reads the mark in each engine; CI installs only Chromium.
    for (const other of [chromium, firefox, webkit].filter((candidate) => candidate !== driver)) {
      const extra = await other.launch(other === chromium ? { channel: process.env.LIBTMUX_DOCS_BROWSER_CHANNEL } : {})
      try {
        await checkLanguageIconScheme(extra, base)
      } finally {
        await extra.close()
      }
    }
  } else if (keywordHelpOnly) {
    await retryReload(() => checkKeywordHelp(browser, base))
  } else if (apiSignaturesOnly) {
    await checkSignatureLayouts(browser, base)
    await retryReload(() => checkKeywordHelp(browser, base))
  } else if (memberBodiesOnly) {
    await retryReload(() => checkMemberBodies(browser, base))
  } else if (referenceLayoutOnly) {
    await retryReload(() => checkReferenceAndHeroes(browser, base))
    await retryReload(() => checkMemberBodies(browser, base))
    await checkSignatureLayouts(browser, base)
    await retryReload(() => checkKeywordHelp(browser, base))
  } else if (globalHeaderOnly) {
    await retryReload(() => checkGlobalHeader(browser, base))
    await checkHeaderLinksFail(browser, base)
    await checkHeaderLinksRender(browser, base)
    await checkHeaderLinksRenderFail(browser, base)
  } else if (headerMenuSectionsOnly) {
    await retryReload(() => checkHeaderMenuSections(browser, base))
    await checkHeaderMenuSectionsFail(browser, base)
  } else if (statusBadgesOnly) {
    await retryReload(() => checkStatusBadges(browser, base))
    await checkStatusBadgesFail(browser, base)
  } else if (productNoticeOnly) {
    await retryReload(() => checkProductNotice(browser, base))
    await checkProductNoticeFail(browser, base)
  } else if (badgeCentringOnly) {
    await retryReload(() => checkBadgeCentring(browser, base))
    await checkMentionDensity(browser, base)
    await checkUsageChips(browser, base)
  } else if (folderTabOnly) {
    await retryReload(() => checkFolderTabPages(browser, base))
  } else if (playerRailOnly) {
    await retryReload(() => checkPlayerRail(browser, base))
  } else if (referencePreviewsOnly) {
    await retryReload(() => checkTmuxReferencePreviews(browser, base))
    await checkTmuxReferencePreviewsFail(browser, base)
  } else if (referencePreferencesOnly) {
    await retryReload(() => checkReferencePreferences(browser, base))
    await retryReload(() => checkGlobalHeader(browser, base))
  } else if (guideRedirectOnly) {
    await checkGuideRedirect(browser, base)
  } else if (sidebarDemoOnly) {
    await checkSidebarDemo(browser, `${base}/demo/sidebar/`)
  } else if (documentationNavigationOnly) {
    await retryReload(() => checkDocumentationNavigation(browser, base, true))
  } else if (apiNavigationOnly) {
    const page = await newCheckPage(browser, base, { reducedMotion: 'reduce' })
    page.setDefaultTimeout(process.env.CI ? 20000 : 10000)
    await retryReload(() => checkApiNavigation(page, base))
    await checkApiNavigationFail(browser, base)
  } else if (apiAnchorsOnly) {
    await retryReload(() => checkApiAnchorArrival(browser, base))
  } else if (permalinkRevealOnly) {
    await retryReload(() => checkPermalinkReveal(browser, base))
    await checkPermalinkRevealFail(browser, base)
  } else if (apiStickyOnly) {
    await checkReferenceSidebarBounds(browser, base)
    await checkReferenceSidebarBoundsFail(browser, base)
    await checkSidebarScrollbars(browser, base)
    await checkSidebarScrollbarsFail(browser, base)
    // Each engine aligns a sticky heading differently, so this mode runs all three.
    const sticky = (engineBrowser) => retryReload(() => checkApiStickyHeadings(engineBrowser, base))
      .then(() => checkApiStickyHeadingsFail(engineBrowser, base))
    await sticky(browser)
    for (const other of [chromium, firefox, webkit].filter((candidate) => candidate !== driver)) {
      const extra = await other.launch(other === chromium ? { channel: process.env.LIBTMUX_DOCS_BROWSER_CHANNEL } : {})
      try {
        await sticky(extra)
      } finally {
        await extra.close()
      }
    }
  } else if (typeParametersOnly) {
    await retryReload(() => checkTypeParameters(browser, base))
  } else if (requiredAppearanceOnly) {
    await retryReload(() => checkRequiredAppearance(browser, base))
    await retryReload(() => checkExternalLinkFirstPaint(browser, base))
  } else {
    // Timed page loads share Vite's compiler. Run checks sequentially within each shard.
    const shardTasks = {
      'quick-and-misc': async () => {
        await retryReload(() => checkRequiredAppearance(browser, base))
        await retryReload(() => checkExternalLinkFirstPaint(browser, base))
        await retryReload(() => checkTmuxKeys(browser, base))
        await checkWebAnalytics(browser, base)
        await checkWebAnalyticsTransitions(browser, base)
        await retryReload(() => checkRowPermalinks(browser, base))
        await checkCompleteApiExamples(browser, base)
        const clipboardPage = await newCheckPage(browser, base)
        clipboardPage.setDefaultTimeout(process.env.CI ? 20000 : 10000)
        try {
          await checkClipboard(clipboardPage, base)
        } finally {
          await clipboardPage.close()
        }
        await checkHomeLauncher(browser, base)
      },
      'header-menu-sections': () => checkHeaderMenuSections(browser, base)
        .then(() => checkHeaderMenuSectionsFail(browser, base)),
      'global-header': () => checkGlobalHeader(browser, base).then(() => checkHeaderLinksFail(browser, base))
        .then(() => checkHeaderLinksRender(browser, base)).then(() => checkHeaderLinksRenderFail(browser, base)),
      'kind-badges': () => retryReload(() => checkKindBadgeLinks(browser, base))
        .then(() => checkKindBadgeLinksFail(browser, base)),
      'product-notice': () => retryReload(() => checkProductNotice(browser, base))
        .then(() => checkProductNoticeFail(browser, base)),
      'reference-suite': () => checkReferenceAndHeroes(browser, base)
        .then(() => retryReload(() => checkMemberBodies(browser, base)))
        .then(() => checkSignatureLayouts(browser, base))
        .then(() => retryReload(() => checkKeywordHelp(browser, base))),
      'navigation-suite': async () => {
        const navigationPage = await newCheckPage(browser, base, { reducedMotion: 'reduce' })
        navigationPage.setDefaultTimeout(process.env.CI ? 20000 : 10000)
        try {
          await retryReload(() => checkNavigation(navigationPage, base))
        } finally {
          await navigationPage.close()
        }
        await retryReload(() => checkMcpInstallRevisit(browser, base))
        await retryReload(() => checkDocumentationNavigation(browser, base))
      },
      'main-walk': async () => {
        const page = await newCheckPage(browser, base, { reducedMotion: 'reduce' })
        page.setDefaultTimeout(process.env.CI ? 20000 : 10000)
        try {
          const manifest = await page.request.get(`${base}/page-links.json`)
          assert(manifest.ok(), `Native navigation manifest: HTTP ${manifest.status()}`)
          assert.equal((await manifest.json()).schema, 1)
          const paths = ['tmux/concepts/server-session-window-pane', 'tmux/examples/attach-and-send-keys', 'mcp/tools', 'ts/workspace/reference/builder-applyworkspace',
            'ts/workspace/internals/guides', 'py/workspace/guides',
            'ts/mcp/tools', 'csharp/mcp/tools/capture_pane']
          for (const path of paths) await retryReload(async () => {
            await page.setViewportSize({ width: 1440, height: 1000 })
            const response = await page.goto(`${base}/${path}/`, { waitUntil: 'load' })
            assert(response?.ok(), `${path}: HTTP ${response?.status()}`)
            await page.evaluate(() => document.fonts.ready)
            assert.equal(await page.locator('header nav[aria-label="Documentation destinations"]').count(), 0)
            const switcher = page.locator('[data-page-port-switcher]')
            const portLinks = switcher.locator('a[data-port]')
            const hasSwitcher = path !== 'mcp/tools'
            // Dependency optimization can replace the loaded document during startup.
            if (hasSwitcher) await switcher.waitFor({ state: 'visible' })
            assert.equal(await switcher.count(), hasSwitcher ? 1 : 0, `${path}: one page language switcher when available`)
            const isReference = path.includes('/reference/')
            if (hasSwitcher) {
              assert.equal(await page.locator('[data-page-toolbar] nav[aria-label="Breadcrumb"]').count(), 1, `${path}: breadcrumbs above the heading`)
              const geometry = await page.evaluate(() => {
                const toolbar = document.querySelector('[data-page-toolbar]').getBoundingClientRect()
                const breadcrumb = document.querySelector('[data-page-toolbar] nav').getBoundingClientRect()
                const picker = document.querySelector('[data-page-port-switcher]').getBoundingClientRect()
                const title = document.querySelector('h1').getBoundingClientRect()
                const context = document.querySelector('[data-documentation-context]')?.getBoundingClientRect()
                return { above: toolbar.bottom <= title.top, contextAbove: context ? context.bottom <= breadcrumb.top : picker.top < breadcrumb.bottom && breadcrumb.top < picker.bottom }
              })
              assert(geometry.above && geometry.contextAbove, `${path}: context controls precede the breadcrumb and heading`)
            }
            const expected = isReference ? '/py/workspace/reference/tmuxp-workspace-builder-classicworkspacebuilder-build/' : path.includes('workspace/') ? `/${path}/`
              : path === 'csharp/mcp/tools/capture_pane' ? '/py/mcp/tools/capture_pane/' : `/py/${path.replace(/^(?:ts\/|tmux\/)/, '')}/`
            if (hasSwitcher) {
              assert.equal(await portLinks.first().getAttribute('href'), expected)
              assert.equal(await switcher.locator('.tmux-area a').getAttribute('href'), '/tmux/')
            }
            if (path === 'py/workspace/guides') {
              // Native PowerShell and Julia articles live at workspace/source-guide,
              // not this guide index; product availability alone is not a counterpart.
              const guidePorts = ['py', 'ruby', 'ts', 'rs', 'go', 'java', 'csharp', 'cxx', 'swift']
              assert.deepEqual((await portLinks.evaluateAll((links) => links.map((link) => link.dataset.port))).sort(),
                [...guidePorts].sort())
              assert.equal(await portLinks.count(), guidePorts.length)
              const unmatched = switcher.locator('.doc-picker-option--unmatched')
              const unavailablePorts = PORTS.filter((port) => !guidePorts.includes(port.slug))
              assert.deepEqual((await unmatched.evaluateAll((rows) => rows.map((row) => row.dataset.port))).sort(),
                unavailablePorts.map((port) => port.slug).sort())
              assert.equal(await unmatched.count(), PORTS.length - guidePorts.length)
              for (const port of unavailablePorts) {
                const row = switcher.locator(`.doc-picker-option--unmatched[data-port="${port.slug}"]`)
                assert.equal(await row.locator('a[data-port]').count(), 0, `${port.name}: no guide-index equivalent`)
                assert.equal(await row.getAttribute('aria-disabled'), null, `${port.name}: home exit remains available`)
                const workspace = productAvailable(port, 'workspace')
                assert.equal(await row.locator('[data-picker-home]').getAttribute('href'),
                  `/${port.slug}/${workspace ? 'workspace/' : ''}`)
                assert.equal(await row.locator('[data-picker-home]').getAttribute('aria-label'),
                  `Go to ${port.name}${workspace ? ' Workspace Manager' : ''} home`)
              }
            }
            if (path === 'ts/workspace/internals/guides') {
              const python = switcher.locator('.doc-picker-option--unmatched[data-port="py"]')
              assert.equal(await python.count(), 1, 'Python internals guide stays unmatched')
              assert.match(await python.textContent(), /No matching page/)
              assert.equal(await python.locator('a[data-port]').count(), 0)
              assert.equal(await python.getAttribute('aria-disabled'), null)
              assert.equal(await python.locator('[data-picker-home]').getAttribute('href'), '/py/workspace/')
              assert.equal(await python.locator('[data-picker-home]').getAttribute('aria-label'), 'Go to Python Workspace Manager home')
            }
            if (path === 'csharp/mcp/tools/capture_pane') {
              const capturePorts = ['py', 'julia', 'ts', 'rs', 'go', 'java', 'csharp', 'cxx', 'swift']
              assert.deepEqual((await portLinks.evaluateAll((links) => links.map((link) => ({
                port: link.dataset.port, href: link.getAttribute('href'),
              })))).sort((a, b) => a.port.localeCompare(b.port)),
              capturePorts.map((port) => ({
                port, href: `/${port}/mcp/tools/capture_pane/`,
              })).sort((a, b) => a.port.localeCompare(b.port)))
              assert.equal(await switcher.locator('a[aria-current="page"]').getAttribute('href'), `/${path}/`)
            }
            if (isReference) {
              assert.equal(
                await portLinks.count(),
                workspacePortCount,
                'Workspace construction has an equivalent in every published workspace product',
              )
              const target = await page.request.get(base + expected)
              assert(target.ok(), `Equivalent target: HTTP ${target.status()}`)
            }
            for (const width of [1600, 1440, 1280, 1024, 832, 768, 390]) {
              await page.setViewportSize({ width, height: 1000 })

              const result = await page.evaluate(() => {
                const badge = [...document.querySelectorAll('.prerelease-notice__badge')].find((node) => node.checkVisibility())
                let badgeContrast = null
                if (badge) {
                  const ctx = document.createElement('canvas').getContext('2d')
                  const parseRgba = (color) => {
                    ctx.clearRect(0, 0, 1, 1)
                    ctx.fillStyle = color
                    ctx.fillRect(0, 0, 1, 1)
                    const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data
                    return [r, g, b, a / 255]
                  }
                  const lum = ([r, g, b]) => {
                    const ch = [r, g, b].map((v) => {
                      const s = v / 255
                      return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
                    })
                    return ch[0] * 0.2126 + ch[1] * 0.7152 + ch[2] * 0.0722
                  }
                  const layers = []
                  for (let el = badge; el; el = el.parentElement) layers.unshift(parseRgba(getComputedStyle(el).backgroundColor))
                  let bg = [255, 255, 255]
                  for (const [r, g, b, a] of layers) bg = [r * a + bg[0] * (1 - a), g * a + bg[1] * (1 - a), b * a + bg[2] * (1 - a)]
                  const fg = parseRgba(getComputedStyle(badge).color)
                  const fgRgb = [fg[0] * fg[3] + bg[0] * (1 - fg[3]), fg[1] * fg[3] + bg[1] * (1 - fg[3]), fg[2] * fg[3] + bg[2] * (1 - fg[3])]
                  const pair = [lum(fgRgb), lum(bg)].sort((a, b) => b - a)
                  badgeContrast = (pair[0] + 0.05) / (pair[1] + 0.05)
                }
                const schemeSwitch = document.querySelector('[data-scheme-switch]')
                const schemeLabels = [...document.querySelectorAll('.scheme-switch__label')].map((el) => el.textContent.trim())
                const schemeOptionsVisible = schemeSwitch?.checkVisibility()
                  ? [...schemeSwitch.querySelectorAll('.scheme-switch__option')].filter((el) => el.checkVisibility()).length
                  : 0
                const surfaceSummary = document.querySelector('[data-surface-picker] > summary')
                const surfaceTruncated = surfaceSummary?.checkVisibility()
                  ? [...surfaceSummary.querySelectorAll('.surface-label, small')].some((el) => el.scrollWidth > el.clientWidth + 1)
                  : false
                return {
                  overflow: document.documentElement.scrollWidth - innerWidth,
                  headerHeight: document.querySelector('.site-header__bar').getBoundingClientRect().height,
                  headerPicker: Boolean(document.querySelector('.site-header-language [data-page-port-switcher]')),
                  badgePresent: Boolean(badge),
                  badgeContrast,
                  schemeLabelWidth: document.querySelector('.scheme-switch__label').getBoundingClientRect().width,
                  schemeLabels,
                  schemeOptionsVisible,
                  surfaceSummaryWidth: surfaceSummary?.checkVisibility() ? surfaceSummary.getBoundingClientRect().width : null,
                  surfaceTruncated,
                  headerControls: ['.site-header__search', '.scheme-switch, .scheme-cycle', '.site-header__menu-button'].map((selector) => {
                    const control = [...document.querySelectorAll(selector)].find((node) => node.checkVisibility())
                    if (!control) return undefined
                    const { top, height } = control.getBoundingClientRect()
                    return { top, height }
                  }).filter(Boolean),
                  redundantHeaderLinks: document.querySelectorAll('.site-header__wide-link').length,
                  columns: [...document.querySelectorAll('table')].flatMap((table) => {
                    const head = [...(table.tHead?.rows[0]?.cells ?? [])]
                    const body = [...(table.tBodies[0]?.rows[0]?.cells ?? [])]
                    return head.length === body.length && [...head, ...body].every((cell) => cell.colSpan === 1)
                      ? head.map((cell, i) => Math.abs(cell.getBoundingClientRect().x - body[i].getBoundingClientRect().x)) : []
                  }),
                }
              })
              assert(result.headerHeight <= (result.headerPicker && width <= 560 ? 97 : 53), `${path} at ${width}px: responsive header fits`)
              assert.equal(result.redundantHeaderLinks, 0, 'Surface destinations are absent from the header bar')
              assert(result.headerControls.every((control) => Math.abs(control.height - result.headerControls[0].height) < 0.1
                && Math.abs(control.top - result.headerControls[0].top) < 0.1), `${path} at ${width}px: header controls align at equal heights`)
              // tmux pages document tmux itself, so the libtmux release notice is absent there.
              if (path.startsWith('tmux/')) assert.equal(result.badgePresent, false, `${path}: no libtmux release notice`)
              else if (result.badgePresent) assert(result.badgeContrast >= 4.5, `${path} at ${width}px: notice badge contrast ${result.badgeContrast?.toFixed(2)}:1 >= 4.5:1`)
              // Color-scheme switcher stays icon-only across desktop widths with accessible labels preserved.
              assert(result.schemeLabelWidth <= 1, `${path} at ${width}px: color-scheme labels remain visually hidden`)
              assert.deepEqual(result.schemeLabels, ['Auto', 'Light', 'Dark'], `${path} at ${width}px: color-scheme accessible names preserved`)
              if (width >= 768) assert.equal(result.schemeOptionsVisible, 3, `${path} at ${width}px: all three scheme icons are visible`)
              if (width >= 1280 && result.surfaceSummaryWidth !== null) {
                assert(result.surfaceSummaryWidth >= 100 && !result.surfaceTruncated, `${path} at ${width}px: surface picker stays untruncated (${result.surfaceSummaryWidth}px)`)
              }
              assert(result.overflow <= 1, `${path} at ${width}px: page overflow ${result.overflow}px`)
              assert(result.columns.every((delta) => delta <= 1), `${path} at ${width}px: table columns misaligned`)
              if (hasSwitcher) {
                const selector = await switcher.locator('summary').boundingBox()
                const action = await page.locator('[data-page-actions] > summary').boundingBox()
                const icon = await page.locator('[data-page-actions] > summary > svg').boundingBox()
                if (await page.locator('[data-documentation-context]').count() === 0) {
                  assert(Math.abs(action.height - selector.height) < 0.1, `${path}: page controls have equal height at ${width}px`)
                  assert(Math.abs(action.y - selector.y) < 0.1, `${path}: page controls align at ${width}px`)
                }
                assert(Math.abs(icon.x + icon.width / 2 - action.x - action.width / 2) < 0.1, `${path}: action icon centered horizontally`)
                assert(Math.abs(icon.y + icon.height / 2 - action.y - action.height / 2) < 0.1, `${path}: action icon centered vertically`)
              }
            }

            if (hasSwitcher) {
              assert.equal(await switcher.count(), 1, `${path}: one page port switcher`)
              await switcher.locator('summary').click()
              await switcher.locator('[data-picker-panel]').waitFor({ state: 'visible' })
              const menu = await switcher.locator('[data-picker-panel]').boundingBox()
              assert(menu && menu.x >= 0 && menu.x + menu.width <= 390, `${path}: dropdown leaves phone viewport`)
            }
          }, page)
          for (const path of [
            'py/reference/libtmux-server',
            'py/workspace/reference/tmuxp-workspace-freezer-freeze',
            'java/workspace/reference/io-github-libtmux-workspace-workspacebuilder-workspacebuilder-build',
          ]) await retryReload(async () => {
            const response = await page.goto(`${base}/${path}/`, { waitUntil: 'load' })
            assert(response?.ok(), `${path}: HTTP ${response?.status()}`)
            await page.evaluate(() => document.fonts.ready)
            // A product page's own equivalents are a table that is always open; its members are linked rows with none.
            assert(await page.locator('section:has(> #api-other-ports) .api-eq-table').count() > 0, `${path}: no equivalents were open to measure`)
            for (const width of [1440, 768, 390]) {
              await page.setViewportSize({ width, height: 1000 })
              const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
              assert(overflow <= 1, `${path} at ${width}px: declaration page overflow ${overflow}px`)
            }
          })
          for (const width of [1440, 1920]) {
            await page.setViewportSize({ width, height: 1000 })
            await page.goto(`${base}/sidebar-free-layout/`, { waitUntil: 'load' })
            const reading = await page.evaluate(() => {
              const main = document.querySelector('main')
              const article = main.querySelector('article')
              return {
                unused: main.getBoundingClientRect().width - article.getBoundingClientRect().width,
                rightSidebar: main.nextElementSibling?.tagName === 'ASIDE',
                toc: document.querySelector('starlight-toc') !== null,
              }
            })
            assert(reading.unused < 1 && !reading.rightSidebar && !reading.toc,
              `Empty table of contents at ${width}px must leave no unused article column: ${JSON.stringify(reading)}`)
            await page.goto(`${base}/reference/`, { waitUntil: 'load' })
            const reference = await page.evaluate(() => {
              const main = document.querySelector('main')
              return { children: main.children.length,
                unused: main.getBoundingClientRect().width - main.lastElementChild.getBoundingClientRect().width }
            })
            assert(reference.children === 1 && reference.unused < 1,
              `Reference index at ${width}px must not reserve an empty navigation column: ${JSON.stringify(reference)}`)
          }
          console.log('Empty sidebars: article and reference index use their available width')
          await page.goto(`${base}/`, { waitUntil: 'load' })
          await page.locator('.scheme-switch input[value="dark"]').check({ force: true })
          const chipPixel = await page.evaluate(() => {
            const canvas = document.createElement('canvas')
            const context = canvas.getContext('2d')
            context.fillStyle = getComputedStyle(document.querySelector('.topnav-chip')).backgroundColor
            context.fillRect(0, 0, 1, 1)
            return [...context.getImageData(0, 0, 1, 1).data]
          })
          assert(chipPixel[2] > chipPixel[1] && chipPixel[1] > chipPixel[0],
            `Python dark chip must retain its blue-gray hue: ${chipPixel}`)
          const darkSurface = () => page.evaluate(() => ({
            background: getComputedStyle(document.body).backgroundColor,
            foreground: getComputedStyle(document.body).color,
            navigation: getComputedStyle(document.querySelector('.topnav-chip:not([aria-current])')).color,
            notice: getComputedStyle(document.querySelector('.prerelease-notice')).backgroundColor,
          }))
          const pythonSurface = await darkSurface()
          await page.goto(`${base}/cxx/mcp/`, { waitUntil: 'load' })
          assert.deepEqual(await darkSurface(), pythonSurface, 'C++ keeps the shared neutral dark surfaces')
          for (const mode of ['light', 'dark']) {
            await page.locator(`.scheme-switch input[value="${mode}"]`).check({ force: true })
            let reference
            for (const port of ['py', 'swift', 'go', 'cxx']) {
              await page.goto(`${base}/${port}/workspace/`, { waitUntil: 'load' })
              const reading = await page.evaluate(() => {
                const tokens = getComputedStyle(document.documentElement)
                const style = (selector) => getComputedStyle(document.querySelector(selector))
                return {
                  text: style('.prose > p').color, heading: style('.prose h1').color,
                  muted: tokens.getPropertyValue('--color-foreground-muted').trim(),
                  background: style('body').backgroundColor,
                  surface: tokens.getPropertyValue('--color-background-secondary').trim(),
                  border: tokens.getPropertyValue('--color-background-border').trim(),
                  nativeText: tokens.getPropertyValue('--lt-color-fg').trim(),
                  nativeSurface: tokens.getPropertyValue('--lt-color-bg-secondary').trim(),
                }
              })
              reference ??= reading
              assert.deepEqual(reading, reference, `${port}: neutral ${mode} reading colors`)
            }
          }
          console.log('Reading colors: Python, Swift, Go and C++ share neutral light/dark text and surfaces')
          for (const colorScheme of ['light', 'dark']) {
            await page.setViewportSize({ width: 390, height: 844 })
            await page.emulateMedia({ colorScheme })
            await page.goto(`${base}/sidebar-free-layout/`, { waitUntil: 'load' })
            const toolbar = await page.evaluate(() => {
              delete document.documentElement.dataset.themeMode
              const style = (selector) => getComputedStyle(document.querySelector(selector))
              const probe = document.createElement('span')
              probe.style.color = 'var(--text-secondary)'
              document.body.append(probe)
              const secondary = getComputedStyle(probe).color
              probe.remove()
              return { background: style('.mobile-toolbar').backgroundColor, page: style('body').backgroundColor,
                icon: style('.toolbar-button').color, secondary }
            })
            assert.equal(toolbar.background, toolbar.page, `${colorScheme}: toolbar uses the page surface before theme initialization`)
            assert.equal(toolbar.icon, toolbar.secondary, `${colorScheme}: toolbar icons use the secondary text token before theme initialization`)
            const context = await newCheckContext(browser, base, { javaScriptEnabled: false, colorScheme, viewport: { width: 390, height: 844 } })
            const noScript = await context.newPage()
            await noScript.goto(`${base}/tmux/concepts/server-session-window-pane/`, { waitUntil: 'load' })
            const checkContrast = async (scheme, selectors = ['h1', '.prose h2', '.prose p']) => {
              const samples = await noScript.evaluate((selectors) => {
                const context = document.createElement('canvas').getContext('2d')
                const luminance = () => {
                  const channels = [...context.getImageData(0, 0, 1, 1).data].slice(0, 3)
                    .map((v) => v / 255).map((v) => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4)
                  return channels[0] * .2126 + channels[1] * .7152 + channels[2] * .0722
                }
                return selectors.map((selector) => {
                  const element = document.querySelector(selector)
                  const backgrounds = []
                  for (let parent = element; parent; parent = parent.parentElement) {
                    backgrounds.unshift(getComputedStyle(parent).backgroundColor)
                  }
                  // Translucent anchor highlights composite over the page surface.
                  context.fillStyle = '#fff'
                  context.fillRect(0, 0, 1, 1)
                  for (const color of backgrounds) {
                    context.fillStyle = color
                    context.fillRect(0, 0, 1, 1)
                  }
                  const background = luminance()
                  context.fillStyle = getComputedStyle(element).color
                  context.fillRect(0, 0, 1, 1)
                  const values = [luminance(), background].sort((a, b) => b - a)
                  return { selector, contrast: (values[0] + .05) / (values[1] + .05), opacity: getComputedStyle(element).opacity }
                })
              }, selectors)
              for (const sample of samples) {
                assert(sample.contrast >= 4.5, `No-JS ${scheme} ${sample.selector} contrast: ${sample.contrast}`)
                assert.equal(sample.opacity, '1', `${scheme} ${sample.selector} remains fully legible`)
              }
            }
            await checkContrast(colorScheme)
            assert.equal(await noScript.locator('.documentation-context-navigation').isVisible(), false, 'No-JS hides inactive context drawer buttons')
            assert.equal(await noScript.locator('.mobile-fallback').isVisible(), true, 'No-JS has usable mobile navigation')
            await checkContrast(colorScheme, ['.mobile-fallback summary', '.documentation-context .surface-current strong', '.site-header-language [data-page-port-switcher] > summary'])
            const browse = noScript.locator('.mobile-fallback > details').first()
            await browse.locator('summary').first().focus()
            await noScript.keyboard.press('Enter')
            assert.equal(await browse.getAttribute('open'), '', 'Keyboard opens the native navigation disclosure')
            assert.equal(await browse.locator('a:visible').count() > 0, true, 'The navigation disclosure exposes links')
            await browse.locator('summary').first().click()
            const contents = noScript.locator('.mobile-fallback > details').nth(1)
            await contents.locator('summary').click()
            const destination = await contents.locator('a').first().getAttribute('href')
            await contents.locator('a').first().click()
            assert.equal(new URL(noScript.url()).hash, destination, 'No-JS contents reaches its section')
            const override = colorScheme === 'dark' ? 'light' : 'dark'
            await noScript.evaluate((mode) => { document.documentElement.dataset.themeMode = mode }, override)
            await checkContrast(`${colorScheme} with ${override} override`)
            await noScript.goto(`${base}/scala/reference/io-github-libtmux-scaladsl-server-windows/`)
            await checkContrast(colorScheme, ['.api-native-signature .api-type-label', '.api-native-signature .api-punct'])
            await context.close()
          }
          console.log('Fresh Astro + browser: prose, workspace, MCP tools, API equivalents, 390–1600px header and dark hue PASS')
        } finally {
          await page.close()
        }
        await checkSidebarDemo(browser, `${base}/demo/sidebar/`)
      },
      'api-sticky-and-types': () => retryReload(() => checkApiStickyHeadings(browser, base))
        .then(() => checkApiStickyHeadingsFail(browser, base))
        .then(() => checkReferenceSidebarBounds(browser, base))
        .then(() => checkReferenceSidebarBoundsFail(browser, base))
        .then(() => checkSidebarScrollbars(browser, base))
        .then(() => checkSidebarScrollbarsFail(browser, base))
        .then(() => retryReload(() => checkTypeParameters(browser, base))),
      'badges-and-layout': () => retryReload(() => checkBadgeCentring(browser, base, { sample: sampleOnly }))
        .then(() => checkMentionDensity(browser, base))
        .then(() => checkUsageChips(browser, base))
        .then(() => retryReload(() => checkFolderTabPages(browser, base)))
        .then(() => retryReload(() => checkPlayerRail(browser, base)))
        .then(() => retryReload(() => checkBlockLinksUndecorated(browser, base))),
      'previews-and-status': () => retryReload(() => checkTmuxReferencePreviews(browser, base))
        .then(() => checkTmuxReferencePreviewsFail(browser, base))
        .then(() => checkStatusBadges(browser, base))
        .then(() => checkStatusBadgesFail(browser, base))
        .then(() => checkReferencePreferences(browser, base)),
      'api-navigation-and-anchors': async () => {
        const apiNavigationPage = await newCheckPage(browser, base, { reducedMotion: 'reduce' })
        apiNavigationPage.setDefaultTimeout(process.env.CI ? 20000 : 10000)
        try {
          await retryReload(() => checkApiNavigation(apiNavigationPage, base))
          await checkApiNavigationFail(browser, base)
        } finally {
          await apiNavigationPage.close()
        }
        await retryReload(() => checkApiAnchorArrival(browser, base))
        await retryReload(() => checkPermalinkReveal(browser, base))
        await checkPermalinkRevealFail(browser, base)
      },
    }
    const taskNames = CHECK_SHARD_NAMES.filter((name) => selectedTaskNames.has(name))
    if (shardSpec) console.log(`Browser matrix shard ${shardSpec.index}/${shardSpec.total}: ${taskNames.join(', ')}`)
    const failures = []
    for (const name of taskNames) {
      try {
        await shardTasks[name]()
      } catch (error) {
        failures.push(error)
      }
    }
    if (failures.length) throw new AggregateError(failures, 'Browser checks failed')
  }
} finally {
  await browser?.close()
  await server.stop()
}
