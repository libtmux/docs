import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { PORTS as SUPPORTED_PORTS } from '../src/lib/ports'
import { TMUX_VERSIONS } from '../src/lib/tmux-manual-data'
import { CLOUDFRONT_LIMIT, expectLargeJsonGzipped, recordedCommands, recordingAws, removed, uploads, writeSized } from './aws-uploads'

// The publisher the deploy runs, not a copy of it: `deploy-shell.yml` and
// `check-publish` invoke this same file.
const script = fileURLToPath(new URL('../../scripts/publish-root.sh', import.meta.url))
const metadataScript = fileURLToPath(new URL('../../scripts/publication-metadata.mjs', import.meta.url))
const PORTS = SUPPORTED_PORTS.map((port) => port.slug)
const TMUX = ['_astro', 'latest', '3.7c', '3.2a']
/** What the sync of tmux's guides leaves alone: any version, so an older commit cannot delete one it never knew. */
const KEPT = ['_astro/*', 'latest/*', '[0-9]*']

const scratch: string[] = []
afterEach(() => scratch.splice(0).forEach((path) => rmSync(path, { recursive: true, force: true })))

function write(path: string, value = '<html>Documentation</html>'): void {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, value)
}

/** The shared pages as an artifact, or tmux's versions as theirs. */
function fixture(part: 'root' | 'tmux' = 'root'): string {
  const directory = mkdtempSync(join(tmpdir(), 'libtmux-publish-prefixes-'))
  scratch.push(directory)
  const files = part === 'tmux' ? TMUX.flatMap((name) => name === '_astro' ? [`tmux/${name}/page.js`] : [`tmux/${name}/index.html`, `tmux/${name}/build-provenance.json`])
    : ['index.html', '404.html', 'robots.txt', 'trees.json', '_astro/shell.js', 'guides/index.html', 'tmux/guides/index.html']
  for (const file of files) write(join(directory, 'dist', file))
  write(join(directory, 'shell-paths.json'), JSON.stringify({ schema: 1, ports: PORTS, tmux: TMUX }))
  recordingAws(directory)
  return directory
}

function publish(directory: string, ...args: string[]) {
  const result = spawnSync('bash', [script, ...args], {
    cwd: directory, encoding: 'utf8', timeout: 10000,
    env: recordingAws(directory, { BUCKET: 'docs-test', RUNNER_TEMP: directory }),
  })
  expect(result.error, result.stderr).toBeUndefined()
  return { ...result, commands: recordedCommands(directory) }
}
const syncs = (commands: string[][]) => commands.filter((args) => args[1] === 'sync')
const excludes = (args: string[]) => args.flatMap((arg, index) => args[index - 1] === '--exclude' ? [arg] : [])
/** Nothing reached AWS, and the message says why. */
function refused(result: ReturnType<typeof publish>, message: string) {
  expect(result.stderr).toContain(message)
  expect([result.status, result.commands]).toEqual([1, []])
}

// Each case shells out to the publisher, which is given 10s of its own, so
// the default 5s per test could never cover one under load.
describe('publishing the shared pages', { timeout: 30_000 }, () => {
  it('writes only its own folders and files, and no delete reaches a port or a tmux version', () => {
    const result = publish(fixture())
    expect(result.status, result.stderr).toBe(0)
    expect(syncs(result.commands).map((args) => [args[3], args.includes('--delete'), excludes(args)])).toEqual([
      ['s3://docs-test/_astro/', false, []],
      ['s3://docs-test/guides/', true, []],
      ['s3://docs-test/tmux/', true, KEPT],
    ])
    const copies = result.commands.filter((args) => args[1] === 'cp')
    expect(copies.map((args) => args[3]).sort()).toEqual(['s3://docs-test/404.html', 's3://docs-test/index.html', 's3://docs-test/robots.txt', 's3://docs-test/trees.json'])
    // The hourly run reads it as "the site already shows these".
    expect(result.commands.at(-1)![3]).toBe('s3://docs-test/trees.json')
    expect(result.commands.flat()).not.toContain('--recursive')
  })

  it('writes only the tmux versions when asked for them, each deleting within itself', () => {
    const result = publish(fixture('tmux'), 'tmux')
    expect(result.status, result.stderr).toBe(0)
    expect(syncs(result.commands).map((args) => [args[3], args.includes('--delete')])).toEqual([
      ['s3://docs-test/tmux/_astro/', false],
      ...TMUX.slice(1).map((name) => [`s3://docs-test/tmux/${name}/`, true]),
    ])
    // The shared pages read a version once its record changes, so the records go up after every page.
    const [listing, ...records] = result.commands.slice(TMUX.length)
    expect(listing.slice(0, 6)).toEqual(['s3api', 'list-objects-v2', '--bucket', 'docs-test', '--prefix', 'tmux/_astro/'])
    expect(records.map((args) => [args[1], args[3]])).toEqual(
      TMUX.slice(1).map((name) => ['cp', `s3://docs-test/tmux/${name}/build-provenance.json`]))
    for (const args of syncs(result.commands).slice(1)) expect(excludes(args)).toContain('build-provenance.json')
  })

  it.each([['root', '_astro/'], ['tmux', 'tmux/_astro/']] as const)('uploads the assets of %s before any page that names them, and keeps the old ones', (part, assets) => {
    const [first] = publish(fixture(part), part).commands
    expect(first[3]).toBe(`s3://docs-test/${assets}`)
    expect(first).not.toContain('--delete')
    expect(first).toContain('public, max-age=31536000, immutable')
  })

  it.each([['root', '_astro/', 'shell.js'], ['tmux', 'tmux/_astro/', 'page.js']] as const)('removes from the assets of %s only the old ones it no longer holds', (part, assets, held) => {
    const directory = fixture(part)
    writeFileSync(join(directory, 'aws.old'), [held, 'gone.js', 'gone.css'].map((name) => `${assets}${name}\n`).join(''))
    const { commands } = publish(directory, part)
    expect(removed(commands)).toEqual([[`s3://docs-test/${assets}`, ['gone.js', 'gone.css']]])
    // Every page is up by then. Only the record that says so may follow.
    const later = commands.slice(commands.findIndex((args) => args[1] === 'rm') + 1)
    expect(later.filter((args) => !/\/(?:trees|build-provenance)\.json$/.test(args[3]!))).toEqual([])
  })

  it.each(['go', 'py'])('refuses an artifact that holds the tree of %s', (slug) => {
    const directory = fixture()
    write(join(directory, 'dist', slug, 'index.html'))
    refused(publish(directory), `dist/${slug} is published by the ${slug} port itself`)
  })

  it.each(['manifest', 'pr-12', 'pr-go-12', 'en', 'ja'])('refuses a folder named %s', (name) => {
    const directory = fixture()
    write(join(directory, 'dist', name, 'index.html'))
    refused(publish(directory), 'is not a folder of the shared pages')
  })

  it.each(['.hidden/index.html', '.hidden-file'])('refuses %s at the artifact root', (path) => {
    const directory = fixture()
    write(join(directory, 'dist', path))
    refused(publish(directory), 'hidden entry')
  })

  it.each([
    ['missing', undefined],
    ['of another schema', { schema: 2, ports: PORTS, tmux: TMUX }],
    ['without ports', { schema: 1, ports: [], tmux: TMUX }],
    ['without tmux', { schema: 1, ports: PORTS }],
    ['naming a path', { schema: 1, ports: ['../go'], tmux: TMUX }],
  ])('refuses ownership metadata %s', (_, metadata) => {
    const directory = fixture()
    if (metadata) writeFileSync(join(directory, 'shell-paths.json'), JSON.stringify(metadata))
    else rmSync(join(directory, 'shell-paths.json'))
    refused(publish(directory), 'shell-paths.json')
  })

  it('refuses an incomplete artifact, or a part it does not have', () => {
    const root = fixture()
    rmSync(join(root, 'dist/index.html'))
    refused(publish(root), 'no home page')
    const tmux = fixture('tmux')
    rmSync(join(tmux, 'dist/tmux/3.7c'), { recursive: true })
    refused(publish(tmux, 'tmux'), 'missing tmux tree: tmux/3.7c')
    refused(publish(fixture(), 'go'), "nothing to publish called 'go'")
  })

  it.each(['.outside', '_astro/outside', 'guides/outside'])('refuses symlink %s', (path) => {
    const directory = fixture()
    write(join(directory, 'outside/index.html'))
    symlinkSync(join(directory, 'outside'), join(directory, 'dist', path), 'dir')
    refused(publish(directory), 'symlink')
  })
})

describe('publication metadata', { timeout: 30_000 }, () => {
  /** An assembly that also rendered what other builds publish. */
  function assembly(part = '') {
    const directory = mkdtempSync(join(tmpdir(), 'libtmux-publication-metadata-'))
    scratch.push(directory)
    write(join(directory, 'site/src/lib/ports.ts'), `export const PORTS = ${JSON.stringify(PORTS.map((slug) => ({ slug })))}\n`)
    write(join(directory, 'site/src/data/tmux/versions.json'), JSON.stringify({ versions: TMUX.slice(2).map((version) => ({ version })) }))
    for (const path of ['', 'guides', 'tmux/guides', 'go', 'py/guides', 'tmux/latest', 'tmux/3.7c', 'tmux/_astro']) write(join(directory, '_site', path, 'index.html'))
    const result = spawnSync(process.execPath, [metadataScript], { cwd: directory, encoding: 'utf8', timeout: 10000, env: { ...process.env, LIBTMUX_DOCS_PART: part } })
    expect(result.status, result.stderr).toBe(0)
    expect(JSON.parse(readFileSync(join(directory, 'shell-paths.json'), 'utf8'))).toEqual({ schema: 1, ports: PORTS, tmux: TMUX })
    return (path: string) => existsSync(join(directory, '_site', path, 'index.html'))
  }

  it('drops the trees other builds publish and keeps the shared pages', () => {
    const has = assembly()
    expect(['', 'guides', 'tmux/guides'].map(has)).toEqual([true, true, true])
    expect(['go', 'py/guides', 'tmux/latest', 'tmux/3.7c', 'tmux/_astro'].map(has)).toEqual(Array(5).fill(false))
  })

  it('keeps the tmux versions in the build that publishes them', () => {
    expect(['tmux/latest', 'tmux/3.7c', 'tmux/_astro'].map(assembly('tmux'))).toEqual([true, true, true])
  })

  it('names every version the site offers', () => {
    const listed = JSON.parse(readFileSync(new URL('../src/data/tmux/versions.json', import.meta.url), 'utf8')) as { versions: { version: string }[] }
    expect(['latest', ...listed.versions.map(({ version }) => version)].sort()).toEqual([...TMUX_VERSIONS].sort())
  })
})

// CloudFront compresses an object only up to 10,000,000 bytes, so the shell
// publishes a larger JSON file gzip-encoded. Each case here is carried out the
// way `aws` would: a sync sends whatever its source holds that no --exclude
// names, which is how a catalog slips out plain.
describe('JSON files above the size CloudFront compresses', { timeout: 30_000 }, () => {
  const MUTABLE = 'public, max-age=0, s-maxage=300'
  const LARGE = [
    'targets.json', 'targets.partial.json', 'tmux/targets.json',
    'tmux/guides/targets.json', '_astro/index.json', 'guides/ledger.json',
  ]

  // Sizes either side of the limit; objects-full.inv is an inventory and stays as built.
  function withCatalogs(): string {
    const directory = fixture()
    const dist = join(directory, 'dist')
    for (const path of LARGE) writeSized(join(dist, path), CLOUDFRONT_LIMIT + 1)
    writeSized(join(dist, 'at-the-limit.json'), CLOUDFRONT_LIMIT)
    writeSized(join(dist, 'tmux/guides/small.json'), 1_000_000)
    writeSized(join(dist, 'objects-full.inv'), CLOUDFRONT_LIMIT + 355_982)
    return directory
  }

  it('sends each one gzip-encoded, once, and nothing larger than the limit plain', () => {
    const directory = withCatalogs()
    const result = publish(directory)
    expect(result.status, result.stderr).toBe(0)
    expect(expectLargeJsonGzipped(directory, 'dist', 's3://docs-test', MUTABLE)).toEqual([...LARGE].sort())
  })

  it('keeps them out of the sync that deletes, by exact path', () => {
    const directory = withCatalogs()
    const result = publish(directory)
    const sync = result.commands.find((args) => args[1] === 'sync' && args[3] === 's3://docs-test/tmux/')!
    expect(sync).toContain('--delete')
    expect(excludes(sync)).toEqual([...KEPT, 'guides/targets.json', 'targets.json'])
  })

  it('refuses a root that holds the tree tmux publishes', () => {
    const directory = withCatalogs()
    write(join(directory, 'dist/tmux/latest/index.html'))
    const result = publish(directory)
    expect([result.status, result.commands]).toEqual([1, []])
    expect(result.stderr).toContain('dist/tmux/latest is published by the tmux build')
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
    const check = (directory: string) => () => expectLargeJsonGzipped(directory, 'dist', 's3://docs-test', MUTABLE)

    it('notices a sync that sends a catalog because nothing excludes it', () => {
      const directory = published()
      rewrite(directory, (commands) => commands.map((args) => args[1] === 'sync'
        ? args.filter((arg, index) => arg !== '--exclude' && args[index - 1] !== '--exclude') : args))
      expect(uploads(recordedCommands(directory), directory).filter((upload) => upload.key === 's3://docs-test/tmux/guides/targets.json')).toHaveLength(2)
      expect(check(directory)).toThrow('is written once')
    })

    it('notices a catalog copied as it is', () => {
      const directory = published()
      rewrite(directory, (commands) => [...commands,
        ['s3', 'cp', 'dist/targets.json', 's3://docs-test/targets.json', '--cache-control', MUTABLE]])
      expect(check(directory)).toThrow('is written once')
    })

    it('notices a catalog stored without its encoding', () => {
      const directory = published()
      rewrite(directory, (commands) => commands.map((args) => args.filter((arg, index) => arg !== '--content-encoding' && args[index - 1] !== '--content-encoding')))
      expect(check(directory)).toThrow('is gzip-encoded')
    })
  })
})
