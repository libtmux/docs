/**
 * The shell and offline build install the library whose API was checked in.
 * A version build supplies its own library commit. Updating the extractor
 * alone must leave this source link and the Lake dependency unchanged.
 */
const integratedRevision = 'c0a4b1896476a9bf4becb54b03c7b556f8fe6218'

/** An independently selected port must never move Lean's installation links. */
export function leanLibraryRevision(env: Record<string, string | undefined>): string {
  if (env.LIBTMUX_DOCS_PORT !== 'lean' || !env.LIBTMUX_DOCS_SOURCE_SHA) return integratedRevision
  const revision = env.LIBTMUX_DOCS_SOURCE_SHA
  if (!/^[a-f0-9]{40}$/.test(revision)) throw new Error('Expected a full Lean library SHA')
  return revision
}

export const LEAN_REVISION = leanLibraryRevision(process.env)
export const LEAN_EXPORTER = 'bcf04858f8422897f78ef8bc6a3385f2922b4937'
