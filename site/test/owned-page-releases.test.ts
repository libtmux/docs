import { globSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import HOME_EXAMPLES from '../src/data/home-examples.json'
import { INVENTORY } from '../src/lib/port-inventory'
import { isReleaseSeries, PORT_BY_SLUG, PORTS, releaseMaturity, type Port } from '../src/lib/ports'
import { registryFor } from '../src/lib/registry'
import { KNOWN_PORTS, resolvePortBody } from '../src/lib/workspace-shared-slots'

// Pages in docs/ports/<slug>/ and _workspace-shared/ are written here, not
// staged from a port, so a release refresh leaves their pins behind unless a
// check names them (#520). .github/RELEASE.md says what to do with a failure.
const CONTENT = fileURLToPath(new URL('../src/content/', import.meta.url))

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`)
const oneOf = (texts: readonly string[]) => `(?<name>${texts.map(escape).join('|')})`

/** A dotted version, except a minimum such as "0.62.0 or newer". */
const VERSION = String.raw`(?<version>v?\d+\.[\w.+-]*\w)(?![\w.+\x60-]*\s+(?:or|and)\s+(?:newer|later|above|higher))`
const COMMIT = String.raw`(?<version>\b[\da-f]{40}\b)`
/** What may stand between a name and its version: punctuation, a link's target or one of a few words. */
const GAP = String.raw`(?:[\s\x60"'=:,@/({|%&^*]|\](?:\([^)\s]*\))?|~>|-{0,2}(?:Required)?[Vv]ersion\b|tree|blob`
  + String.raw`|releases/tag|\.git\b|GIT_TAG|from:|exact:|mvn/version|</artifactId>\s*<version>|:ver<)`

/**
 * The names a port's packages go by, without Go's short ones, such as `tmux`
 * and `mcp`: prose gives other projects' versions after those. sbt's `%%` adds
 * the `_3` of a Scala artifact itself.
 */
const namesOf = (port: Port) => [port.packageName, ...(INVENTORY[port.slug] ?? [])
  .filter((entry) => entry.kind !== 'source')
  .flatMap((entry) => [entry.label, entry.coordinate, entry.label.replace(/_3$/, '')])]
  .filter((name) => /libtmux|tmuxp|tmux-/i.test(name))

/** Each way a page pins its port. A match without a `name` pins the port's repository. */
const FORMS: readonly ((port: Port) => string)[] = [
  // A package name and then its version, in a build file, an install command, a link or prose.
  (port) => String.raw`(?<![\w-])${oneOf(namesOf(port))}(?=${GAP}+${VERSION})`,
  // dotnet tool install --version 0.5.0 LibTmux.Mcp
  (port) => String.raw`--version\s+${VERSION}\s+${oneOf(namesOf(port))}(?![\w.-])`,
  // git clone --branch 0.1.1 https://github.com/libtmux/libtmux-swift.git
  (port) => String.raw`--branch\s+${VERSION}\s[^\n&;]*\b${escape(port.repo)}(?![\w-])`,
  // cargo add libtmux --git https://github.com/libtmux/libtmux-rs --tag v0.4.8
  (port) => String.raw`\b${escape(port.repo)}(?:\.git)?["\s,]+(?:--tag|--ref|tag\s*[:=])[\s"]+${VERSION}`,
  // git -C libtmux-source checkout <commit>
  () => String.raw`\bgit (?:-C \S+ )?(?:fetch|checkout) [^\n]*${COMMIT}`,
  // A link to a commit of a package with its own repository, such as tmuxp.
  (port) => String.raw`/${oneOf((port.packages ?? []).flatMap(({ source }) => source?.repo?.split('/')[1] ?? []))}`
    + String.raw`/(?:tree|blob)/${COMMIT}`,
]

interface Pin { name: string; version: string }

function pinsIn(markdown: string, port: Port): Pin[] {
  const text = markdown.replace(/\\\n\s*/g, '')
  return FORMS.flatMap((form) => [...text.matchAll(new RegExp(form(port), 'g'))])
    .map(({ groups }) => ({ name: groups?.name ?? port.repo, version: groups!.version! }))
}

/**
 * The release of a package: its own registry entry's, else its port's. A port
 * no registry carries, such as C++, is released by its tag. Undefined when
 * neither names a release.
 */
function releaseOf(port: Port, name: string): string | undefined {
  const registry = registryFor(port)
  const entry = registry.packages?.[name] ?? registry
  const tagged = isReleaseSeries(releaseMaturity(entry, port.tagGrammar)) ? entry.tag : null
  return entry.version ?? tagged ?? undefined
}

/**
 * The commit each port's Core example is checked at. For a port whose pages
 * pin a release, it is that release's commit.
 */
const CORE: Partial<Record<string, { sourceRevision: string }>> = HOME_EXAMPLES

/** Each pin in the text that is not its package's release, with that release. */
function staleIn(markdown: string, port: Port): [pin: string, release: string][] {
  return pinsIn(markdown, port).flatMap(({ name, version }) => {
    const release = releaseOf(port, name)
    const current = [release?.replace(/^v/, ''), CORE[port.slug]?.sourceRevision]
    return !release || current.includes(version.replace(/^v/, ''))
      ? []
      : [[`${name} ${version.replace(/^([\da-f]{7})[\da-f]{33}$/, '$1')}`, release]]
  })
}

/**
 * Pins that stay on another release on purpose, by page, with the reason: one
 * that cannot move yet, or a statement about the older release.
 */
const KEPT: readonly { why: string; pins: Record<string, readonly string[]> }[] = [
  {
    why: 'The page says what uv installs on Python 3.10. tmuxp needs Python 3.11 from 1.77.0, and libtmux from 0.63.0.',
    pins: {
      'docs/ports/py/mcp/guides.md': ['libtmux 0.62.0'],
      'docs/ports/py/mcp/index.md': ['libtmux 0.62.0'],
      'docs/ports/py/workspace/guides.md': ['tmuxp 1.76.0', 'libtmux 0.62.0'],
      'docs/ports/py/workspace/reference/compatibility.md': ['tmuxp 1.76.0', 'libtmux 0.62.0'],
      '_workspace-shared/workspace/guides/installation.md': ['tmuxp 1.76.0', 'libtmux 0.62.0'],
    },
  },
  {
    why: 'The page tries the std-only core on the standard-library-core branch, which no release contains yet.',
    pins: { 'docs/ports/rs/concepts/standard-library-core.md': ['libtmux/libtmux-rs d7541fb'] },
  },
  {
    why: 'The shared pages document and link tmux-workspace at this commit, so the build moves with them.',
    pins: {
      '_workspace-shared/workspace/guides/installation.md': [
        'libtmux/libtmux-ts f36d692', 'libtmux/libtmux-rs e9be0b6', 'libtmux/libtmux-go bb06e26',
        'libtmux/libtmux-java 3e5b20d', 'libtmux/libtmux-dotnet f77fe77', 'libtmux/libtmux-cxx 9c8c6a2',
        'libtmux/libtmux-swift 53c6794',
      ],
    },
  },
]

const pagesIn = (folder: string) => globSync('**/*.{md,mdx}', { cwd: CONTENT + folder })
  .map((path) => ({ page: `${folder}/${path}`, markdown: readFileSync(`${CONTENT}${folder}/${path}`, 'utf8') }))
const shared = pagesIn('_workspace-shared')

describe('owned page pins', () => {
  const OTHER_COMMIT = '9'.repeat(40)

  it.each([
    ['rs', '$ cargo +1.97.1 install --locked tmux-mcp@0.4.7', 'tmux-mcp 0.4.7'],
    ['rs', 'tmux-mcp = "=0.4.7"', 'tmux-mcp 0.4.7'],
    ['rs', 'libtmux = { version = "=0.4.7", features = ["tokio"] }', 'libtmux 0.4.7'],
    ['rs', '[dependencies.libtmux]\nversion = "=0.4.7"', 'libtmux 0.4.7'],
    ['rs', 'Cargo installs `libtmux`\n0.4.7 from crates.io.', 'libtmux 0.4.7'],
    ['ts', '"@libtmux/workspace": "0.1.8"', '@libtmux/workspace 0.1.8'],
    ['go', '$ go get github.com/libtmux/libtmux-go/workspace@v0.1.0', 'github.com/libtmux/libtmux-go/workspace v0.1.0'],
    ['ruby', "gem 'libtmux', '~> 0.1.2'", 'libtmux 0.1.2'],
    ['powershell', 'Install-PSResource -Name LibTmux `\n  -Version 0.1.0', 'LibTmux 0.1.0'],
    ['powershell', 'Import-Module LibTmux -RequiredVersion 0.1.0', 'LibTmux 0.1.0'],
    ['elixir', 'Mix.install([{:libtmux, "0.2.0"}])', 'libtmux 0.2.0'],
    ['java', '(platform("io.github.libtmux:libtmux-bom:0.1.3"))', 'io.github.libtmux:libtmux-bom 0.1.3'],
    ['csharp', '<PackageReference Include="LibTmux" Version="0.4.4" />', 'LibTmux 0.4.4'],
    ['csharp', '$ dotnet tool install \\\n    --version 0.4.4 \\\n    LibTmux.Mcp', 'LibTmux.Mcp 0.4.4'],
    ['fsharp', '[`LibTmux.FSharp`](https://www.nuget.org/packages/LibTmux.FSharp/0.4.3) 0.4.4 from NuGet',
      'LibTmux.FSharp 0.4.4', 'LibTmux.FSharp 0.4.3'],
    ['clojure', '{:deps {io.github.libtmux/libtmux-clojure {:mvn/version "0.1.4"}}}', 'libtmux-clojure 0.1.4'],
    ['scala', 'libraryDependencies += "io.github.libtmux" %% "libtmux-scala" % "0.1.4"', 'libtmux-scala 0.1.4'],
    ['kotlin', '<artifactId>libtmux-kotlin</artifactId>\n  <version>0.1.4</version>', 'libtmux-kotlin 0.1.4'],
    ['swift', '.package(url: "https://github.com/libtmux/libtmux-swift.git", from: "0.1.0")', 'libtmux-swift 0.1.0'],
    ['cxx', 'GIT_REPOSITORY https://github.com/libtmux/libtmux-cxx.git\n  GIT_TAG v0.1.0', 'libtmux-cxx v0.1.0'],
    ['py', "$ uv run --with 'libtmux==0.62.0' capture.py", 'libtmux 0.62.0'],
    ['py', 'https://github.com/tmux-python/tmuxp/blob/v1.74.0/README.md', 'tmuxp v1.74.0'],
    ['py', `https://github.com/tmux-python/tmuxp/tree/${OTHER_COMMIT}`, `tmuxp ${OTHER_COMMIT}`],
    ['swift', '$ git clone \\\n    --branch 0.1.0 \\\n    https://github.com/libtmux/libtmux-swift.git',
      'libtmux/libtmux-swift 0.1.0'],
    ['raku', 'git clone --branch v0.0.0 --depth 1 https://github.com/libtmux/libtmux-raku',
      'libtmux/libtmux-raku v0.0.0'],
    ['elixir', '{:libtmux, github: "libtmux/libtmux-elixir", tag: "v0.2.0"}', 'libtmux/libtmux-elixir v0.2.0'],
    ['cxx', `$ git -C libtmux-source checkout ${OTHER_COMMIT}`, `libtmux/libtmux-cxx ${OTHER_COMMIT}`],
  ])('are read from %s text %j', (slug, text, ...pins) => {
    expect(pinsIn(text, PORT_BY_SLUG[slug]!).map(({ name, version }) => `${name} ${version}`)).toEqual(pins)
  })

  it.each([
    ['py', '`libtmux-mcp` needs `libtmux` 0.62.0 or newer, `libtmux>=0.62.0`. tmuxp 1.84.0 and later. libtmux 1 of 3'],
    ['py', '$ git clone --branch v0.1.0a22 https://github.com/tmux-python/libtmux-mcp.git'],
    ['rs', 'tokio = "1.48.0"\nlibtmux needs tmux 3.3a'],
    ['go', 'The client uses `github.com/modelcontextprotocol/go-sdk/mcp` v1.6.1, whose package is `mcp` v1.6.1.'],
  ])('are not read from a minimum, a count or another project\'s version or clone: %s text %j', (slug, text) => {
    expect(pinsIn(text, PORT_BY_SLUG[slug]!)).toEqual([])
  })

  it('are compared with their own package\'s release or the Core commit', () => {
    const { rs, py } = PORT_BY_SLUG
    const release = registryFor('rs').version!
    expect(staleIn(`libtmux v${release}, libtmux 0.0.9`, rs!)).toEqual([['libtmux 0.0.9', release]])
    expect(staleIn(`git checkout ${CORE.rs!.sourceRevision}\ngit checkout ${OTHER_COMMIT}`, rs!))
      .toEqual([['libtmux/libtmux-rs 9999999', release]])
    const { libtmux, tmuxp } = registryFor('py').packages!
    expect(staleIn(`tmuxp ${libtmux!.version}, tmuxp ${tmuxp!.version}`, py!))
      .toEqual([[`tmuxp ${libtmux!.version}`, tmuxp!.version]])
  })

  it('name their package\'s release, except those KEPT', () => {
    const stale = new Map<string, string>(PORTS.flatMap((port) => [
      ...pagesIn(`docs/ports/${port.slug}`),
      ...(KNOWN_PORTS.has(port.slug) ? shared : [])
        .map(({ page, markdown }) => ({ page, markdown: resolvePortBody(markdown, port.slug) })),
    ].flatMap(({ page, markdown }) => staleIn(markdown, port)
      .map(([pin, release]) => [`${page}: ${pin}`, `${page}: ${pin}, released ${release}`] as const))))
    const kept = KEPT.flatMap(({ pins }) => Object.entries(pins)
      .flatMap(([page, names]) => names.map((pin) => `${page}: ${pin}`)))
    expect([...stale].filter(([pin]) => !kept.includes(pin)).map(([, line]) => line),
      'Move each pin under site/src/content/ to the release, or list it in KEPT with the reason it stays').toEqual([])
    expect(kept.filter((pin) => !stale.has(pin)), 'Remove each KEPT pin that its page dropped or moved').toEqual([])
  })
})
