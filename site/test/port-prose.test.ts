import { createMarkdownProcessor, parseFrontmatter } from '@astrojs/markdown-remark'
import { existsSync, globSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { resolvePortBody, resolvePortContent } from '../src/lib/workspace-shared-slots'
import { remarkPortCode, resolvePortCode } from '../src/plugins/remark-port-code.mjs'
import { rehypeSiteRoot } from '../src/plugins/rehype-site-root.mjs'
import { rehypeApiLinks } from '../src/plugins/rehype-api-links'
import { proseMentions } from '@libtmux/api-model/reference'
import { proseHref } from '../src/lib/docs-paths'
import { docsEntriesAvailable, docsEntryAvailable } from '../src/lib/page-port-links'
import { PORT_BY_SLUG } from '../src/lib/ports'
import { linkProseMarkdown } from '../src/lib/prose-markdown'
import { tmuxManual, tmuxManualEntities } from '../src/lib/tmux-manual-data'
import { fromMarkdown } from 'mdast-util-from-markdown'
import { visit } from 'unist-util-visit'

const languageNames: Record<string, string[]> = {
  py: ['Python'], ts: ['TypeScript'], go: ['Go'], rs: ['Rust'], java: ['Java'],
  csharp: ['.NET', 'C#'], cxx: ['C++'], swift: ['Swift'],
}
const contentRoot = fileURLToPath(new URL('../src/content/', import.meta.url))

function articleFor(page: string, port?: string) {
  const sources = [page, ...(port ? [`ports/${port}/${page}`] : [])]
    .filter((id) => existsSync(`${contentRoot}docs/${id}.md`))
    .map((id) => {
      const { content: body, frontmatter: data } = parseFrontmatter(
        readFileSync(`${contentRoot}docs/${id}.md`, 'utf8'), { frontmatter: 'remove' },
      )
      return { id: id.replace(/\/index$/, ''), body, data }
    })
  const selected = docsEntriesAvailable(sources, port)
  expect(selected, `${port || 'tmux'}:${page}`).toHaveLength(1)
  return selected[0]
}

afterEach(() => vi.unstubAllEnvs())

const source = `Common tmux behavior.

<!-- port:root -->
## Choose a language
<!-- /port -->

<!-- port:go -->
<!-- port:root -->
### Go
<!-- /port -->
Use a Go context and check the returned error.

\`\`\`go
pane.SendKeys(ctx, request)
\`\`\`
<!-- /port -->

<!-- port:py -->
### Python cleanup
Use the Python context manager.

\`\`\`python
pane.send_keys("hello")
\`\`\`
<!-- /port -->

## Completion
Sending input does not wait for the program to finish.
`

describe('port prose ownership', () => {
  it('retains root comparisons and selects complete port prose', () => {
    const go = resolvePortBody(source, 'go')
    expect(go).toContain('Use a Go context')
    expect(go).toContain('## Completion')
    expect(go).not.toMatch(/Python|send_keys|Choose a language|### Go|<!--/)
    const root = resolvePortBody(source, undefined)
    expect(root).toContain('### Go')
    expect(root).toContain('### Python cleanup')
    expect(root).not.toContain('<!--')
  })

  it('retains explicit ownership for root API links and guide backlinks', async () => {
    vi.stubEnv('LIBTMUX_DOCS_PORT', '')
    const body = '## Calls\n\n<!-- port:go -->Use `Session.Panes`.\n<!-- /port -->\n<!-- port:py -->Use `Session.panes`.\n<!-- /port -->'
    const renderer = await createMarkdownProcessor({ remarkPlugins: [remarkPortCode], rehypePlugins: [rehypeApiLinks], syntaxHighlight: false })
    const rendered = await renderer.render(body)
    expect(rendered.code).toContain('href="/go/latest/reference/tmux-session-panes/"')
    expect(rendered.code).toContain('href="/py/latest/reference/libtmux-session-panes/"')
    const selected = resolvePortContent(body)
    expect(proseMentions(selected.body, {}, selected.portAt).map(({ port, text }) => ({ port, text }))).toEqual([
      { port: 'go', text: 'Session.Panes' },
      { port: 'py', text: 'Session.panes' },
    ])
  })

  it('recognizes every supported library without widening workspace ownership', () => {
    for (const port of ['ruby', 'lua', 'kotlin', 'scala', 'fsharp']) {
      expect(resolvePortBody(`<!-- port:${port} -->native<!-- /port -->`, port)).toBe('native')
    }
  })

  it('treats scope markers inside Markdown demonstrations as literal content', () => {
    const example = '````markdown\n<!-- port:invalid -->\n```go\nexample\n```\n````\n'
    expect(resolvePortBody(example, 'go')).toBe(example)
  })

  it('selects setup commands inside shared console fences', () => {
    const body = '```console\n<!-- port:go -->$ go test ./...\n<!-- /port --><!-- port:ts -->$ bun test\n<!-- /port -->```'
    expect(resolvePortBody(body, 'go')).toBe('```console\n$ go test ./...\n```')
  })

  it('keeps conditional rows in one Markdown table', async () => {
    const body = '| Port | Call |\n| --- | --- |\n<!-- port:go -->\n| Go | SendKeys |\n<!-- /port -->\n<!-- port:py -->\n| Python | send_keys |\n<!-- /port -->'
    vi.stubEnv('LIBTMUX_DOCS_PORT', 'go')
    const renderer = await createMarkdownProcessor({ remarkPlugins: [remarkPortCode], syntaxHighlight: false })
    const rendered = await renderer.render(body)
    expect(rendered.code.match(/<table>/g)).toHaveLength(1)
    expect(rendered.code).toContain('<td>SendKeys</td>')
    expect(rendered.code).not.toContain('Python')
  })

  it.each(['py', 'ts', 'go', 'java', 'csharp', 'cxx', 'swift'])(
    'renders transport choices as complete prose for %s in HTML and Markdown', async (port) => {
      const { body: content, data } = articleFor('concepts/transports', port)
      expect(data.port).toBe(port)
      vi.stubEnv('LIBTMUX_DOCS_PORT', port)
      const renderer = await createMarkdownProcessor({ remarkPlugins: [remarkPortCode], syntaxHighlight: false })
      const html = (await renderer.render(content, { frontmatter: data })).code
      expect(html).not.toContain('<table>')
      expect(html).toContain('<p>Choose based on whether you need command results')
      expect(resolvePortCode(content, port, data.port)).toContain('\n\nChoose based on')
    },
  )

  it('renders native transport commands and protocol boundaries in HTML and Markdown', async () => {
    const { body: content, data } = articleFor('concepts/transports')
    expect(data.supportedPorts).toEqual([])
    vi.stubEnv('LIBTMUX_DOCS_PORT', '')
    const renderer = await createMarkdownProcessor({ remarkPlugins: [remarkPortCode], syntaxHighlight: false })
    const html = (await renderer.render(content, { frontmatter: data })).code
    const markdown = resolvePortCode(content)
    expect(html.match(/<table>/g)).toHaveLength(1)
    expect(html).toContain('language-sh')
    expect(markdown).toContain('tmux -S "$socket" -C attach-session')
    for (const marker of ['%begin', '%end', '%error', '%window-add', '%output']) {
      expect(html).toContain(marker)
      expect(markdown).toContain(marker)
    }
    for (const command of ['new-session', 'attach-session', 'detach-client', 'list-clients']) {
      const href = `/tmux/latest/manual/${command}/`
      expect(html).toContain(`href="${href}"`)
      expect(markdown).toContain(href)
    }
    for (const output of [html, markdown]) {
      expect(output).not.toMatch(/Server\.Chain|ControlClient|EnterControlModeAsync|libtmux\._internal|language-python/)
    }
  })

  it.each(['guides', 'concepts', 'topics', 'examples'])('keeps the native %s overview about tmux commands', (section) => {
    const { body, data } = articleFor(`${section}/index`)
    expect(data.supportedPorts).toEqual([])
    expect(body).toContain('tmux')
    expect(body).toMatch(/\]\(\/tmux\/latest\/manual\//)
    expect(body).not.toMatch(/API reference|doctest|QueryList|libtmux::|using LibTmux/)
    for (const port of Object.keys(languageNames)) {
      expect(articleFor(`${section}/index`, port).data.port).toBe(port)
    }
  })

  it.each(globSync(`${contentRoot}docs/{guides,concepts,topics,examples}/*.md`))(
    'keeps native prose and manual destinations in %s', (path) => {
      const { content, frontmatter } = parseFrontmatter(readFileSync(path, 'utf8'))
      expect(frontmatter.supportedPorts, path).toEqual([])
      const body = resolvePortCode(content)
      const languages: string[] = []
      visit(fromMarkdown(body), 'code', (node) => { languages.push(node.lang ?? '') })
      expect(languages.every((language) => ['sh', 'bash', 'console', 'text', 'tmux'].includes(language)), path).toBe(true)
      expect(body, path).not.toMatch(/QueryList|server\.sessions|FilterExpr|CreateWindowAsync/)
      vi.stubEnv('LIBTMUX_DOCS_PORT', '')
      const markdown = linkProseMarkdown(body)
      expect(markdown, path).not.toMatch(/\]\(\/(?:py|ts|rs|go|java|csharp|cxx|swift)\/[^/]+\/(?:api|reference)\//)
      const links = [...markdown.matchAll(/\]\((\/tmux\/[^/]+\/manual\/[^\s)]*)\)/g)]
      expect(links.length, path).toBeGreaterThan(0)
      for (const [, href] of links) {
        const target = new URL(href, 'https://libtmux.org')
        const [, version, command] = /^\/tmux\/([^/]+)\/manual\/(.*?)\/?$/.exec(target.pathname)!
        const manual = tmuxManual(version)
        if (command === 'full') {
          const anchors = [...manual.sections.map((section) => section.id), ...tmuxManualEntities(version).map((entity) => entity.anchor)]
          if (target.hash) expect(anchors, href).toContain(target.hash.slice(1))
        } else if (command) {
          expect(manual.commands.map((entry) => entry.name), href).toContain(command)
        }
      }
    },
  )

  it('rejects misspelled, empty and unmatched ownership markers', () => {
    for (const body of ['<!-- port:golang -->bad<!-- /port -->', '<!-- port: -->bad<!-- /port -->', '<!-- port:go -->bad']) {
      expect(() => resolvePortBody(body, 'go')).toThrow()
    }
  })

  it('resolves every shared workspace source without leaving ownership directives', () => {
    for (const path of globSync(`${contentRoot}_workspace-shared/**/*.md`)) {
      for (const port of Object.keys(languageNames)) {
        expect(resolvePortBody(readFileSync(path, 'utf8'), port), `${port}: ${path}`).not.toMatch(/<!--\s*\/?port/)
      }
    }
  })

  it.each(['ts', 'rs', 'go', 'java', 'csharp', 'cxx', 'swift'])('keeps native workspace commands on %s pages', (port) => {
    for (const name of ['index', 'convert', 'edit', 'freeze', 'ls', 'debug-info', 'search', 'load', 'import', 'import-teamocil', 'import-tmuxinator', 'completion', 'shell']) {
      const raw = readFileSync(`${contentRoot}_workspace-shared/workspace/cli/${name}.md`, 'utf8')
      const body = resolvePortBody(raw, port)
      expect(body, `${port}:${name}`).toMatch(/\$ (?:EDITOR=vi )?tmux-workspace /)
      expect(body, `${port}:${name}`).not.toMatch(/\$ tmuxp |tmuxp compatibility reference|proposed native|seven native ports/i)
      expect(body, `${port}:${name}`).toContain(`https://github.com/${PORT_BY_SLUG[port]!.repo}/blob/`)
      expect(body, `${port}:${name}`).not.toContain('https://github.com/tmux-python/tmuxp/')
    }
  })

  it.each(['ts', 'rs', 'go', 'java', 'csharp', 'cxx', 'swift'])('keeps every shared workspace guide about %s', (port) => {
    for (const path of globSync(`${contentRoot}_workspace-shared/workspace/**/*.md`)) {
      const body = resolvePortBody(readFileSync(path, 'utf8'), port)
      expect(body, path).not.toMatch(/\$ (?:uv tool install tmuxp|tmuxp )|Python alternative|tmuxp compatibility reference|proposed native|seven native ports|workspace-cli worktree/i)
      const { frontmatter } = parseFrontmatter(body)
      if (/\/(?:guides|examples)\/index\.md$/.test(path) && Array.isArray(frontmatter.cards)) {
        // Browse pages link to complete guides; the guides own the programs
        // and source attribution. Every card must still name a real page.
        expect(body, path).not.toContain('```')
        expect(frontmatter.cards.length, path).toBeGreaterThan(0)
        for (const card of frontmatter.cards) {
          if (card.ports && !card.ports.includes(port)) continue
          expect(card.href, path).toMatch(/^\.\.?\//)
          const target = resolve(dirname(path), card.href)
          const relative = target.slice(`${contentRoot}_workspace-shared/`.length)
          const override = `${contentRoot}docs/ports/${port}/${relative}`
          expect([target, override].some((page) => existsSync(`${page}.md`) || existsSync(`${page}/index.md`)), `${path}: ${card.href}`).toBe(true)
        }
      } else expect(body, path).toContain(`https://github.com/${PORT_BY_SLUG[port]!.repo}/blob/`)
      expect(body, path).not.toContain('https://github.com/tmux-python/tmuxp/')
      const repositories = [...body.matchAll(/https:\/\/github\.com\/libtmux\/libtmux-([a-z]+)\//g)]
      expect(repositories.every((match) => `libtmux/libtmux-${match[1]}` === PORT_BY_SLUG[port]!.repo), path).toBe(true)
    }
  })

  it.each(Object.entries(languageNames))('keeps shared articles specific to %s', (port, ownNames) => {
    const paths = globSync(`${contentRoot}docs/{concepts,guides,topics,examples}/*.md`)
    expect(paths.length).toBeGreaterThan(1)
    for (const path of paths) {
      const { content: source, frontmatter } = parseFrontmatter(readFileSync(path, 'utf8'))
      if (!docsEntryAvailable({ id: path.slice(`${contentRoot}docs/`.length).replace(/\.md$/, ''), data: frontmatter }, port)) continue
      const prose = resolvePortCode(source, port).replace(/^ *```[\s\S]*?^ *```.*$/gm, '')
      const names = [...prose.matchAll(/\b(?:Python|TypeScript|Go|Rust|Java|Swift)\b|\.NET|C\+\+|C#/g)].map((match) => match[0])
      expect(names.filter((name) => !ownNames.includes(name)), path).toEqual([])
    }
  })

  it.each(Object.keys(PORT_BY_SLUG))('does not leave multi-port comparison framing in %s articles', (port) => {
    const paths = [
      ...globSync(`${contentRoot}docs/{concepts,guides,topics,examples}/*.md`),
      ...globSync(`${contentRoot}docs/ports/${port}/**/*.md`),
      ...globSync(`${contentRoot}_workspace-shared/workspace/**/*.md`),
    ]
    for (const path of paths) {
      const { content, frontmatter } = parseFrontmatter(readFileSync(path, 'utf8'))
      if (path.includes('/docs/') && !path.includes(`/ports/${port}/`)
        && !docsEntryAvailable({ id: path.slice(`${contentRoot}docs/`.length).replace(/\.md$/, ''), data: frontmatter }, port)) continue
      const prose = resolvePortCode(content, port, frontmatter.port).replace(/^ *(`{3,}|~{3,})[^\n]*\n[\s\S]*?^ *\1[^\n]*$/gm, '')
      expect(prose, path).not.toMatch(/^\s*\|\s*(?:Port|Language)\s*\|/m)
      expect(prose, path).not.toMatch(/^\s*[-*]\s+\*\*(?:Python|TypeScript|Rust|Go|Java|C#|\.NET|C\+\+|Swift|Ruby|Lua|Kotlin|Scala|F#)\*\*(?::|\s)/m)
    }
  })

  // The topics pages no longer name the current release in their prose;
  // their source links pin the commit the Rust reference describes.
  const repository = 'https://github.com/libtmux/libtmux-rs'
  const { revision: release } = JSON.parse(readFileSync(new URL('../src/data/api/rs.json', import.meta.url), 'utf8')) as { revision: string }
  // Links into the 0.1.2 tree, the 0.2.0 split-crate tree or the moving trunk.
  // A commit prefix also matches the full SHA that continues it.
  const stale = /libtmux-rs\/(?:blob|tree)\/(?:15cfa2b1[0-9a-f]*|c7b3e563[0-9a-f]*|master|main)(?![\w.-])/

  it.each(['0.1.2', 'latest'])('links the released source layout in %s topics', async (version) => {
    vi.stubEnv('LIBTMUX_DOCS_PORT', 'rs')
    vi.stubEnv('LIBTMUX_DOCS_VERSION', version)
    const { body: content, data } = articleFor('topics/architecture', 'rs')
    expect(data.port).toBe('rs')
    const renderer = await createMarkdownProcessor({ remarkPlugins: [remarkPortCode], rehypePlugins: [rehypeApiLinks], syntaxHighlight: false })
    const html = (await renderer.render(content, { frontmatter: data })).code
    // libtmux-core holds the catalogue and decoders both clients share.
    for (const path of ['formats/catalog.rs', 'snapshot.rs', 'options.rs', 'hooks.rs']) {
      expect(html).toContain(`href="${repository}/blob/${release}/crates/libtmux-core/src/${path}"`)
    }
    for (const tree of ['libtmux-core/src', 'libtmux/src', 'libtmux/src/blocking', 'libtmux/src/tokio']) {
      expect(html).toContain(`href="${repository}/tree/${release}/crates/${tree}"`)
    }
    expect(html).toContain(`href="${repository}/blob/${release}/crates/libtmux/docs/migration.md"`)
    expect(html).not.toMatch(stale)
    // The asynchronous handles the excerpts call are the Tokio client's.
    for (const object of ['server', 'session', 'window', 'pane']) {
      expect(html).toContain(`href="/rs/${version}/reference/libtmux-tokio-${object}/"`)
    }
    expect(html).toContain('pane.kill().await?;')
    expect(html).toContain('id="a-generated-data-table-under-a-hand-written-surface"')
    expect(html).not.toContain('<table>')
    expect(html).not.toContain('<strong>Rust</strong>')

    const fields = articleFor('topics/format-tokens', 'rs')
    const tokens = (await renderer.render(fields.body, { frontmatter: fields.data })).code
    expect(tokens).toContain(`href="${repository}/blob/${release}/crates/libtmux-core/src/formats/catalog.rs"`)
    expect(tokens).not.toMatch(stale)
  })

  it.each(['topics/environment', 'topics/socket-and-servers'])('%s imports the released Tokio client and keeps the blocking root out of its excerpts', async (page) => {
    vi.stubEnv('LIBTMUX_DOCS_PORT', 'rs')
    const { body, data } = articleFor(page, 'rs')
    const renderer = await createMarkdownProcessor({ remarkPlugins: [remarkPortCode], rehypePlugins: [rehypeApiLinks], syntaxHighlight: false })
    const html = (await renderer.render(body, { frontmatter: data })).code
    expect(html).toContain(`href="${repository}/blob/${release}/crates/libtmux/Cargo.toml#L60-L62"`)
    expect(html).not.toContain('0.1.2')
    expect(html).toContain('libtmux::tokio')
    expect(html).not.toMatch(stale)
    const excerpts = (html.match(/<pre\b[\s\S]*?<\/pre>/g) ?? []).join('\n')
    expect(excerpts).not.toMatch(/libtmux::(?:Server|Session|Window|Pane)\b/)
    if (page === 'topics/socket-and-servers') {
      const path = html.indexOf('>LIBTMUX_SOCKET_PATH<')
      const name = html.indexOf('>LIBTMUX_SOCKET<')
      const inherited = html.indexOf('>TMUX<')
      expect(path).toBeGreaterThan(-1)
      expect(name).toBeGreaterThan(path)
      expect(inherited).toBeGreaterThan(name)
    }
  })

  it('removes foreign headings and prose before HTML and heading metadata are generated', async () => {
    vi.stubEnv('LIBTMUX_DOCS_PORT', 'go')
    const renderer = await createMarkdownProcessor({ remarkPlugins: [remarkPortCode], syntaxHighlight: false })
    const rendered = await renderer.render(source)
    expect(rendered.code).toContain('Use a Go context')
    expect(rendered.code).not.toMatch(/Python|send_keys|Choose a language|### Go/)
    expect(rendered.metadata.headings.map((heading) => heading.text)).toEqual(['Completion'])
  })

  it('does not read a missing source example that belongs to another port', async () => {
    vi.stubEnv('LIBTMUX_DOCS_PORT', 'go')
    const renderer = await createMarkdownProcessor({ remarkPlugins: [remarkPortCode], syntaxHighlight: false })
    const rendered = await renderer.render('```python file="missing/unselected.py"\n```\n\n```go\nselected()\n```')
    expect(rendered.code).toContain('selected()')
  })

  it('keeps nested fence delimiters intact in Markdown exports', () => {
    const body = '~~~python\nforeign()\n~~~\n\n````markdown\n```python\nliteral()\n```\n````'
    expect(resolvePortCode(body, 'go')).toBe('\n````markdown\n```python\nliteral()\n```\n````')
  })

  it('keeps article links in the selected version in HTML and Markdown', async () => {
    vi.stubEnv('LIBTMUX_DOCS_PORT', 'go')
    vi.stubEnv('LIBTMUX_DOCS_VERSION', 'v0.1')
    vi.stubEnv('LIBTMUX_DOCS_ROOT', '/pr-42/en/')
    const body = '[Task](/guides/sending-keys/)\n\n`[literal](/guides/x/)`\n\n```go\n// [literal](/guides/x/)\n```'
    const renderer = await createMarkdownProcessor({ rehypePlugins: [rehypeSiteRoot], syntaxHighlight: false })
    expect((await renderer.render(body)).code).toContain('href="/pr-42/en/go/v0.1/guides/sending-keys/"')
    const markdown = resolvePortCode(body, 'go', undefined, (href: string) => proseHref(href, '/pr-42/en', 'go', 'v0.1'))
    expect(markdown).toContain('[Task](/pr-42/en/go/v0.1/guides/sending-keys/)')
    expect(markdown).toContain('`[literal](/guides/x/)`')
    expect(markdown).toContain('// [literal](/guides/x/)')
    expect(proseHref('/guides/sending-keys/', '/en')).toBe('/en/tmux/guides/sending-keys/')
    expect(proseHref('/py/latest/', '/en', 'go')).toBe('/en/py/latest/')
  })

  it.each(['pane-interaction', 'options-and-hooks'])('curates the %s article in HTML and machine-readable text', async (name) => {
    const { body, data } = articleFor(`topics/${name}`, 'go')
    expect(data.port).toBe('go')
    vi.stubEnv('LIBTMUX_DOCS_PORT', 'go')
    const renderer = await createMarkdownProcessor({ remarkPlugins: [remarkPortCode], syntaxHighlight: false })
    const rendered = await renderer.render(body, { frontmatter: data })
    const markdown = resolvePortCode(body, 'go', data.port)
    for (const output of [rendered.code, markdown]) {
      expect(output).not.toMatch(/Python|TypeScript|Rust|Java|\.NET|C\+\+|Swift|pane\.send_keys|pane\.show_options/)
      expect(output).toContain('ctx')
    }
    expect(rendered.metadata.headings.map((heading) => heading.text)).not.toContain('Go')
    vi.stubEnv('LIBTMUX_DOCS_PORT', '')
    const rootRenderer = await createMarkdownProcessor({ remarkPlugins: [remarkPortCode], syntaxHighlight: false })
    for (const [port, language] of [['py', 'python'], ['go', 'go']]) {
      const owned = articleFor(`topics/${name}`, port)
      const root = await rootRenderer.render(owned.body, { frontmatter: owned.data })
      expect(root.code).toContain(`language-${language}`)
    }
    const native = articleFor(`topics/${name}`)
    expect(native.data.supportedPorts).toEqual([])
    const root = await rootRenderer.render(native.body, { frontmatter: native.data })
    expect(root.code).toContain('language-sh')
    expect(root.code).not.toMatch(/language-python|language-go|pane\.send_keys|pane\.show_options/)
  })
})
