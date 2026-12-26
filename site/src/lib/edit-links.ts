/** The repository a reader edits: the canonical origin, not this checkout's push remote. */
export const CONTRIBUTE_REPO = 'libtmux/docs'
export const CONTRIBUTE_BRANCH = 'main'

/**
 * The source file's path from the repository root.
 *
 * `entry.filePath` is relative to the Astro project, which is `site/`, while
 * GitHub wants the path from the repository root.
 */
export function repoPath(filePath: string): string {
  const clean = filePath.replace(/^\/+/, '')
  return clean.startsWith('site/') ? clean : `site/${clean}`
}

/** GitHub's editor on one page's source file. */
export function editLink(filePath: string): string {
  return `https://github.com/${CONTRIBUTE_REPO}/edit/${CONTRIBUTE_BRANCH}/${repoPath(filePath)}`
}
