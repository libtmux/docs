import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { readInventory, targetEntries, targetKey } from '@libtmux/api-model/reference'
import { apiInventoryIdentity, installFragmentAlias, mergeTargets, renderedTargets, type InventoryPage } from '../src/lib/inventory-targets'
import type { ApiSymbol } from '@libtmux/api-model'
import { collectInventoryTargets, publishAssembledInventories } from '../src/lib/inventory-publisher'
import { parse, type DefaultTreeAdapterTypes } from 'parse5'
import { inventory } from '../src/integrations/inventory'
import { withRoot } from '../src/lib/site-root'
import { inventoryLinks, tmuxInventoryVersion } from '../src/lib/inventory-links'

const page: InventoryPage = { scope: 'rs', product: 'mcp', identity: 'tool:inspect', title: 'Inspect', version: 'pr-12' }
const html = (page: InventoryPage, content: string) => `<html><head><meta name="libtmux-inventory" content='${JSON.stringify(page)}'></head><body><nav id="chrome">Navigation</nav><main>${content}</main></body></html>`
const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
  vi.unstubAllEnvs()
})

describe('rendered inventory targets', () => {
  it('retains catalog keys when versioned tmux pages leave the shared site scope', () => {
    const previous = { ...page, scope: 'site', product: 'core', identity: 'tmux/latest/catalog/options/status' }
    const content = '<h2 id="source">Source</h2>'
    const old = renderedTargets(html(previous, content), '/tmux/latest/catalog/options/status/')
    const current = renderedTargets(html({ ...previous, scope: 'tmux@latest', version: 'latest', previousScopes: ['site'] }, content), old[0].href)
    expect(current.map((target) => target.aliases)).toEqual(old.map((target) => [targetKey(target)]))
    expect(current.every((target) => target.scope === 'tmux@latest')).toBe(true)
    const entries = targetEntries(current, '/tmux/latest/', true)
    expect(entries.filter((entry) => entry.name === targetKey(old[0])).map((entry) => entry.type)).toEqual(['std:label', 'std:doc'])
  })
  it('owns API sections independently of route slugs and excludes generated control IDs', () => {
    const content = '<dl data-inventory-owner="Stable.API" data-inventory-anchor="old-id"><dt id="old-id" data-inventory-category="api" data-inventory-id="Stable.API">API</dt><dd><section id="old-id.examples">Example</section><span role="dialog" id="generated-1"><span id="generated-1-title">Help</span></span></dd></dl>'
    const original = renderedTargets(html(page, content), '/old/')
    const moved = renderedTargets(html({ ...page, identity: 'moved-page' }, content), '/new/')
    expect(original.filter((target) => target.category === 'section').map(targetKey)).toEqual(moved.filter((target) => target.category === 'section').map(targetKey))
    expect(original.find((target) => target.category === 'section')?.identity).toBe('Stable.API.examples')
    expect(original.some((target) => target.href.includes('generated-1'))).toBe(false)
  })
  it('keeps named C enumerators independent of anonymous Doxygen enum IDs', () => {
    const symbol = { id: 'c:enum:tmux.h:@first::KEYC_ESCAPE', publicId: 'c:enum:tmux.h:@first::KEYC_ESCAPE', kind: 'constant', name: 'KEYC_ESCAPE', source: { file: 'tmux.h' } } as ApiSymbol
    const updated = { ...symbol, id: symbol.id.replace('@first', '@changed'), publicId: symbol.publicId!.replace('@first', '@changed') }
    expect(apiInventoryIdentity(symbol, 'c', 'enum')).toBe('c:enumerator:tmux.h:KEYC_ESCAPE')
    expect(apiInventoryIdentity(updated, 'c', 'enum')).toBe(apiInventoryIdentity(symbol, 'c', 'enum'))
  })
  it('uses actual fragments, including nested pointers, and ignores repeated member presentations', () => {
    const result = renderedTargets(html(page, '<h2 id="arguments">Arguments</h2><li id="inspect.input/$defs/A~1B" data-inventory-category="schema" data-inventory-id="inspect.input/$defs/A~1B">A</li><dl data-inventory-ignore><dt id="other">Other member</dt></dl>'), '/pr-42/pr-rs-12/mcp/tools/inspect/')
    expect(result.map((target) => target.category)).toEqual(['doc', 'heading', 'schema'])
    expect(result[2].href).toBe('/pr-42/pr-rs-12/mcp/tools/inspect/#inspect.input%2F%24defs%2FA~1B')
    expect(result[2].identity).toBe('inspect.input/$defs/A~1B')
    expect(result.some((target) => target.href.endsWith('#chrome'))).toBe(false)
  })
  it('fails when a targeted fragment occurs more than once in the HTML', () => {
    expect(() => renderedTargets(html(page, '<h2 id="same">A</h2><h2 id="same">B</h2>'), '/guide/')).toThrow('duplicate HTML IDs')
  })
  it('exports native headings and citations without their colliding navigation aliases', () => {
    const content = html(page, '<section id="panes"><span id="id1"></span><h1>Panes</h1></section><p><a id="id1" class="reference internal" href="#pane-manual">[pane_manual]</a></p><div id="pane-manual" role="doc-biblioentry">Pane manual</div>').replace('<html>', '<html data-native-shell>')
    const targets = renderedTargets(content, '/pr-py-12/api/api/libtmux.pane/')
    expect(targets.map((target) => target.href)).toEqual(['/pr-py-12/api/api/libtmux.pane/', '/pr-py-12/api/api/libtmux.pane/#panes', '/pr-py-12/api/api/libtmux.pane/#pane-manual'])
  })
  it('keeps unique native aliases and rejects duplicate content IDs beside citation links', () => {
    const native = (content: string) => html(page, content).replace('<html>', '<html data-native-shell>')
    const citation = '<a id="cite" href="#manual">[manual]</a><div id="manual" role="doc-biblioentry">Manual</div>'
    const targets = renderedTargets(native(`<section id="panes"><span id="id1"></span><h1>Panes</h1></section>${citation}`), '/guide/')
    expect(targets.some((target) => target.href.endsWith('#id1'))).toBe(true)
    expect(targets.some((target) => target.href.endsWith('#cite'))).toBe(false)
    expect(() => renderedTargets(native(`<h2 id="id1">Authored heading</h2>${citation.replace('id="cite"', 'id="id1"')}`), '/guide/')).toThrow('duplicate HTML IDs')
  })
  it('uses the document target instead of a repeated imported page-top anchor', () => {
    const targets = renderedTargets(html(page, '<h1 id="_top">Manual</h1><div id="_top"></div><h2 id="commands">Commands</h2>'), '/manual/')
    expect(targets.map((target) => target.category)).toEqual(['doc', 'heading'])
    expect(targets.some((target) => target.href.endsWith('#_top'))).toBe(false)
  })
  it('uses a fragment name when its heading has no display text', () => {
    const targets = renderedTargets(html(page, '<h2 id="empty"><a class="headerlink" href="#empty">#</a></h2>'), '/manual/')
    expect(targets[1].display).toBe('empty')
  })
  it('retains historical keys while moving a page and changing its title', () => {
    const original = renderedTargets(html(page, '<h2 id="arguments">Arguments</h2>'), '/old/')[0]
    const moved = { ...original, href: '/moved/', display: 'New title', identity: 'renamed' }
    const result = mergeTargets([moved], [{ scope: 'rs', from: targetKey(original), to: targetKey(moved) }])
    expect(result[0].aliases).toEqual([targetKey(original)])
    expect(() => mergeTargets([original, { ...original, href: '/conflict/' }])).toThrow('two destinations')
    expect(() => mergeTargets([moved], [{ scope: 'rs', from: 'missing', to: 'missing' }])).toThrow('no destination')
  })
  it('excludes pages that opt out and pages without content ownership', () => {
    expect(renderedTargets(html({ ...page, exclude: true }, '<h2 id="x">X</h2>'), '/guide/')).toEqual([])
    expect(renderedTargets('<main id="unowned">An upstream redirect</main>', '/old/')).toEqual([])
  })
  it('exports an owned document without a main element and preserves a retired fragment', () => {
    const content = html(page, '<h1 id="title">Status</h1>').replace('<main>', '<div>').replace('</main>', '</div>')
    const targets = renderedTargets(content, '/status/')
    expect(targets.map((target) => target.category)).toEqual(['doc'])
    const updated = installFragmentAlias(content, targets[0], { scope: 'rs', from: 'old-document', to: targetKey(targets[0]), fragment: 'retired' })
    expect(updated).toContain('<body><span id="retired"')
  })
  it('does not export native chrome helpers as documents', () => {
    const content = html(page, '').replace('<html>', '<html data-native-shell-export>')
    expect(renderedTargets(content, '/api/chrome/')).toEqual([])
  })
  it('keeps an old declaration in archived snapshots while aliasing its renamed latest identity', () => {
    const old = renderedTargets(html(page, ''), '/pr-rs-12/old/')[0]
    const current = { ...old, identity: 'renamed', href: '/rs/new/', version: 'latest' }
    const archivedNew = { ...current, href: '/pr-rs-12/new/', version: 'pr-12' }
    const targets = mergeTargets([old, current, archivedNew], [{ scope: 'rs', from: targetKey(old), to: targetKey(current) }])
    expect(targets.find((target) => target.href === old.href)?.aliases).toBeUndefined()
    expect(targets.find((target) => target.href === archivedNew.href)?.aliases).toBeUndefined()
    expect(targets.find((target) => target.href === current.href)?.aliases).toEqual([targetKey(old)])
  })
  it('preserves a retired fragment and refuses to capture another existing fragment', () => {
    const content = html(page, '<h2 title="A > B" id="current">Arguments</h2><h2 id="occupied">Other</h2>')
    const target = renderedTargets(content, '/guide/')[1]
    const alias = { scope: 'rs', from: 'old-key', to: targetKey(target), fragment: 'old-fragment' }
    const updated = installFragmentAlias(content, target, alias)
    expect(updated).toContain('id="old-fragment"')
    expect(installFragmentAlias(updated, target, alias)).toBe(updated)
    expect(renderedTargets(updated, '/guide/')).toEqual(renderedTargets(content, '/guide/'))
    expect(() => installFragmentAlias(content, target, { ...alias, fragment: 'occupied' })).toThrow('conflicts')
  })
  it('places a retired row fragment inside its cell instead of outside the table', () => {
    const content = html(page, '<table><tbody><tr><td>Earlier</td></tr><tr id="current"><td>Configuration</td></tr></tbody></table>')
    const target = renderedTargets(content, '/config/').find((target) => target.href.endsWith('#current'))!
    const updated = installFragmentAlias(content, target, { scope: 'rs', from: 'old-key', to: targetKey(target), fragment: 'old-row' })
    const nodes = (node: DefaultTreeAdapterTypes.Node): DefaultTreeAdapterTypes.Node[] => [node, ...('childNodes' in node ? node.childNodes.flatMap(nodes) : [])]
    const alias = nodes(parse(updated)).find((node): node is DefaultTreeAdapterTypes.Element => 'attrs' in node && node.attrs.some((attr) => attr.name === 'id' && attr.value === 'old-row'))!
    const cell = alias.parentNode as DefaultTreeAdapterTypes.Element
    expect(cell.tagName).toBe('td')
    expect((cell.parentNode as DefaultTreeAdapterTypes.Element).attrs).toContainEqual({ name: 'id', value: 'current' })
  })
})

describe('inventory footer links', () => {
  it('selects tmux inventories for prose, manuals, catalogs and C source pages', () => {
    for (const path of ['tmux', 'tmux/guides/capturing-output']) {
      expect(inventoryLinks(undefined, 'latest', path).scoped).toBe(withRoot('/tmux/objects.inv'))
    }
    for (const version of ['latest', '3.2a', '3.7c']) for (const section of ['manual', 'catalog', 'reference']) {
      const path = `tmux/${version}/${section}/entry`
      expect(tmuxInventoryVersion(path)).toBe(version)
      expect(inventoryLinks(undefined, 'latest', path).scoped).toBe(withRoot(`/tmux/${version}/objects.inv`))
    }
    expect(tmuxInventoryVersion('tmux/guides/reference')).toBeUndefined()
    expect(tmuxInventoryVersion('tmux/latest/manual-other')).toBeUndefined()
    expect(inventoryLinks(undefined, 'latest', 'guides/capturing-output').scoped).toBeUndefined()
    expect(inventoryLinks('py', 'pr-12', 'tmux/latest/manual').scoped).toBe(withRoot('/pr-py-12/objects.inv'))
  })
})

describe('assembled inventories', () => {
  it('publishes discoverable tmux inventories from the ordinary root build hook', () => {
    const out = mkdtempSync(join(tmpdir(), 'libtmux-tmux-hook-')); dirs.push(out)
    vi.stubEnv('LIBTMUX_DOCS_PORT', '')
    const directory = join(out, 'tmux/latest/reference/cmd')
    mkdirSync(directory, { recursive: true })
    writeFileSync(join(directory, 'index.html'), html({ ...page, scope: 'tmux@latest', product: 'core', version: 'latest' }, '<h2 id="source">Source</h2>'))
    const hooks = inventory().hooks!
    const configure = hooks['astro:config:done'] as (value: unknown) => void
    const finish = hooks['astro:build:done'] as (value: unknown) => void
    configure({ config: { base: '/pr-42/' } })
    finish({ dir: new URL(`file://${out}/`), logger: { info() {} } })
    expect(existsSync(join(out, 'tmux/objects.inv'))).toBe(true)
    expect(existsSync(join(out, 'tmux/latest/objects.inv'))).toBe(true)
    expect(existsSync(join(out, 'tmux/latest/reference/objects.inv'))).toBe(true)
    expect(existsSync(join(out, 'objects-full.inv'))).toBe(false)
  })
  it('runs the port export hook only at its mount and still rejects missing declarations there', () => {
    const out = mkdtempSync(join(tmpdir(), 'libtmux-inventory-mount-')); dirs.push(out)
    vi.stubEnv('LIBTMUX_DOCS_PORT', 'py')
    vi.stubEnv('LIBTMUX_DOCS_VERSION', 'latest')
    const hooks = inventory().hooks!
    const configure = hooks['astro:config:done'] as (value: unknown) => void
    const finish = hooks['astro:build:done'] as (value: unknown) => void
    const payload = { dir: new URL(`file://${out}/`), logger: { info() {} } }
    configure({ config: { base: '/' } })
    expect(() => finish(payload)).toThrow('py was built at /')
    expect(existsSync(join(out, 'objects.inv'))).toBe(false)
    configure({ config: { base: withRoot('/py/') } })
    expect(() => finish(payload)).toThrow('Inventory missed')
    expect(existsSync(join(out, 'objects.inv'))).toBe(false)
  })
  it('preserves ordinary HTML filenames such as Sphinx genindex.html', () => {
    const out = mkdtempSync(join(tmpdir(), 'libtmux-inventory-html-')); dirs.push(out)
    mkdirSync(join(out, 'api'))
    writeFileSync(join(out, 'api/genindex.html'), html(page, '<h1 id="index">Index</h1>'))
    expect(collectInventoryTargets(out, '/pr-rs-12/')[0].href).toBe('/pr-rs-12/api/genindex.html')
  })
  it('keeps tmux versions distinct, and makes each port discoverable', () => {
    const out = mkdtempSync(join(tmpdir(), 'libtmux-inventories-')); dirs.push(out)
    const writePage = (path: string, metadata: InventoryPage, body = '<h2 id="details">Details</h2>') => {
      const file = join(out, path, 'index.html'); mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, html(metadata, body))
    }
    writePage('', { ...page, scope: 'site', product: 'core', version: undefined, identity: 'index' })
    writePage('rs/', { ...page, version: 'latest' }, '<dt id="Pane" data-inventory-category="api" data-inventory-id="Pane" data-inventory-legacy-type="std:label" data-inventory-legacy-name="Pane">Pane</dt>')
    writePage('tmux/', { ...page, scope: 'site', product: 'core', version: undefined, identity: 'tmux' })
    for (const version of ['latest', '3.6', '3.7']) {
      const context = { ...page, scope: `tmux@${version}`, product: 'core', version }
      writePage(`tmux/${version}/reference/cmd/`, { ...context, identity: `tmux/${version}/reference/cmd` }, '<dt id="cmd" data-inventory-id="cmd" data-inventory-category="api" data-inventory-native=\'[{"type":"c:struct","name":"cmd"}]\' data-inventory-legacy-type="c:struct" data-inventory-legacy-name="cmd">cmd</dt>')
      for (const section of ['manual', 'catalog']) writePage(`tmux/${version}/${section}/`, { ...context, identity: `tmux/${version}/${section}` })
    }
    const result = publishAssembledInventories(out, '/pr-42/')
    expect(result.excluded).toContain('py')
    expect(result.excluded).not.toContain('rs')
    const entries = readInventory(readFileSync(join(out, 'objects-full.inv'))).entries
    expect(entries.some((entry) => entry.uri.startsWith('rs/'))).toBe(true)
    expect(entries.filter((entry) => entry.type === 'c:struct').map((entry) => entry.name)).toContain('tmux@3.7:cmd')
    for (const version of ['latest', '3.6', '3.7']) {
      const scoped = readInventory(readFileSync(join(out, `tmux/${version}/objects.inv`))).entries
      expect(scoped.find((entry) => entry.type === 'c:struct' && entry.name === 'cmd')?.uri).toBe('reference/cmd/#cmd')
      expect(scoped.some((entry) => entry.uri.startsWith('manual/'))).toBe(true)
      expect(scoped.some((entry) => entry.uri.startsWith('catalog/'))).toBe(true)
      expect(scoped.every((entry) => !entry.uri.startsWith('/') && !entry.uri.includes('../'))).toBe(true)
      expect(readInventory(readFileSync(join(out, `tmux/${version}/reference/objects.inv`))).entries.find((entry) => entry.type === 'c:struct' && entry.name === 'cmd')?.uri).toBe('cmd/#cmd')
    }
    const tmux = readInventory(readFileSync(join(out, 'tmux/objects.inv'))).entries
    expect(tmux.find((entry) => entry.type === 'c:struct' && entry.name === 'cmd')?.uri).toBe('latest/reference/cmd/#cmd')
    expect(tmux.some((entry) => entry.uri === '')).toBe(true)
    expect(tmux.every((entry) => !/^(?:3\.6|3\.7)\//.test(entry.uri))).toBe(true)
    const tmuxCatalog = JSON.parse(readFileSync(join(out, 'tmux/latest/targets.json'), 'utf8'))
    expect(tmuxCatalog.scope).toBe('tmux@latest')
    expect(tmuxCatalog.targets.every((target: { scope: string }) => target.scope === 'tmux@latest')).toBe(true)
    const port = readInventory(readFileSync(join(out, 'rs/objects.inv'))).entries
    expect(port.every((entry) => !entry.uri.startsWith('/') && !entry.uri.includes('latest/'))).toBe(true)
    const compatibility = readInventory(readFileSync(join(out, 'reference/rs/objects.inv'))).entries
    expect(compatibility.map(({ name, uri }) => ({ name, uri }))).toEqual([{ name: 'Pane', uri: '../../rs/#Pane' }])
  })
  it('reuses targets.partial.json and port targets.json with native api/ HTML to match full HTML scans byte-for-byte', () => {
    const outScan = mkdtempSync(join(tmpdir(), 'libtmux-inventories-scan-')); dirs.push(outScan)
    const outFast = mkdtempSync(join(tmpdir(), 'libtmux-inventories-fast-')); dirs.push(outFast)
    for (const dir of [outScan, outFast]) {
      const writePage = (path: string, metadata: InventoryPage, body = '<h2 id="details">Details</h2>') => {
        const file = join(dir, path, 'index.html'); mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, html(metadata, body))
      }
      writePage('', { ...page, scope: 'site', product: 'core', version: undefined, identity: 'index' })
      writePage('rs/', { ...page, version: 'latest' }, '<dt id="Pane" data-inventory-category="api" data-inventory-id="Pane" data-inventory-legacy-type="std:label" data-inventory-legacy-name="Pane">Pane</dt>')
      writePage('rs/api/native/', { ...page, version: 'latest', identity: 'rs/api/native' }, '<h2 id="sec">Native section</h2>')
    }
    // Precompute targets.partial.json and rs/targets.json in outFast without native api/ inside targets.json.
    const rootTargets = collectInventoryTargets(outFast, '/').filter((t) => t.scope !== 'rs' && !t.href.includes('/api/'))
    writeFileSync(join(outFast, 'targets.partial.json'), `${JSON.stringify({ schema: 1, base: '/', targets: rootTargets })}\n`)
    const portTargets = collectInventoryTargets(join(outFast, 'rs'), '/rs/').filter((t) => !t.href.includes('/api/'))
    writeFileSync(join(outFast, 'rs/targets.json'), `${JSON.stringify({
      schema: 1, base: '/rs/', scope: 'rs', version: 'latest',
      targets: portTargets.map((t) => ({ key: targetKey(t), ...t })),
    })}\n`)
    // Delete non-api HTML in outFast to prove publishAssembledInventories reads precomputed JSONs instead of HTML.
    rmSync(join(outFast, 'index.html'))
    rmSync(join(outFast, 'rs/index.html'))
    publishAssembledInventories(outScan, '/')
    publishAssembledInventories(outFast, '/')
    for (const artifact of ['targets.json', 'objects.inv', 'objects-full.inv', 'reference/rs/objects.inv', 'rs/targets.json', 'rs/objects.inv']) {
      expect(readFileSync(join(outFast, artifact))).toEqual(readFileSync(join(outScan, artifact)))
    }
  })
})
