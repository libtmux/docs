/**
 * The shell and offline build install the library whose API was checked in.
 * A version build supplies its own library commit. Updating the extractor
 * alone must leave this source link and the Lake dependency unchanged.
 */
const integratedRevision = 'd2840568ec24ef714fd7a4e5058d354d8576b5fe'

/** An independently selected port must never move Lean's installation links. */
export function leanLibraryRevision(env: Record<string, string | undefined>): string {
  if (env.LIBTMUX_DOCS_PORT !== 'lean' || !env.LIBTMUX_DOCS_SOURCE_SHA) return integratedRevision
  const revision = env.LIBTMUX_DOCS_SOURCE_SHA
  if (!/^[a-f0-9]{40}$/.test(revision)) throw new Error('Expected a full Lean library SHA')
  return revision
}

export const LEAN_REVISION = leanLibraryRevision(process.env)
export const LEAN_EXPORTER = 'a4060d96db0f63305f4a473eba107e16739e8897'
