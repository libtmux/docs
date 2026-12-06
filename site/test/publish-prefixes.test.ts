import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { DOC_PRODUCTS, PORTS as SUPPORTED_PORTS } from '../src/lib/ports'
import { DEFAULT_LOCALE } from '../src/i18n/locales'
import { CLOUDFRONT_LIMIT, expectLargeJsonGzipped, recordedCommands, recordingAws, uploads, writeSized } from './aws-uploads'

// Retain coverage for a port whose native API migrates before its prose.
const PORTS = [...SUPPORTED_PORTS, { slug: 'fixture', publishesOwnApi: true, publishesOwnTree: false }]
// The publisher the deploy runs, not a copy of it: `deploy-shell.yml` and
// `check-publish` invoke this same file.
const script = fileURLToPath(new URL('../../scripts/publish-root.sh', import.meta.url))
const metadataScript = fileURLToPath(new URL('../../scripts/publication-metadata.mjs', import.meta.url))
// `api/` is the port's own tree where it publishes one, and this site's
// redirect to the reference it renders everywhere else.
const NATIVE_API = PORTS.filter((port) => port.publishesOwnApi).map((port) => port.slug)
const PORT_TREES = PORTS.filter((port) => port.publishesOwnTree).map((port) => port.slug)
// A port whose version tree the shell itself still publishes, for the cases
// that need one on disk. A port that publishes only its own `api/` still
// has the rest of its tree published here.
const SHELL_PORT = PORTS.find((port) => !port.publishesOwnTree)!.slug
const sectionsFor = (slug: string): string[] =>
  [...Object.keys(DOC_PRODUCTS), 'guides', 'topics', '_astro', ...(NATIVE_API.includes(slug) ? [] : ['api'])]

const scratch: string[] = []
afterEach(() => scratch.splice(0).forEach((path) => rmSync(path, { recursive: true, force: true })))

function write(path: string, value = '<html>Documentation</html>'): void {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, value)
}

function fixture(products = true): string {
  const directory = mkdtempSync(join(tmpdir(), 'libtmux-publish-prefixes-'))
  scratch.push(directory)
  write(join(directory, 'reserved-prefixes.txt'), PORTS.map((port) => port.slug).join('\n') + '\n')
  write(join(directory, 'reserved-products.txt'), Object.keys(DOC_PRODUCTS).join('\n') + '\n')
  write(join(directory, 'dist/index.html'))
  write(join(directory, 'dist/robots.txt'), 'User-agent: *\n')
  write(join(directory, 'dist/_astro/shell.js'), 'export {}\n')
  const directories: string[] = []
  const files: string[] = []
  for (const port of PORTS) {
    write(join(directory, `dist/${port.slug}/index.html`))
    write(join(directory, `dist/${port.slug}/index.md`), '# Port\n')
    if (products && !PORT_TREES.includes(port.slug)) {
      for (const name of ['index.html', 'docs.json']) {
        const path = `${port.slug}/latest/${name}`
        files.push(path)
        write(join(directory, 'dist', path))
      }
      for (const name of sectionsFor(port.slug)) {
        const path = `${port.slug}/latest/${name}`
        directories.push(path)
        write(join(directory, 'dist', path, name === '_astro' ? 'shell.js' : 'index.html'))
      }
    }
  }
  write(join(directory, 'shell-paths.json'), JSON.stringify({
    schema: 1, locale: 'en', directories, files, nativeApi: NATIVE_API, portTrees: PORT_TREES,
  }))
  recordingAws(directory)
  return directory
}

function publish(directory: string, locale = 'en') {
  const result = spawnSync('bash', [script], {
    cwd: directory, encoding: 'utf8', timeout: 10000,
    env: recordingAws(directory, { BUCKET: 'docs-test', LOCALE: locale, RUNNER_TEMP: directory }),
  })
  expect(result.error, result.stderr).toBeUndefined()
  return { ...result, commands: recordedCommands(directory) }
}

function assemblyFixture(): string {
  const directory = fixture()
  mkdirSync(join(directory, '_site'))
  renameSync(join(directory, 'dist'), join(directory, '_site', DEFAULT_LOCALE))
  for (const port of PORTS) write(join(directory, '_site', DEFAULT_LOCALE, port.slug, 'latest/api/index.html'))
  write(join(directory, 'site/src/lib/ports.ts'),
    `export const PORTS = ${JSON.stringify(PORTS.map(({ slug, publishesOwnApi, publishesOwnTree }) => ({ slug, publishesOwnApi, publishesOwnTree })))}; export const DOC_PRODUCTS = ${JSON.stringify(DOC_PRODUCTS)};\n`)
  write(join(directory, 'site/src/i18n/locales.ts'), `export const DEFAULT_LOCALE = ${JSON.stringify(DEFAULT_LOCALE)};\n`)
  return directory
}

// Each case shells out to the publisher, which is given 10s of its own, so
// the default 5s per test could never cover one under load.
describe('production shell publication boundaries', { timeout: 30_000 }, () => {
  it('omits locally generated native APIs before declaring the assembled publication artifact', () => {
    const directory = assemblyFixture()
    const expected = JSON.parse(readFileSync(join(directory, 'shell-paths.json'), 'utf8')) as { directories: string[]; files: string[] }
    const preserved = [...expected.files, ...expected.directories.map((path) => `${path}/${path.endsWith('/_astro') ? 'shell.js' : 'index.html'}`)]
      .map((path) => [path, readFileSync(join(directory, '_site', DEFAULT_LOCALE, path), 'utf8')] as const)
    for (const file of ['shell-paths.json', 'reserved-prefixes.txt', 'reserved-products.txt']) rmSync(join(directory, file))
    const result = spawnSync(process.execPath, [metadataScript], { cwd: directory, encoding: 'utf8', timeout: 10000 })
    expect(result.error).toBeUndefined()
    expect(result.status, result.stderr).toBe(0)
    const paths = JSON.parse(readFileSync(join(directory, 'shell-paths.json'), 'utf8'))
    expect(paths.locale).toBe(DEFAULT_LOCALE)
    expect(paths.directories.sort()).toEqual(expected.directories.sort())
    expect(paths.files.sort()).toEqual(expected.files.sort())
    expect(paths.nativeApi).toEqual(NATIVE_API)
    expect(paths.portTrees).toEqual(PORT_TREES)
    for (const port of PORTS) {
      expect(existsSync(join(directory, '_site', DEFAULT_LOCALE, port.slug, 'latest/api')), port.slug)
        .toBe(!NATIVE_API.includes(port.slug) && !PORT_TREES.includes(port.slug))
    }
    for (const [path, content] of preserved) expect(readFileSync(join(directory, '_site', DEFAULT_LOCALE, path), 'utf8')).toBe(content)
    expect(readFileSync(join(directory, 'reserved-prefixes.txt'), 'utf8')).toBe(PORTS.map(({ slug }) => slug).join('\n') + '\n')
    expect(readFileSync(join(directory, 'reserved-products.txt'), 'utf8')).toBe(Object.keys(DOC_PRODUCTS).join('\n') + '\n')
  })

  it('rejects a native API symlink without removing it or its target', () => {
    const directory = assemblyFixture()
    const api = join(directory, '_site', DEFAULT_LOCALE, SHELL_PORT, 'latest/api')
    rmSync(api, { recursive: true })
    write(join(directory, 'outside/index.html'), 'Native publisher output\n')
    symlinkSync(join(directory, 'outside'), api, 'dir')
    const result = spawnSync(process.execPath, [metadataScript], { cwd: directory, encoding: 'utf8', timeout: 10000 })
    expect(result.error).toBeUndefined()
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('symlink')
    expect(existsSync(api)).toBe(true)
    expect(readFileSync(join(directory, 'outside/index.html'), 'utf8')).toBe('Native publisher output\n')
  })

  it('protects the complete Python version tree through assembly and publication', () => {
    const directory = assemblyFixture()
    for (const path of ['index.html', 'guides/index.html', 'reference/index.html', 'mcp/index.html', '_astro/port.js']) {
      write(join(directory, '_site', DEFAULT_LOCALE, 'py/latest', path), 'Port-owned output\n')
    }
    const result = spawnSync(process.execPath, [metadataScript], { cwd: directory, encoding: 'utf8', timeout: 10000 })
    expect(result.error).toBeUndefined()
    expect(result.status, result.stderr).toBe(0)
    expect(existsSync(join(directory, '_site', DEFAULT_LOCALE, 'py/latest'))).toBe(false)
    renameSync(join(directory, '_site', DEFAULT_LOCALE), join(directory, 'dist'))
    const published = publish(directory)
    expect(published.status, published.stderr).toBe(0)
    const destinations = published.commands.filter((args) => args[0] === 's3').map((args) => args[3])
    expect(destinations).toContain('s3://docs-test/en/py/index.html')
    expect(destinations.some((path) => path.startsWith('s3://docs-test/en/py/latest/'))).toBe(false)
  })

  it.each(['en', 'ja'])('publishes %s products without replacing port, version, native API, or historical prefixes', (locale) => {
    const result = publish(fixture(true), locale)
    expect(result.status, result.stderr).toBe(0)
    const syncs = result.commands.filter((args) => args[0] === 's3' && (args[1] === 'sync' || args.includes('--recursive')))
    const destinations = syncs.map((args) => args[3])
    expect(destinations).toContain(`s3://docs-test/${locale}/_astro/`)
    for (const port of PORTS.filter((candidate) => !PORT_TREES.includes(candidate.slug))) {
      for (const section of sectionsFor(port.slug)) {
        expect(destinations).toContain(`s3://docs-test/${locale}/${port.slug}/latest/${section}/`)
      }
    }
    const productPrefixes = new Set(PORTS.flatMap((port) => sectionsFor(port.slug)
      .filter(() => !PORT_TREES.includes(port.slug))
      .map((section) => `s3://docs-test/${locale}/${port.slug}/latest/${section}/`)))
    for (const args of syncs) {
      const destination = args[3]
      if (destination.endsWith('/_astro/')) {
        expect(args, destination).not.toContain('--delete')
        expect(args).toContain('public, max-age=31536000, immutable')
      }
      else expect(args, destination).toContain('--delete')
      expect(destination === `s3://docs-test/${locale}/_astro/` || productPrefixes.has(destination), destination).toBe(true)
      for (const port of PORTS) {
        const preserved = ['v0.46.2/api/index.html', 'v0.1.0/mcp/index.html',
          ...(NATIVE_API.includes(port.slug) ? ['latest/api/index.html'] : [])]
        for (const path of preserved) {
          expect(`s3://docs-test/${locale}/${port.slug}/${path}`.startsWith(destination), `${destination} preserves ${path}`).toBe(false)
        }
      }
    }
    const firstHtml = result.commands.findIndex((args) => args[1] === 'sync' || args[3]?.endsWith('.html'))
    expect(result.commands.slice(firstHtml).some((args) => args.includes('--recursive'))).toBe(false)
    const copies = result.commands.filter((args) => args[1] === 'cp' && !args.includes('--recursive'))
    expect(copies.some((args) => args.includes('--recursive'))).toBe(false)
    expect(copies.map((args) => args[3]).sort()).toEqual([
      ...PORTS.flatMap((port) => ['index.html', 'index.md'].map((file) => `s3://docs-test/${locale}/${port.slug}/${file}`)),
      ...PORTS.filter((port) => !PORT_TREES.includes(port.slug))
        .flatMap((port) => ['index.html', 'docs.json'].map((file) => `s3://docs-test/${locale}/${port.slug}/latest/${file}`)),
      `s3://docs-test/${locale}/index.html`, `s3://docs-test/${locale}/robots.txt`,
      ...(locale === 'en' ? ['s3://docs-test/robots.txt'] : []),
    ].sort())
  })

  it.each(['.hidden/index.html', '.hidden-file'])('rejects %s at the artifact root before any AWS operation', (path) => {
    const directory = fixture()
    write(join(directory, 'dist', path))
    const result = publish(directory)
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('hidden entry')
    expect(result.commands).toEqual([])
  })

  it.each(NATIVE_API)('refuses to publish %s/latest/api however the artifact declares it', (slug) => {
    const directory = fixture()
    const metadata = join(directory, 'shell-paths.json')
    const paths = JSON.parse(readFileSync(metadata, 'utf8'))
    paths.directories.push(`${slug}/latest/api`)
    writeFileSync(metadata, JSON.stringify(paths))
    write(join(directory, 'dist', slug, 'latest/api/index.html'))
    const result = publish(directory)
    expect(result.status).toBe(1)
    expect(result.stderr).toContain(`${slug}/latest/api`)
    expect(result.commands).toEqual([])
  })

  it('refuses an artifact that does not declare which ports publish their own API', () => {
    const directory = fixture()
    const metadata = join(directory, 'shell-paths.json')
    const { nativeApi: _dropped, ...paths } = JSON.parse(readFileSync(metadata, 'utf8'))
    writeFileSync(metadata, JSON.stringify(paths))
    const result = publish(directory)
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('nativeApi')
    expect(result.commands).toEqual([])
  })

  it('rejects a product-only build missing a version homepage before any AWS operation', () => {
    const directory = fixture()
    rmSync(join(directory, `dist/${SHELL_PORT}/latest/index.html`))
    const result = publish(directory)
    expect(result.status).toBe(1)
    expect(result.stderr).toContain(`${SHELL_PORT}/latest/index.html`)
    expect(result.commands).toEqual([])
  })

  it('rejects incomplete declared shell output before any AWS operation', () => {
    const directory = fixture()
    rmSync(join(directory, `dist/${SHELL_PORT}/latest/guides`), { recursive: true })
    const result = publish(directory)
    expect(result.status).toBe(1)
    expect(result.stderr).toContain(`${SHELL_PORT}/latest/guides`)
    expect(result.commands).toEqual([])
  })

  it('rejects missing shell ownership metadata before any AWS operation', () => {
    const directory = fixture()
    rmSync(join(directory, 'shell-paths.json'))
    const result = publish(directory)
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('shell-paths.json')
    expect(result.commands).toEqual([])
  })

  it.each(['go/v0.46.2/guides', 'unknown/latest/guides', 'go/latest/../api'])(
    'rejects declared path %s outside latest shell ownership', (path) => {
      const directory = fixture()
      const metadata = join(directory, 'shell-paths.json')
      const paths = JSON.parse(readFileSync(metadata, 'utf8'))
      paths.directories.push(path)
      writeFileSync(metadata, JSON.stringify(paths))
      const result = publish(directory)
      expect(result.status).toBe(1)
      expect(result.stderr).toContain(path)
      expect(result.commands).toEqual([])
    },
  )

  it.each([
    'py/latest/api/index.html', 'go/v0.46.2/mcp/index.html', 'go/v0.1.0/mcp/index.html',
    'go/unknown/index.html', 'go/.unknown/index.html', 'go/latest/unknown/index.html', 'go/latest/.unknown/index.html',
  ])('rejects unexpected %s before any AWS operation', (path) => {
    const directory = fixture()
    write(join(directory, 'dist', path))
    const result = publish(directory)
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('::error::')
    expect(result.commands).toEqual([])
  })

  it('rejects the reserved manifest prefix before any AWS operation', () => {
    const directory = fixture()
    write(join(directory, 'dist/manifest/index.html'))
    const result = publish(directory)
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('::error::')
    expect(result.commands).toEqual([])
  })

  it('rejects missing port metadata before any AWS operation', () => {
    const directory = fixture(true)
    rmSync(join(directory, 'reserved-prefixes.txt'))
    const result = publish(directory)
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('reserved-prefixes.txt')
    expect(result.commands).toEqual([])
  })

  it('rejects missing product metadata before any AWS operation', () => {
    const directory = fixture(true)
    rmSync(join(directory, 'reserved-products.txt'))
    const result = publish(directory)
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('reserved-products.txt')
    expect(result.commands).toEqual([])
  })

  it.each(['.outside', '_astro/outside', `${SHELL_PORT}/latest/mcp/outside`])('rejects symlink %s before any AWS operation', (path) => {
    const directory = fixture(true)
    write(join(directory, 'outside/index.html'))
    symlinkSync(join(directory, 'outside'), join(directory, 'dist', path), 'dir')
    const result = publish(directory)
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('symlink')
    expect(result.commands).toEqual([])
  })
})

// CloudFront compresses an object only up to 10,000,000 bytes, so the shell
// publishes a larger JSON file gzip-encoded. Each case here is carried out the
// way `aws` would: a sync sends whatever its source holds that no --exclude
// names, which is how a catalog slips out plain.
describe('JSON files above the size CloudFront compresses', { timeout: 30_000 }, () => {
  const MUTABLE = 'public, max-age=0, s-maxage=300'
  const GUIDES = `${SHELL_PORT}/latest/guides/ledger.json`
  const LARGE = [
    'targets.json', 'targets.partial.json', 'tmux/targets.json', 'tmux/latest/targets.json',
    'tmux/3.7c/targets.json', '_astro/index.json', `${SHELL_PORT}/latest/docs.json`, GUIDES,
  ]

  // Sizes either side of the limit; objects-full.inv is an inventory and stays as built.
  function withCatalogs(): string {
    const directory = fixture()
    const dist = join(directory, 'dist')
    for (const path of LARGE) writeSized(join(dist, path), CLOUDFRONT_LIMIT + 1)
    writeSized(join(dist, 'at-the-limit.json'), CLOUDFRONT_LIMIT)
    writeSized(join(dist, 'tmux/3.2a/targets.json'), 1_000_000)
    writeSized(join(dist, 'objects-full.inv'), CLOUDFRONT_LIMIT + 355_982)
    write(join(dist, 'tmux/index.html'))
    return directory
  }

  it('sends each one gzip-encoded, once, and nothing larger than the limit plain', () => {
    const directory = withCatalogs()
    const result = publish(directory)
    expect(result.status, result.stderr).toBe(0)
    expect(expectLargeJsonGzipped(directory, 'dist', 's3://docs-test/en', MUTABLE)).toEqual([...LARGE].sort())
  })

  it('keeps them out of the sync that deletes, by exact path', () => {
    const directory = withCatalogs()
    const result = publish(directory)
    const sync = result.commands.find((args) => args[1] === 'sync' && args[3] === 's3://docs-test/en/tmux/')!
    expect(sync).toContain('--delete')
    const excludes = sync.flatMap((arg, index) => sync[index - 1] === '--exclude' ? [arg] : [])
    expect(excludes.sort()).toEqual(['3.7c/targets.json', 'latest/targets.json', 'targets.json'])
  })

  it('writes them after every sync, so the encoded copy is the last write to its key', () => {
    const result = publish(withCatalogs())
    const gzipped = result.commands.flatMap((args, index) => args.includes('--content-encoding') ? [index] : [])
    expect(gzipped).toHaveLength(LARGE.length)
    const lastSync = result.commands.reduce((last, args, index) => args[1] === 'sync' ? index : last, -1)
    expect(Math.min(...gzipped)).toBeGreaterThan(lastSync)
  })

  it('leaves a build with none exactly as it was', () => {
    const directory = fixture()
    expect(publish(directory).commands.some((args) => args.includes('--content-encoding'))).toBe(false)
  })

  describe('the check itself', () => {
    const rewrite = (directory: string, edit: (commands: string[][]) => string[][]) => {
      const commands = edit(recordedCommands(directory))
      writeFileSync(join(directory, 'aws.args'), commands.map((args) => [String(args.length), ...args].map((field) => `${field}\0`).join('')).join(''))
    }
    const published = () => {
      const directory = withCatalogs()
      expect(publish(directory).status).toBe(0)
      return directory
    }
    const check = (directory: string) => () => expectLargeJsonGzipped(directory, 'dist', 's3://docs-test/en', MUTABLE)

    it('notices a sync that sends a catalog because nothing excludes it', () => {
      const directory = published()
      rewrite(directory, (commands) => commands.map((args) => args[1] === 'sync'
        ? args.filter((arg, index) => arg !== '--exclude' && args[index - 1] !== '--exclude') : args))
      expect(uploads(recordedCommands(directory), directory).filter((upload) => upload.key === 's3://docs-test/en/tmux/3.7c/targets.json')).toHaveLength(2)
      expect(check(directory)).toThrow('is written once')
    })

    it('notices a catalog copied as it is', () => {
      const directory = published()
      rewrite(directory, (commands) => [...commands,
        ['s3', 'cp', 'dist/targets.json', 's3://docs-test/en/targets.json', '--cache-control', MUTABLE]])
      expect(check(directory)).toThrow('is written once')
    })

    it('notices a catalog stored without its encoding', () => {
      const directory = published()
      rewrite(directory, (commands) => commands.map((args) => args.filter((arg, index) => arg !== '--content-encoding' && args[index - 1] !== '--content-encoding')))
      expect(check(directory)).toThrow('is gzip-encoded')
    })
  })
})

// A library the shell still publishes shares its `latest` tree with the port
// publisher, so a new port that omits the flag has two owners for one prefix.
const unowned = (ports: readonly { slug: string; parentLibrary?: unknown; publishesOwnTree?: boolean }[]) =>
  ports.filter((port) => !port.parentLibrary && !port.publishesOwnTree).map((port) => port.slug)

describe('port tree ownership', () => {
  it('has the port publisher own the tree of every library with its own repository', () => {
    expect(unowned(SUPPORTED_PORTS)).toEqual([])
  })

  it('notices a library that omits the flag', () => {
    const elixir = SUPPORTED_PORTS.find((port) => port.slug === 'elixir')!
    const others = SUPPORTED_PORTS.filter((port) => port !== elixir)
    expect(unowned([...others, { ...elixir, publishesOwnTree: undefined }])).toEqual(['elixir'])
  })
})
