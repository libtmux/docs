#!/usr/bin/env node
/*
 * Proof that `gen-registry.mjs --check --offline` can still fail.
 *
 * Offline, the check re-emits the committed entries and compares the file with
 * that. A check that compared a file with itself would pass anything, so the
 * control is a copy of the committed file and each case edits its own copy:
 * a dropped port, a version edited by hand, and a file that is not what the
 * generator writes byte for byte. None of them touches the network, which is
 * the point of running the gate offline.
 */
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { execFileSync, spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { PORTS, productAvailable, productStatus, releaseMaturity } from '../site/src/lib/ports.ts'

const here = dirname(fileURLToPath(import.meta.url))
const script = join(here, 'gen-registry.mjs')
const real = join(here, '..', 'site/src/data/registry.json')

function run(file) {
  try {
    const out = execFileSync('node', [script, '--check', '--offline', '--out', file], { encoding: 'utf8', stdio: 'pipe' })
    return { code: 0, out }
  } catch (err) {
    return { code: err.status, out: `${err.stdout ?? ''}${err.stderr ?? ''}` }
  }
}

/** A copy of the committed registry in a directory of its own. */
function fixture() {
  const dir = mkdtempSync(join(tmpdir(), 'gen-registry-'))
  const file = join(dir, 'registry.json')
  copyFileSync(real, file)
  return { dir, file }
}

let failures = 0
const check = (name, ok, detail) => {
  if (ok) console.log(`ok   ${name}`)
  else {
    console.error(`FAIL ${name} — ${detail}`)
    failures += 1
  }
}

{
  const { dir, file } = fixture()
  const res = run(file)
  check('the committed registry passes', res.code === 0, `exit ${res.code}: ${res.out.trim()}`)
  rmSync(dir, { recursive: true, force: true })
}

const mutations = [
  ['a dropped port is caught', (s) => {
    const data = JSON.parse(s)
    delete data.ports.rs
    return `${JSON.stringify(data, null, 2)}\n`
  }],
  ['a hand-edited version is caught', (s) => s.replace(/("rs": \{\n\s+"status": "\w+",\n\s+"version": ")([^"]+)"/, '$10.0.0-edited"')],
  ['a file the generator would not write is caught', (s) => `${JSON.stringify(JSON.parse(s))}\n`],
]

for (const [name, mutate] of mutations) {
  const { dir, file } = fixture()
  const before = readFileSync(file, 'utf8')
  const after = mutate(before)
  if (after === before) {
    check(name, false, 'the mutation changed nothing — the fixture no longer has what it targets')
    rmSync(dir, { recursive: true, force: true })
    continue
  }
  writeFileSync(file, after)
  const res = run(file)
  check(name, res.code === 1 && /out of date/.test(res.out), `exit ${res.code}: ${res.out.trim()}`)
  rmSync(dir, { recursive: true, force: true })
}

// Run the real generator without local port checkouts or live network access.
// The published baseline predates the two ports added by the current source.
{
  const dir = mkdtempSync(join(tmpdir(), 'gen-registry-online-'))
  try {
    for (const path of ['scripts/lib', 'site/src/lib', 'site/src/data']) mkdirSync(join(dir, path), { recursive: true })
    copyFileSync(script, join(dir, 'scripts/gen-registry.mjs'))
    copyFileSync(join(here, 'lib/port-checkout.mjs'), join(dir, 'scripts/lib/port-checkout.mjs'))
    // The offline catalog resolves the source-only Lake dependency by commit.
    for (const module of ['versions', 'port-inventory', 'lean-revisions']) {
      copyFileSync(join(here, `../site/src/lib/${module}.ts`), join(dir, `site/src/lib/${module}.ts`))
    }
    copyFileSync(real, join(dir, 'site/src/data/registry.json'))
    const ports = PORTS.map(({ slug, repo, packageName, tagGrammar, tagPrefix, registry }) => ({
      slug, repo, packageName, tagGrammar, tagPrefix, registry, checkout: join(dir, 'absent', slug),
    }))
    // A port with no registry and no probe is the source-only case; `extra` adds one for the checks that need it.
    const useStub = (extra = []) => writeFileSync(join(dir, 'site/src/lib/ports.ts'), `export const PORTS = ${JSON.stringify([...ports, ...extra])}\nexport const portTree = (slug) => slug\n`)
    useStub()
    const seed = JSON.parse(readFileSync(real, 'utf8'))
    const baseline = structuredClone(seed)
    delete baseline.ports.powershell
    delete baseline.ports.julia
    baseline.ports.csharp = { status: 'release', version: '1.2.3', release: '1.2.3', tag: 'v1.2.3' }
    baseline.ports.haskell = { status: 'release', version: '0.1.0.0', release: '0.1.0.0', tag: 'v0.1.0.0' }
    writeFileSync(join(dir, 'published.json'), JSON.stringify(baseline))
    writeFileSync(join(dir, 'fetch.mjs'), `
      import { readFileSync } from 'node:fs'
      const responses = JSON.parse(readFileSync(new URL('./responses.json', import.meta.url)))
      globalThis.fetch = async (url) => {
        const reply = responses[String(url)]
        if (!reply) throw new Error('offline fixture: ' + url)
        return new Response(reply.body, { status: reply.status ?? 200 })
      }
    `)
    const gallery = (name) => `https://www.powershellgallery.com/api/v2/FindPackagesById()?id=%27${name}%27`
    const general = 'https://raw.githubusercontent.com/JuliaRegistries/General/master/L/LibTmux/Versions.toml'
    const hex = 'https://hex.pm/api/packages/libtmux'
    const hackage = 'https://hackage.haskell.org/package/libtmux-haskell.json'
    const erlangHex = 'https://hex.pm/api/packages/libtmux_erlang'
    const core = gallery('LibTmux')
    const workspace = gallery('LibTmux.Workspace')
    const next = `${core}&$skip=1`
    const entry = (name, version, published = '2026-10-10T17:02:47.193') =>
      `<entry><m:properties><d:Id>${name}</d:Id><d:Version>${version}</d:Version><d:Published m:type="Edm.DateTime">${published}</d:Published></m:properties></entry>`
    const feed = (entries, more = '') => `<feed xmlns="http://www.w3.org/2005/Atom" xmlns:d="http://schemas.microsoft.com/ado/2007/08/dataservices" xmlns:m="http://schemas.microsoft.com/ado/2007/08/dataservices/metadata">${entries}${more}</feed>`
    const replies = {
      'https://api.github.com/repos/libtmux/libtmux-haskell/tags?per_page=100': {
        body: JSON.stringify(['v0.1.0.0', 'v0.1.0.2', 'v0.1.0.10'].map((name) => ({ name }))),
      },
      [hackage]: { body: JSON.stringify({ '0.1.0.0': 'normal', '0.1.0.2': 'normal', '0.1.0.10': 'normal' }) },
      'https://api.github.com/repos/libtmux/libtmux-erlang/tags?per_page=100': { body: '[]' },
      [erlangHex]: { status: 404, body: '{"status":404}' },
      'https://api.github.com/repos/libtmux/libtmux-powershell/tags?per_page=100': {
        body: JSON.stringify(['v0.1.0-alpha2', 'v0.1.0-alpha3', 'v0.1.0-alpha4', 'v1.0.0'].map((name) => ({ name }))),
      },
      'https://api.github.com/repos/libtmux/libtmux-julia/tags?per_page=100': {
        body: JSON.stringify(['v0.1.0-alpha.1', 'v0.1.0', 'v0.2.0'].map((name) => ({ name }))),
      },
      [core]: { body: feed(entry('LibTmux', '0.1.0-alpha2'), `<link href="${next.replaceAll('&', '&amp;')}" rel="next" />`) },
      [next]: { body: feed(entry('LibTmux', '0.1.0.1') + entry('LibTmux', '0.1.0-alpha3') + entry('LibTmux', '1.0.0', '1900-01-01T00:00:00')) },
      [workspace]: { body: feed(entry('LibTmux.Workspace', '0.1.0-alpha4')) },
      [general]: { body: `["0.1.0"]\ngit-tree-sha1 = "${'a'.repeat(40)}"\n\n["0.2.0"]\ngit-tree-sha1 = "${'b'.repeat(40)}"\nyanked = true # unavailable for new installs\n` },
      'https://api.github.com/repos/libtmux/libtmux-elixir/tags?per_page=100': {
        body: JSON.stringify(['v0.0.1-alpha.1', 'v0.0.1-alpha.2'].map((name) => ({ name }))),
      },
      [hex]: { body: JSON.stringify({
        releases: [{ version: '0.0.1-alpha.1' }, { version: '0.0.1-alpha.2' }],
        retirements: { '0.0.1-alpha.2': { reason: 'invalid', message: 'does not compile' } },
      }) },
    }
    // test.yml names port checkouts, whose tags would answer in place of the replies.
    const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('LIBTMUX_DOCS_CHECKOUT_')))
    const invoke = (responses, ...options) => {
      writeFileSync(join(dir, 'responses.json'), JSON.stringify(responses))
      const out = join(dir, 'resolved.json')
      rmSync(out, { force: true })
      const { status, stdout, stderr } = spawnSync(process.execPath, ['--import', join(dir, 'fetch.mjs'), join(dir, 'scripts/gen-registry.mjs'),
        '--baseline', join(dir, 'published.json'), '--out', out, ...options], { encoding: 'utf8', env })
      return status === 0 ? { ports: JSON.parse(readFileSync(out, 'utf8')).ports, error: '', notes: stderr } : { ports: {}, error: stdout + stderr }
    }
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
    let result = invoke(replies)
    check('an older published registry gains both ports', Object.keys(result.ports).length === PORTS.length, result.error)
    // A source-only port declares no registry and has no probe, so its unpublished entry is kept and a published one is refused.
    const sourceOnly = { slug: 'sourceonly', repo: 'libtmux/libtmux-sourceonly', packageName: 'sourceonly', tagGrammar: 'semver', checkout: join(dir, 'absent', 'sourceonly') }
    const unpublished = { status: 'unpublished', version: null, release: null, tag: null }
    const published = { status: 'release', version: '1.0.0', release: '1.0.0', tag: 'v1.0.0' }
    useStub([sourceOnly])
    writeFileSync(join(dir, 'published.json'), JSON.stringify({ ...baseline, ports: { ...baseline.ports, sourceonly: unpublished } }))
    check('a source-only port keeps its unpublished entry during online refresh',
      same(invoke(replies).ports.sourceonly, unpublished), invoke(replies).error)
    const withTags = invoke({ ...replies, 'https://api.github.com/repos/libtmux/libtmux-sourceonly/tags?per_page=100': {
      body: JSON.stringify(['v0.0.1', 'v0.1.0', 'nightly'].map((name) => ({ name }))),
    } })
    check('a source-only port records its newest release tag and stays unpublished',
      same(withTags.ports.sourceonly, { ...unpublished, tag: 'v0.1.0' }), `${JSON.stringify(withTags.ports.sourceonly)} ${withTags.error}`)
    writeFileSync(join(dir, 'published.json'), JSON.stringify({ ...baseline, ports: { ...baseline.ports, sourceonly: published } }))
    const unconfigured = invoke(replies)
    check('a published entry of a port with no probe requires a registry probe', /sourceonly: no registry probe/.test(unconfigured.error), unconfigured.error)
    writeFileSync(join(dir, 'published.json'), JSON.stringify({
      ...baseline, ports: { ...baseline.ports, sourceonly: { ...unpublished, packages: { companion: published } } },
    }))
    const companion = invoke(replies)
    check('a published companion of a port with no probe also requires a registry probe', /sourceonly: no registry probe/.test(companion.error), companion.error)
    useStub()
    writeFileSync(join(dir, 'published.json'), JSON.stringify(baseline))
    // The deploy builds from what the resolver wrote, and a badge that cannot read an entry fails that
    // build after the registry job has passed. Resolve each state Julia can be in, then read every
    // port's badges and packages from the result. An incomplete result is not a clean read.
    const unread = (resolved) => {
      const count = Object.keys(resolved.ports).length
      if (count !== PORTS.length) return [`the resolver wrote ${count} of ${PORTS.length} ports: ${resolved.error}`]
      const registry = { schema: 2, ports: resolved.ports }
      return PORTS.flatMap((port) => [
        ...['core', 'mcp', 'workspace'].filter((product) => product === 'core' || productAvailable(port, product))
          .map((product) => [`${port.slug} ${product}`, () => productStatus(port, product, registry)]),
        ...Object.entries(registry.ports[port.slug].packages ?? {})
          .map(([name, item]) => [`${port.slug} ${name}`, () => releaseMaturity(item, port.tagGrammar)]),
      ].flatMap(([label, read]) => {
        try {
          read()
          return []
        } catch (err) {
          return [`${label}: ${err.message}`]
        }
      }))
    }
    const tagged = (...names) => ({ body: JSON.stringify(names.map((name) => ({ name }))) })
    // CPAN: decimal versions order as numbers, developer and BackPAN releases are not installable, and a tag counts once its release is indexed.
    const cpanSearch = (dist) => `https://fastapi.metacpan.org/v1/release/_search?q=distribution:${dist}&size=100`
    const cpanHits = (dist, ...releases) => ({ body: JSON.stringify({ hits: { hits: releases.map(([version, status = 'cpan', maturity = 'released']) => ({
      _source: { distribution: dist, version, status, maturity, authorized: true },
    })) } }) })
    const perlTags = 'https://api.github.com/repos/libtmux/libtmux-perl/tags?per_page=100'
    const cpan = {
      ...replies,
      [perlTags]: tagged('v0.002', 'v0.003', 'v0.010', 'v0.011'),
      [cpanSearch('LibTmux')]: cpanHits('LibTmux', ['v0.9.1'], ['0.002'], ['0.010', 'latest'], ['0.003'], ['0.011_001', 'cpan', 'developer'], ['0.001', 'backpan']),
      [cpanSearch('LibTmux-Async')]: cpanHits('LibTmux-Async', ['0.002', 'latest']),
      [cpanSearch('LibTmux-Workspace')]: cpanHits('LibTmux-Workspace'),
    }
    result = invoke(cpan)
    check('CPAN orders decimal versions as numbers and skips developer and BackPAN releases',
      result.ports.perl?.version === '0.010' && result.ports.perl?.release === '0.010' && result.ports.perl?.status === 'release', `${JSON.stringify(result.ports.perl)} ${result.error}`)
    check('a CPAN tag is recorded once its release is indexed, and not before',
      result.ports.perl?.tag === 'v0.010' && result.ports.perl?.packages?.['LibTmux-Async']?.tag === 'v0.002', `${JSON.stringify(result.ports.perl)} ${result.error}`)
    check('a distribution CPAN does not carry is unpublished beside one it does',
      same(result.ports.perl?.packages?.['LibTmux-Workspace'], unpublished) && result.ports.perl?.packages?.['LibTmux-Async']?.version === '0.002', `${JSON.stringify(result.ports.perl)} ${result.error}`)
    check('every badge reads a CPAN release as the 0.x series', unread(result).length === 0
      && productStatus(PORTS.find(({ slug }) => slug === 'perl'), 'core', { schema: 2, ports: result.ports }) === '0.x', `${JSON.stringify(unread(result))}`)
    for (const [why, response] of [
      ['HTTP 500', { status: 500, body: 'unavailable' }],
      ['an unexpected body', { body: '{"error":"Not found"}' }],
      ['a release with no decimal version', cpanHits('LibTmux', ['1.2.3'])],
    ]) {
      result = invoke({ ...cpan, [cpanSearch('LibTmux')]: response })
      check(`CPAN ${why} preserves the committed Perl entry`, same(result.ports.perl, seed.ports.perl), `${JSON.stringify(result.ports.perl)} ${result.error}`)
    }
    check('Gallery pages refresh the core and workspace prereleases, excluding unlisted versions',
      result.ports.powershell?.version === '0.1.0-alpha3' && result.ports.powershell?.tag === 'v0.1.0-alpha3'
      && result.ports.powershell?.packages?.['LibTmux.Workspace']?.version === '0.1.0-alpha4', result.error)
    check('General excludes yanked versions and their tags',
      result.ports.julia?.version === '0.1.0' && result.ports.julia?.tag === 'v0.1.0', result.error)
    check('Hex excludes retired releases and their tags',
      result.ports.elixir?.status === 'prerelease' && result.ports.elixir?.version === '0.0.1-alpha.1'
      && result.ports.elixir?.tag === 'v0.0.1-alpha.1', `${JSON.stringify(result.ports.elixir)} ${result.error}`)
    check('Hackage preserves every numeric component and selects the newest matching tag',
      result.ports.haskell?.version === '0.1.0.10' && result.ports.haskell?.tag === 'v0.1.0.10', `${JSON.stringify(result.ports.haskell)} ${result.error}`)
    const emptyHackage = invoke({ ...replies, [hackage]: { body: '{}' } })
    check('an empty Hackage response preserves the last known state',
      same(emptyHackage.ports.haskell, baseline.ports.haskell), `${JSON.stringify(emptyHackage.ports.haskell)} ${emptyHackage.error}`)
    const forbiddenHackage = invoke({ ...replies, [hackage]: { status: 403, body: 'Forbidden' } })
    check('Hackage access failure preserves the last known state',
      same(forbiddenHackage.ports.haskell, baseline.ports.haskell), `${JSON.stringify(forbiddenHackage.ports.haskell)} ${forbiddenHackage.error}`)
    const absentHackage = invoke({ ...replies, [hackage]: { status: 404, body: 'Not found' } })
    check('Hackage 404 is explicit package absence',
      absentHackage.ports.haskell?.status === 'unpublished' && absentHackage.ports.haskell?.version === null, `${JSON.stringify(absentHackage.ports.haskell)} ${absentHackage.error}`)
    const unlisted = invoke({ ...replies, [hex]: { status: 404, body: '{"status":404,"message":"Resource not found"}' } })
    check('a package Hex does not carry is unpublished',
      unlisted.ports.elixir?.status === 'unpublished' && unlisted.ports.elixir?.version === null, `${JSON.stringify(unlisted.ports.elixir)} ${unlisted.error}`)
    check('an unavailable existing port retains its newer published entry', same(result.ports.csharp, baseline.ports.csharp), result.error)
    check('a missing Erlang package has an explicit unpublished entry',
      result.ports.erlang?.status === 'unpublished'
      && result.ports.erlang?.packages?.libtmux_erlang?.status === 'unpublished'
      && !('libtmux_erlang_workspace' in result.ports.erlang.packages), result.error)
    const publishedErlang = { status: 'prerelease', version: '0.1.0-alpha.1', release: null, tag: 'v0.1.0-alpha.1' }
    writeFileSync(join(dir, 'published.json'), JSON.stringify({ ...baseline, ports: { ...baseline.ports, erlang: publishedErlang } }))
    for (const status of [403, 503]) {
      const unavailable = invoke({ ...replies, [erlangHex]: { status, body: '{"error":"unavailable"}' } })
      check(`Erlang HTTP ${status} preserves the published baseline`,
        same(unavailable.ports.erlang, publishedErlang), `${JSON.stringify(unavailable.ports.erlang)} ${unavailable.error}`)
    }
    writeFileSync(join(dir, 'published.json'), JSON.stringify(baseline))
    // A published copy written under another schema names other fields, so it is no fallback.
    writeFileSync(join(dir, 'published.json'), JSON.stringify({ ...baseline, schema: 1 }))
    result = invoke(replies)
    check('a baseline under another schema is ignored', same(result.ports.csharp, seed.ports.csharp), `${JSON.stringify(result.ports.csharp)} ${result.error}`)
    writeFileSync(join(dir, 'published.json'), JSON.stringify(baseline))
    result = invoke(replies)

    // The baseline names a tag the repository never published. Tags the
    // repository still carries keep their recorded entry; tags it lacks do not.
    const staleJulia = { status: 'unpublished', version: null, release: null, tag: 'v0.1.0-alpha.1' }
    writeFileSync(join(dir, 'published.json'), JSON.stringify({ ...baseline, ports: { ...baseline.ports, julia: staleJulia } }))
    const julia = 'https://api.github.com/repos/libtmux/libtmux-julia/tags?per_page=100'
    result = invoke({ ...replies, [julia]: { body: '[]' }, [general]: { status: 404, body: '404: Not Found' } })
    check('a recorded tag the repository lacks is dropped', result.ports.julia?.tag === null, `${JSON.stringify(result.ports.julia)} ${result.error}`)
    result = invoke({
      ...replies,
      [julia]: { body: JSON.stringify([{ name: 'v0.1.0-alpha.1' }, { name: 'v0.2.0' }]) },
      [general]: { body: `["0.1.0"]\ngit-tree-sha1 = "${'a'.repeat(40)}"\n` },
    })
    check('a recorded tag the repository carries survives until its package lands',
      result.ports.julia?.tag === 'v0.1.0-alpha.1', `${JSON.stringify(result.ports.julia)} ${result.error}`)
    writeFileSync(join(dir, 'published.json'), JSON.stringify(baseline))

    const juliaPort = PORTS.find(({ slug }) => slug === 'julia')
    const notInGeneral = { status: 404, body: '404: Not Found' }
    const prereleaseOnly = { body: `["0.1.0-alpha.2"]\ngit-tree-sha1 = "${'c'.repeat(40)}"\n` }
    for (const [state, repository, registry, stage] of [
      ['a final tag General does not carry yet', ['v0.1.0'], notInGeneral, 'unreleased'],
      ['a prerelease tag General does not carry yet', ['v0.1.0-alpha.1'], notInGeneral, 'unreleased'],
      ['a prerelease General carries', ['v0.1.0-alpha.2'], prereleaseOnly, 'alpha'],
      ['a prerelease General carries beside a final tag it lacks', ['v0.1.0-alpha.2', 'v0.1.0'], prereleaseOnly, 'alpha'],
      ['no tag and no General package', [], notInGeneral, 'unreleased'],
    ]) {
      result = invoke({ ...replies, [julia]: tagged(...repository), [general]: registry })
      const failures = unread(result)
      const read = failures.length === 0 ? productStatus(juliaPort, 'core', { schema: 2, ports: result.ports }) : undefined
      check(`every badge reads ${state} as ${stage}`, read === stage, `${read} ${JSON.stringify(failures)}`)
    }
    result = invoke({ ...replies, [julia]: tagged('v0.1.0'), [general]: notInGeneral })
    check('a final tag General does not carry yet is recorded as unreleased',
      same(result.ports.julia, { status: 'unpublished', version: null, release: null, tag: 'v0.1.0', maturity: 'unreleased' }), `${JSON.stringify(result.ports.julia)} ${result.error}`)
    // The gate follows the inventory, not the port: Swift and C++ are published there, so their tags still name a stage.
    const cxxTags = 'https://api.github.com/repos/libtmux/libtmux-cxx/tags?per_page=100'
    const vcpkg = 'https://raw.githubusercontent.com/microsoft/vcpkg/master/ports/libtmux-cxx/vcpkg.json'
    result = invoke({ ...replies, [cxxTags]: tagged('v0.1.0'), [vcpkg]: { status: 404, body: '404: Not Found' } })
    check('a final tag on a published-inventory port with no curated vcpkg entry keeps its stage',
      same(result.ports.cxx, { status: 'unpublished', version: null, release: null, tag: 'v0.1.0' })
      && productStatus(PORTS.find(({ slug }) => slug === 'cxx'), 'core', { schema: 2, ports: result.ports }) === '0.x', `${JSON.stringify(result.ports.cxx)} ${result.error}`)
    // A kept baseline entry is gated too, so a failed probe cannot bring back a release the port does not have.
    writeFileSync(join(dir, 'published.json'), JSON.stringify({ ...baseline, ports: { ...baseline.ports, julia: { status: 'unpublished', version: null, release: null, tag: 'v0.1.0' } } }))
    result = invoke({ ...replies, [julia]: tagged('v0.1.0'), [general]: { status: 500, body: 'unavailable' } })
    check('a baseline entry kept after a failed probe is still unreleased',
      same(result.ports.julia, { status: 'unpublished', version: null, release: null, tag: 'v0.1.0', maturity: 'unreleased' }), `${JSON.stringify(result.ports.julia)} ${result.error}`)
    writeFileSync(join(dir, 'published.json'), JSON.stringify(baseline))
    // Once the registry lists a release, a newer tag it lacks is not recorded; the support page says so.
    result = invoke({ ...replies, [julia]: tagged('v0.1.0-alpha.2', 'v0.1.0'), [general]: prereleaseOnly })
    check('a final tag beside a registry that lists only a prerelease is not recorded',
      same(result.ports.julia, { status: 'prerelease', version: '0.1.0-alpha.2', release: null, tag: 'v0.1.0-alpha.2' }), `${JSON.stringify(result.ports.julia)} ${result.error}`)

    // The reads above pass only if the read can fail, so name the port and the tag it could not place.
    // On a port the gate leaves alone: an unreleased port never reads its tag.
    result = invoke({ ...replies, [cxxTags]: tagged('v0.1.0-dev.3'), [vcpkg]: { status: 404, body: '404: Not Found' } })
    check('a tag whose marker no stage names is reported with its port and name',
      same(unread(result), ['cxx core: releaseMaturity: no release stage in "v0.1.0-dev.3"']), `${JSON.stringify(unread(result))} ${result.error}`)
    result = invoke({ ...replies, [julia]: tagged('v0.1.0-dev.3'), [general]: notInGeneral })
    check('an unreleased port never reads its tag, so one no stage names is not an error', same(unread(result), []), `${JSON.stringify(unread(result))} ${result.error}`)
    check('an incomplete result is not read as clean', unread({ ports: { go: seed.ports.go }, error: '' }).length === 1, 'a one-port registry read as clean')

    result = invoke({ ...replies, [core]: { body: feed('') }, [workspace]: { body: feed('') }, [general]: { status: 404, body: '404: Not Found' } })
    check('empty Gallery feeds and a missing General package are unpublished',
      result.ports.powershell?.status === 'unpublished' && result.ports.julia?.status === 'unpublished', result.error)

    for (const status of [403, 429, 500]) {
      result = invoke({ ...replies, [core]: { status, body: 'unavailable' }, [general]: { status, body: 'unavailable' } })
      check(`HTTP ${status} preserves committed entries for ports absent from the published baseline`,
        same(result.ports.powershell, seed.ports.powershell) && same(result.ports.julia, seed.ports.julia), result.error)
    }
    result = invoke({ ...replies, [core]: { body: '<html>temporary outage</html>' }, [general]: { body: 'temporary outage' } })
    check('malformed registry responses preserve the committed entries',
      same(result.ports.powershell, seed.ports.powershell) && same(result.ports.julia, seed.ports.julia), result.error)
    result = invoke({ ...replies, [core]: { body: feed('<entry>incomplete') } })
    check('an incomplete Gallery entry is not an empty package feed', same(result.ports.powershell, seed.ports.powershell), result.error)
    result = invoke({ ...replies, [workspace]: { status: 500, body: 'unavailable' } })
    check('a failed sibling package probe does not publish a partial PowerShell entry', same(result.ports.powershell, seed.ports.powershell), result.error)

    // Each registry lists 9.9.9, a version that is no release and, where it can withdraw one, a withdrawn 10.0.0. One bad
    // answer from any of them must leave the last known entry, so the good answers come first: they show that each probe
    // is reached.
    const absent = { status: 404, body: 'Not found' }
    const maven = (artifact) => `https://repo.maven.apache.org/maven2/io/github/libtmux/${artifact}/maven-metadata.xml`
    const nuget = (id) => `https://api.nuget.org/v3/registration5-gz-semver2/${id}/index.json`
    const answers = {
      py: { 'https://pypi.org/pypi/libtmux/json': { body: '{"releases":{"nightly":[],"9.9.9":[{"yanked":false}],"10.0.0":[{"yanked":true}]}}' } },
      ruby: { 'https://rubygems.org/api/v1/versions/libtmux.json': { body: '[{"number":"nightly"},{"number":"10.0.0","yanked_at":"2026-12-01"},{"number":"9.9.9","yanked_at":null}]' } },
      lua: { 'https://luarocks.org/manifests/tony': { body: 'repository = {\n   libtmux = {\n      ["scm-1"] = {\n      },\n      ["dev-1"] = {\n      },\n      ["9.9.9-1"] = {\n      }\n   }\n}\n' } },
      elixir: { [hex]: { body: '{"releases":[{"version":"nightly"},{"version":"10.0.0"},{"version":"9.9.9"}],"retirements":{"10.0.0":{"reason":"invalid"}}}' } },
      ts: { 'https://registry.npmjs.org/libtmux': { body: '{"versions":{"nightly":{},"9.9.9":{}}}' } },
      rs: { 'https://crates.io/api/v1/crates/libtmux': { body: '{"versions":[{"num":"nightly","yanked":false},{"num":"10.0.0","yanked":true},{"num":"9.9.9","yanked":false}]}' } },
      go: { 'https://proxy.golang.org/github.com/libtmux/libtmux-go/@v/list': { body: 'v0.0.0-20261201120000-0123456789ab\nv9.9.9\n' } },
      java: { [maven('libtmux')]: { body: '<versions><version>nightly</version><version>9.9.9</version></versions>' } },
      csharp: { [nuget('libtmux')]: { body: '{"items":[{"items":[{"catalogEntry":{"version":"nightly"}},{"catalogEntry":{"version":"9.9.8"}}]},{"@id":"https://api.nuget.org/page-2"}]}' } },
    }
    const companions = Object.fromEntries([
      'https://api.nuget.org/page-2',
      ...['libtmux-mcp', 'tmuxp'].map((name) => `https://pypi.org/pypi/${name}/json`),
      ...['async', 'mcp', 'workspace'].map((name) => `https://rubygems.org/api/v1/versions/libtmux-${name}.json`),
    ].map((url) => [url, absent]))
    companions['https://api.nuget.org/page-2'] = { body: '{"items":[{"catalogEntry":{"version":"9.9.9"}},{"catalogEntry":{"version":"10.0.0","listed":false}}]}' }
    const portOf = (slug) => PORTS.find((port) => port.slug === slug)
    const tagsUrl = (slug, more = '') => `https://api.github.com/repos/${portOf(slug).repo}/tags?per_page=100${more}`
    const answering = Object.assign({}, companions, ...Object.values(answers),
      ...Object.keys(answers).map((slug) => ({ [tagsUrl(slug)]: tagged('v9.9.9', 'v10.0.0') })), {
        // Rust tags every crate, so the library's tags are on the second page.
        [tagsUrl('rs')]: tagged(...Array.from({ length: 100 }, (_, i) => `workspace@v0.0.${i}`)),
        [tagsUrl('rs', '&page=2')]: tagged('libtmux@v9.9.9'),
      })
    result = invoke(answering)
    for (const slug of Object.keys(answers)) {
      check(`${slug} takes the newest release its registry has not withdrawn, with its tag`,
        result.ports[slug]?.release?.replace(/^v|-1$/g, '') === '9.9.9' && result.ports[slug]?.tag === `${portOf(slug).tagPrefix ?? ''}v9.9.9`,
        `${JSON.stringify(result.ports[slug])} ${result.error}`)
    }
    result = invoke({ ...answering, [tagsUrl('rs', '&page=2')]: { body: '{"message":"Bad credentials"}' } })
    check('a tag page that is not a list keeps the last known entry and warns', same(result.ports.rs, baseline.ports.rs)
      && /^::warning::rs: could not read release tags/m.test(result.notes), `${JSON.stringify(result.ports.rs)} ${result.error}${result.notes}`)
    // A port's own build renders the guides this revision commits for every port, so the other entries, and the names of
    // its own packages, are the committed ones whatever a newer revision has published.
    const others = (slug) => PORTS.every((port) => port.slug === slug || same(result.ports[port.slug], seed.ports[port.slug]))
    result = invoke(answering, '--port', 'rs')
    check('one port resolves alone and the rest keep their committed entries', result.ports.rs?.release === '9.9.9' && others('rs'), result.error)
    result = invoke({}, '--port', 'csharp')
    check('one port keeps its published entry through a failed probe', same(result.ports.csharp, baseline.ports.csharp) && others('csharp'), result.error)
    const { 'libtmux-async': renamed, ...kept } = seed.ports.ruby.packages
    writeFileSync(join(dir, 'published.json'), JSON.stringify({ ...baseline, ports: { ...baseline.ports,
      ruby: { ...published, packages: { ...kept, 'libtmux-renamed': renamed } }, rs: { ...published, packages: { libtmux: published } } } }))
    result = invoke({}, '--port', 'ruby')
    check('a package the published entry no longer has keeps its committed entry', result.ports.ruby?.version === '1.0.0'
      && same(result.ports.ruby.packages, seed.ports.ruby.packages), `${JSON.stringify(result.ports.ruby)} ${result.error}`)
    result = invoke({}, '--port', 'rs')
    check('packages the committed entry does not have are not taken from the published one', same(result.ports.rs, published), `${JSON.stringify(result.ports.rs)} ${result.error}`)
    writeFileSync(join(dir, 'published.json'), JSON.stringify(baseline))
    result = invoke(answering, '--port', 'ruby')
    check('a package its registry no longer has keeps its committed entry and warns', result.ports.ruby?.version === '9.9.9'
      && same(result.ports.ruby.packages['libtmux-async'], renamed) && /^::warning::ruby: .*libtmux-async/m.test(result.notes), `${JSON.stringify(result.ports.ruby)} ${result.error}`)
    result = invoke({ ...answering, 'https://registry.npmjs.org/libtmux': absent }, '--port', 'ts')
    check('a library its registry no longer has keeps its committed entry and warns', same(result.ports.ts, seed.ports.ts)
      && /^::warning::ts: .*the library/m.test(result.notes), `${JSON.stringify(result.ports.ts)} ${result.error}`)
    check('an unknown port is refused', /unknown port rust/.test(invoke(answering, '--port', 'rust').error), 'accepted')
    for (const [why, response] of [
      ...[403, 429, 500].map((status) => [`HTTP ${status}`, { status, body: 'unavailable' }]),
      ['an HTML page', { body: '<!doctype html><title>Back soon</title>' }],
      ['an empty body', { body: '' }],
      ['JSON without versions', { body: '{"error":"unavailable"}' }],
    ]) {
      const broken = Object.fromEntries(Object.values(answers).flatMap((replies) => Object.keys(replies)).map((url) => [url, response]))
      result = invoke({ ...answering, ...broken })
      const changed = Object.keys(answers).filter((slug) => !same(result.ports[slug], baseline.ports[slug]))
      const silent = Object.keys(answers).filter((slug) => !result.notes?.includes(`::warning::${slug}: probe failed`))
      check(`${why} from any registry preserves its published entry and warns`, changed.length === 0 && silent.length === 0, `${changed.map((slug) => `${slug}: ${JSON.stringify(result.ports[slug])}`).join('; ')} silent: ${silent} ${result.error}`)
    }

    const ocamlTags = 'https://api.github.com/repos/libtmux/libtmux-ocaml/tags?per_page=100'
    const opam = 'https://api.github.com/repos/ocaml/opam-repository/contents/packages/libtmux'
    const ocaml = { ...replies, [ocamlTags]: tagged('v0.1.0-alpha.1', 'v0.1.0') }
    writeFileSync(join(dir, 'published.json'), JSON.stringify(baseline))
    result = invoke({ ...ocaml, [opam]: { body: JSON.stringify([
      { type: 'dir', name: 'libtmux.dev' },
      { type: 'dir', name: 'libtmux.0.1.0-alpha.1' },
      { type: 'dir', name: 'libtmux.0.1.0' },
      { type: 'file', name: 'README.md' },
      { type: 'dir', name: 'another-package.9.0.0' },
    ]) } })
    const publishedOcaml = { status: 'release', version: '0.1.0', release: '0.1.0', tag: 'v0.1.0' }
    check('opam directory versions select the published release and its tag',
      same(result.ports.ocaml, publishedOcaml), `${JSON.stringify(result.ports.ocaml)} ${result.error}`)
    result = invoke({ ...ocaml, [opam]: { body: JSON.stringify([{ type: 'dir', name: 'libtmux.0.1.0-alpha.1' }]) } })
    check('opam does not treat an unpublished final tag as a registry release',
      same(result.ports.ocaml, { status: 'prerelease', version: '0.1.0-alpha.1', release: null, tag: 'v0.1.0-alpha.1' }), result.error)
    writeFileSync(join(dir, 'published.json'), JSON.stringify({ ...baseline, ports: { ...baseline.ports, ocaml: publishedOcaml } }))
    for (const [why, response] of [
      ['HTTP 403', { status: 403, body: 'unavailable' }],
      ['HTTP 404', { status: 404, body: 'not found' }],
      ['HTTP 500', { status: 500, body: 'unavailable' }],
      ['malformed data', { body: JSON.stringify([{ type: 'dir', name: 'libtmux.not-a-version' }]) }],
    ]) {
      result = invoke({ ...ocaml, [opam]: response })
      check(`opam ${why} preserves the last published entry`, same(result.ports.ocaml, publishedOcaml), result.error)
    }
    writeFileSync(join(dir, 'published.json'), JSON.stringify(baseline))
    result = invoke({ ...ocaml, [opam]: absent })
    check('a failed probe of a port without a release is no warning', /^note: ocaml: probe failed/m.test(result.notes), `${result.notes} ${result.error}`)
    result = invoke({}, '--offline')
    check('offline refresh fills missing ports and preserves published entries',
      Object.keys(result.ports).length === PORTS.length && same(result.ports.powershell, seed.ports.powershell)
      && same(result.ports.julia, seed.ports.julia) && same(result.ports.csharp, baseline.ports.csharp), result.error)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

if (failures) {
  console.error(`\ngen-registry.negative: ${failures} case(s) did not behave as required.`)
  process.exit(1)
}
console.log('gen-registry.negative: offline freshness and registry refresh controls pass')
