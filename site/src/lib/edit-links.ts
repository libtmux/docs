import owners from '../data/ports.json' with { type: 'json' }
import { PORT_BY_SLUG } from './ports.ts'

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

/**
 * The file a page is written in. A port's pages are in its own repository, under `docs/pages/`, with a folder for each
 * port where the repository holds several. `scripts/port-docs.mjs` puts them where the site reads them.
 */
export function pageFile(filePath: string): { repo: string, ref: string, path: string } {
  const [, slug, page] = /(?:^|\/)content\/docs\/ports\/([^/]+)\/(.+)$/.exec(filePath) ?? []
  const repo = (owners as Record<string, string>)[slug]
  if (!repo) return { repo: CONTRIBUTE_REPO, ref: CONTRIBUTE_BRANCH, path: repoPath(filePath) }
  const several = Object.values(owners).filter((owner) => owner === repo).length > 1
  return { repo, ref: PORT_BY_SLUG[slug]?.defaultBranch ?? 'master', path: `docs/pages/${several ? `${slug}/` : ''}${page}` }
}

/** GitHub's editor on one page's source file. */
export function editLink(filePath: string): string {
  const { repo, ref, path } = pageFile(filePath)
  return `https://github.com/${repo}/edit/${ref}/${path}`
}
