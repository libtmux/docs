import { createHash } from 'node:crypto'

const digest = (text) => createHash('sha256').update(text).digest('hex')
const same = (left, right) => JSON.stringify([...left].sort()) === JSON.stringify([...right].sort())
const COMMIT = /^(?:[a-f\d]{40}|[a-f\d]{64})$/
const EFFECT = /^(?:IO|STM|MonadIO)$/
const NAME = /[A-Za-z_][\w']*(?:\.[A-Za-z_][\w']*)*/g

/**
 * Whether Haddock signatures name IO, STM or MonadIO as a type. A `MonadIO m => m ()` result runs in IO as surely
 * as an `IO ()` one. Haddock links each type it resolves: a dependency's by its `#t:` anchor, and the library's
 * own by its model id, which reaches one of them only as a `type` synonym.
 * Unlinked text counts whole, possibly qualified names. So `IORef`, or a library type `PIO`, is another type
 * unless `PIO` is a synonym for one of them.
 */
function namesEffect(signatures, declared) {
  return signatures.some((signature) => signature.nativeSpans.some((span) => {
    if (span.declaration || span.keyword) return false
    if (span.target) {
      const synonym = declared.get(span.target)?.signatures
      return /^type\s/.test(synonym?.[0]?.raw ?? '') && namesEffect(synonym, declared)
    }
    if (span.href) return EFFECT.test(/#t:(.+)$/.exec(span.href)?.[1] ?? '')
    return (span.text.match(NAME) ?? []).some((name) => EFFECT.test(name.split('.').at(-1)))
  }))
}

/**
 * Exclude what a package says about itself (`homepage`, `description`), its
 * packaging file lists (`extra-doc-files`, `extra-source-files`) and the
 * compilers a release was tried with (`tested-with`) from byte qualification
 * so prose, CI and doc-asset edits in `.cabal` do not look like native code
 * changes, while keeping all compiled stanzas covered.
 */
export function qualifiedSourceBytes(path, text) {
  if (!path.endsWith('.cabal') || typeof text !== 'string') return text
  const lines = text.split(/\r?\n/)
  const kept = []
  for (let i = 0; i < lines.length; i++) {
    if (/^(?:homepage|description|extra-(?:doc|source)-files|tested-with)\s*:/i.test(lines[i])) {
      while (i + 1 < lines.length && (/^[ \t]/.test(lines[i + 1])
        || (lines[i + 1] === '' && i + 2 < lines.length && /^[ \t]/.test(lines[i + 2])))) {
        i++
      }
      continue
    }
    kept.push(lines[i])
  }
  return kept.join('\n')
}

/**
 * The reviewed digests for the toolchain a source pins. A rebuild is the profile's own library code under another
 * reviewed toolchain, so it has its own pin and model and shares every other digest.
 */
function digestsFor(profile, pins) {
  const rebuild = profile.rebuilds?.find((item) => item.toolVersionsSha256 === pins)
  if (!rebuild) return profile
  return { ...profile, revision: rebuild.revision, files: { ...profile.files, '.tool-versions': pins }, modelSha256: rebuild.modelSha256 }
}

/**
 * A reviewed queued transport needs exact source and public-symbol coverage, not guessed call flow.
 *
 * The profile names the commit it was reviewed at. The scan reads the inventory and every file at the model's
 * commit, so another commit qualifies only when those bytes match their digests and the model equals the reviewed
 * one once its own commit id reads as the reviewed id.
 */
export function qualifyNativeHaskell({ model, symbols, inventory, readSource, profile: reviewed, claims }) {
  const fail = (reason) => { throw new Error(`Native Haskell usage qualification: ${reason}`) }
  const profile = digestsFor(reviewed, digest(readSource('.tool-versions') ?? ''))
  if (profile.schemaVersion !== 1 || profile.repository !== model.repo || !COMMIT.test(profile.revision) || !COMMIT.test(model.revision)) fail('repository differs from its reviewed profile, or a revision is not a full commit id')
  const inputs = inventory.filter((path) => /^(?:src|internal|cbits)\//.test(path)
    || /^(?:\.tool-versions|cabal\.project|[^/]+\.cabal)$/.test(path))
  if (!profile.files || !same(Object.keys(profile.files), inputs)) fail('source inventory differs from its reviewed profile')
  for (const [path, expected] of Object.entries(profile.files)) {
    const text = readSource(path)
    if (typeof text !== 'string' || !/^[a-f\d]{64}$/.test(expected) || digest(qualifiedSourceBytes(path, text)) !== expected) fail(`source bytes changed in ${path}`)
  }
  const modelShape = { symbols: model.symbols, sources: model.sources, exportGroups: model.exportGroups,
    build: model.nativeProvenance?.exporter?.build }
  // The exporter cites the selected commit in `revision` fields and source links. Under another commit, any citation of
  // the reviewed id is stale, and every citation of the model's own id stands for the reviewed one.
  const shown = JSON.stringify(modelShape)
  const moved = model.revision !== profile.revision
  if ((moved && shown.includes(profile.revision)) || digest(moved ? shown.replaceAll(model.revision, profile.revision) : shown) !== profile.modelSha256) fail('public model or native build metadata differs from the profile')
  if (digest(JSON.stringify(claims)) !== profile.claimsSha256) fail('reviewed claims differ from the profile')
  const kinds = new Set(['sends', 'caller-io', 'pure', 'local-recovery', 'local-observation', 'value'])
  const classified = new Map()
  for (const group of profile.classifications ?? []) {
    if (!kinds.has(group.kind) || !group.why?.trim() || !Array.isArray(group.symbols) || !group.symbols.length) fail('invalid public classification')
    for (const symbol of group.symbols) {
      if (typeof symbol !== 'string' || classified.has(symbol)) fail(`duplicate or invalid public classification: ${symbol}`)
      classified.set(symbol, group.kind)
    }
  }
  if (!same(classified.keys(), symbols.map((symbol) => symbol.id))) fail('public classification is incomplete or stale')
  // A pure symbol computes a value and a value symbol constructs or projects one, so neither names IO, STM or
  // MonadIO. A constructor or field typed with one holds an action, which needs its own review of whose IO it runs.
  const declared = new Map(model.symbols.map((symbol) => [symbol.id, symbol]))
  for (const [symbol, kind] of classified) {
    if (kind !== 'pure' && kind !== 'value') continue
    const signatures = declared.get(symbol)?.signatures
    if (!signatures?.length || !signatures.every((signature) => Array.isArray(signature.nativeSpans)) || namesEffect(signatures, declared)) {
      fail(`${symbol} is classified ${kind}, but its native signature is missing or names IO, STM or MonadIO`)
    }
  }
  if (!same(new Set(claims.map((claim) => claim.symbol)), [...classified].filter(([, kind]) => kind === 'sends').map(([symbol]) => symbol))) fail('claims and sending classifications disagree')
  return profile.files
}
