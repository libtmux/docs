import { execFileSync, spawnSync } from 'node:child_process'
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { stagedRoutesFor } from '../../scripts/stage-port-docs.mjs'
import { PORT_BY_SLUG, PORTS } from '../src/lib/ports.ts'
import { LEAN_REVISION } from '../src/lib/lean-revisions.ts'
import { SOURCE_GUIDE_PORTS } from '../src/lib/port-documentation.ts'

const root = new URL('../../', import.meta.url).pathname
const cachedRevision = 'a'.repeat(40)
const files = ['scripts/stage-port-docs.mjs', 'scripts/lib/badges.mjs', 'scripts/lib/port-checkout.mjs', 'site/src/lib/ports.ts', 'site/src/lib/registered-ports.ts',
  'site/src/lib/lean-revisions.ts', 'scripts/lib/lean-reference.mjs',
  'site/src/lib/site-root.ts', 'site/src/lib/cooldown.ts', 'site/src/lib/port-documentation.ts',
  'site/src/lib/versions.ts', 'site/src/lib/example-excerpt.ts', 'site/src/lib/tools.ts']
const stagedPorts = SOURCE_GUIDE_PORTS

// Each case starts the generator in six new node processes, which a loaded host stretches past the default.
vi.setConfig({ testTimeout: 30_000 })

function fixture(slug: 'ruby' | 'lua' | 'kotlin' | 'ocaml' | 'haskell', run: (fixture: {
  directory: string; checkout: string; revision: string;
  write: (path: string, value: string) => void;
  artifact: (port: string, revision: string, label: string) => string;
  invoke: (...args: string[]) => ReturnType<typeof invokeGenerator>;
}) => void) {
  const directory = mkdtempSync(join(tmpdir(), 'libtmux-staged-publication-'))
  const checkout = join(directory, 'source')
  const write = (path: string, value: string) => { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, value) }
  const artifact = (port: string, revision: string, label: string) => JSON.stringify({
    source: { repository: PORTS.find((entry) => entry.slug === port)!.repo, revision },
    guides: Object.keys(stagedRoutesFor(port)).map((path) => ({ path, content: `# Guide\n\n${label}-${port}\n` })),
  })
  try {
    for (const file of files) {
      mkdirSync(dirname(join(directory, file)), { recursive: true })
      copyFileSync(join(root, file), join(directory, file))
    }
    cpSync(join(root, 'packages/api-model/src'), join(directory, 'packages/api-model/src'), { recursive: true })
    symlinkSync(join(root, 'node_modules'), join(directory, 'node_modules'), 'dir')
    write(join(directory, 'package.json'), '{"type":"module"}')
    for (const port of stagedPorts) {
      // Lean checks every cached guide against the compiler's input hashes
      // and derives the capability tables from declarations. Keep them paired.
      if (port === 'lean') {
        for (const source of ['api', 'port-guides']) {
          const file = `site/src/data/${source}/lean.json`
          write(join(directory, file), readFileSync(join(root, file), 'utf8'))
        }
        continue
      }
      write(join(directory, `site/src/data/port-guides/${port}.json`), artifact(port, cachedRevision, 'cached'))
      write(join(directory, `site/src/data/api/${port}.json`), JSON.stringify({
        revision: cachedRevision, symbols: [],
        ...(port === 'powershell' ? { nativeProvenance: { files: [] } } : {}),
      }))
    }
    let revision = 'b'.repeat(40)
    if (['kotlin', 'ocaml'].includes(slug) || slug === 'haskell') {
      for (const path of Object.keys(stagedRoutesFor(slug))) write(join(checkout, path), `# Guide\n\nfresh-${slug}\n`)
      const git = (...args: string[]) => execFileSync('git', ['-C', checkout, ...args], { encoding: 'utf8', stdio: 'pipe' }).trim()
      git('init', '-q')
      git('add', '.')
      git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'Selected source')
      revision = git('rev-parse', 'HEAD')
      if (slug === 'haskell') write(join(directory, 'site/src/data/api/haskell.json'), JSON.stringify({ revision, symbols: [] }))
    }
    const env = { ...process.env, LIBTMUX_DOCS_PORT: slug, LIBTMUX_DOCS_SOURCE_SHA: revision,
      [`LIBTMUX_DOCS_CHECKOUT_${slug.toUpperCase()}`]: checkout }
    run({ directory, checkout, revision, write, artifact,
      invoke: (...args) => invokeGenerator(directory, env, args) })
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
}

function invokeGenerator(directory: string, env: NodeJS.ProcessEnv, args: string[]) {
  return spawnSync(process.execPath, [join(directory, 'scripts/stage-port-docs.mjs'), ...args],
    { encoding: 'utf8', env, timeout: 10000 })
}

it('leaves the preview mount to Markdown while selecting the parent API version', () => {
  fixture('lua', ({ directory, artifact, write }) => {
    const guides = JSON.parse(artifact('fsharp', cachedRevision, 'cached'))
    guides.guides.find((guide: { path: string }) => guide.path === 'docs/fsharp/supported-query-fields.md').content
      += '\n- Required depth: `Windows`\n'
    write(join(directory, 'site/src/data/port-guides/fsharp.json'), JSON.stringify(guides))
    write(join(directory, 'site/src/data/api/csharp.json'), JSON.stringify({ symbols: [{
      id: 'LibTmux.SnapshotDepth.Windows', parent: 'LibTmux.SnapshotDepth', kind: 'constant',
      product: 'core', slug: 'libtmux-snapshotdepth-windows',
    }] }))
    const run = invokeGenerator(directory, { ...process.env, LIBTMUX_DOCS_ROOT: '/pr-93/',
    }, ['--wrappers'])
    expect(run.status, run.stderr).toBe(0)
    const guide = readFileSync(join(directory,
      'site/src/content/docs/_staged/fsharp/guides/supported-query-fields/index.md'), 'utf8')
    expect(guide).toContain('[`Windows`](/csharp/reference/libtmux-snapshotdepth-windows/)')
    expect(guide).not.toContain('/pr-93/')
  })
})

it("takes the port's own guides from its checkout while the site runs beside it", () => {
  fixture('lua', ({ directory, checkout, write, artifact }) => {
    // The published guides know nothing of one that is new, and the checkout may lack one that is published.
    const published = JSON.parse(artifact('lua', cachedRevision, 'cached'))
    published.guides = published.guides.filter((guide: { path: string }) => guide.path !== 'docs/query.md')
    write(join(directory, 'site/src/data/port-guides/lua.json'), JSON.stringify(published))
    write(join(checkout, 'docs/runtime.md'), '# Runtime\n\nEdited here.\n')
    write(join(checkout, 'docs/query.md'), '# Queries\n\nNew here.\n')
    const run = invokeGenerator(directory, { ...process.env, LIBTMUX_DOCS_PORT: 'lua' }, ['--cached', '--working', checkout])
    expect(run.status, run.stderr).toBe(0)
    const staged = (page: string) => readFileSync(join(directory, 'site/src/content/docs/_staged', page, 'index.md'), 'utf8')
    expect(staged('lua/guides/runtime')).toContain('Edited here.')
    expect(staged(`lua/${stagedRoutesFor('lua')['docs/query.md']!.route}`)).toContain('New here.')
    expect(staged('lua/guides/overview')).toContain('cached-lua')
    expect(staged('ocaml/guides/getting-started')).toContain('cached-ocaml')

    // Lean's compiler records a digest of each guide it was built with, which an edit no longer has.
    write(join(checkout, 'docs/offline.md'), '# Offline\n\nEdited in Lean.\n')
    const lean = invokeGenerator(directory, { ...process.env, LIBTMUX_DOCS_PORT: 'lean' }, ['--cached', '--port', 'lean', '--working', checkout])
    expect(lean.status, lean.stderr).toBe(0)
    expect(staged('lean/guides/offline')).toContain('Edited in Lean.')
  })
})

it('marks native Lua guides whose bytes come from the checkout', () => {
  fixture('lua', ({ directory, checkout, write, artifact }) => {
    // Use this repository's existing object database without creating a commit.
    const git = (...args: string[]) => execFileSync('git', ['--no-optional-locks', '-C', root, ...args], { encoding: 'utf8' })
    const revision = git('rev-parse', 'HEAD').trim()
    const repo = 'libtmux/libtmux-lua'
    const artifactPath = join(checkout, 'docs/_build/api.json')
    const input = JSON.parse(artifact('lua', revision, 'checkout'))
    const readme = input.guides.find((guide: { path: string }) => guide.path === 'README.md')
    readme.content = git('show', `${revision}:README.md`)
    const env = { ...process.env, LIBTMUX_DOCS_PORT: 'lua', LIBTMUX_DOCS_SOURCE_SHA: revision,
      LIBTMUX_DOCS_CHECKOUT_LUA: checkout }
    const stagedSource = (route: string) => {
      const staged = readFileSync(join(directory, 'site/src/content/docs/_staged/lua', route, 'index.md'), 'utf8')
      return JSON.parse(/^source: (.*)$/m.exec(staged)![1]!)
    }
    const stage = () => invokeGenerator(directory, env, ['--port', 'lua'])
    const writeInput = () => { write(artifactPath, JSON.stringify(input)) }
    write(join(checkout, '.git'), `gitdir: ${git('rev-parse', '--absolute-git-dir').trim()}\n`)
    write(join(directory, 'site/src/data/api/lua.json'), JSON.stringify({ revision, symbols: [] }))
    for (const guide of input.guides) write(join(checkout, guide.path), guide.content)
    writeInput()
    const check = (result: ReturnType<typeof stage>) => { expect(result.status, result.stderr).toBe(0) }
    check(stage())
    expect(stagedSource('guides/overview')).toEqual({ repo, path: 'README.md', ref: revision })
    expect(stagedSource('guides/runtime')).toEqual({ repo, path: 'docs/runtime.md', workingCopy: true })
    expect(stagedSource('guides/programs')).toEqual({ repo, path: 'docs/programs.md', workingCopy: true })

    readme.content = '# Guide with local changes\n'
    write(join(checkout, readme.path), readme.content)
    writeInput()
    check(stage())
    expect(stagedSource('guides/overview')).toEqual({ repo, path: 'README.md', workingCopy: true })

    readme.content += '\nStale export\n'
    writeInput()
    const stale = stage()
    expect(stale.status).not.toBe(0)
    expect(stale.stderr).toContain('README.md differs from both')
    expect(stagedSource('guides/overview')).toEqual({ repo, path: 'README.md', workingCopy: true })
  })
})

it.each(['ruby', 'lua', 'kotlin', 'ocaml', 'haskell'] as const)('stages other caches before accepting only the selected %s source', (slug) => {
  fixture(slug, ({ directory, checkout, revision, write, artifact, invoke }) => {
    const staged = join(directory, 'site/src/content/docs/_staged')
    const cache = join(directory, `site/src/data/port-guides/${slug}.json`)
    const cachedBytes = readFileSync(cache, 'utf8')
    const otherCaches = Object.fromEntries(stagedPorts.filter((port) => port !== slug)
      .map((port) => [port, readFileSync(join(directory, `site/src/data/port-guides/${port}.json`), 'utf8')]))
    const baseline = invoke('--cached')
    expect(baseline.status, baseline.stderr).toBe(0)
    expect(existsSync(join(staged, slug))).toBe(false)
    expect(readFileSync(cache, 'utf8')).toBe(cachedBytes)
    for (const port of stagedPorts.filter((port) => port !== slug)) {
      const route = Object.values(stagedRoutesFor(port))[0].route
      const expected = port === 'lean' ? `rev = "${LEAN_REVISION}"` : `cached-${port}`
      expect(readFileSync(join(staged, port, route, 'index.md'), 'utf8')).toContain(expected)
    }

    const explicit = invoke('--cached', '--port', slug)
    expect(explicit.status).not.toBe(0)
    expect(explicit.stderr).toContain(`--cached cannot stage selected publication port ${slug}`)
    expect(readFileSync(cache, 'utf8')).toBe(cachedBytes)

    const fromSource = ['kotlin', 'ocaml', 'haskell'].includes(slug)
    if (slug === 'ocaml') write(join(directory, `site/src/data/api/${slug}.json`), JSON.stringify({ revision }))
    if (!fromSource) {
      write(join(directory, `site/src/data/api/${slug}.json`), JSON.stringify({ revision }))
      write(join(checkout, 'docs/_build/api.json'), artifact(slug, revision, 'fresh'))
    }
    const fresh = invoke('--port', slug, ...(fromSource ? ['--from-source'] : []))
    expect(fresh.status, fresh.stderr).toBe(0)
    if (PORT_BY_SLUG[slug]!.parentLibrary) {
      // A wrapper's guides link into API models the build has yet to make, so its last step stages them.
      expect(existsSync(join(staged, slug))).toBe(false)
      const last = invoke('--wrappers')
      expect(last.status, last.stderr).toBe(0)
    }
    const route = Object.values(stagedRoutesFor(slug))[0].route
    const rendered = join(staged, slug, route, 'index.md')
    expect(readFileSync(rendered, 'utf8')).toContain(`fresh-${slug}`)
    expect(readFileSync(rendered, 'utf8')).toContain(revision)
    expect(JSON.parse(readFileSync(cache, 'utf8')).source.revision).toBe(revision)
    const observed = new Date('2000-01-01T00:00:00Z')
    utimesSync(rendered, observed, observed)
    const repeated = invoke('--port', slug, ...(['kotlin', 'ocaml', 'haskell'].includes(slug) ? ['--from-source'] : []))
    expect(repeated.status, repeated.stderr).toBe(0)
    expect(statSync(rendered).mtimeMs).toBe(observed.getTime())
    const wrappers = invoke('--wrappers')
    expect(wrappers.status, wrappers.stderr).toBe(0)
    const renderedBytes = readFileSync(rendered, 'utf8')
    expect(renderedBytes).toContain(`fresh-${slug}`)
    expect(renderedBytes).toContain(revision)
    for (const [port, bytes] of Object.entries(otherCaches)) {
      expect(readFileSync(join(directory, `site/src/data/port-guides/${port}.json`), 'utf8')).toBe(bytes)
    }

    const wrong = 'c'.repeat(40)
    if (fromSource) {
      execFileSync('git', ['-C', checkout, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid',
        'commit', '--allow-empty', '-qm', 'Different source'], { stdio: 'pipe' })
      if (slug === 'ocaml') write(join(directory, `site/src/data/api/${slug}.json`), JSON.stringify({
        revision: execFileSync('git', ['-C', checkout, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
      }))
      if (slug === 'haskell') {
        const changed = execFileSync('git', ['-C', checkout, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()
        write(join(directory, 'site/src/data/api/haskell.json'), JSON.stringify({ revision: changed, symbols: [] }))
      }
    } else {
      write(join(directory, `site/src/data/api/${slug}.json`), JSON.stringify({ revision: wrong }))
      write(join(checkout, 'docs/_build/api.json'), artifact(slug, wrong, 'wrong'))
    }
    const rejected = invoke('--port', slug, ...(fromSource ? ['--from-source'] : []))
    expect(rejected.status).not.toBe(0)
    expect(rejected.stderr).toContain(`${slug}: expected source ${revision}, artifact records`)
    expect(readFileSync(rendered, 'utf8')).toBe(renderedBytes)
    expect(JSON.parse(readFileSync(cache, 'utf8')).source.revision).toBe(revision)
  })
})
