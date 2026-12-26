import { portTree } from './ports.ts'
import { withRoot } from './site-root.ts'

/** The tmux release belongs to its manual, catalog and C source reference. */
export function tmuxInventoryVersion(pagePath: string): string | undefined {
  return /^tmux\/(latest|\d[^/]*)\/(?:manual|catalog|reference)(?:\/|$)/.exec(pagePath)?.[1]
}

/** Inventory scope follows the page's port/version, independently of LLM subtrees. */
export function inventoryLinks(port?: string, version?: string, pagePath = '') {
  const tmuxVersion = tmuxInventoryVersion(pagePath)
  const scoped = port && version ? `/${portTree(port, version)}objects.inv`
    : /^tmux(?:\/|$)/.test(pagePath) ? `/tmux/${tmuxVersion ? `${tmuxVersion}/` : ''}objects.inv` : undefined
  return {
    scoped: scoped ? withRoot(scoped) : undefined,
    full: withRoot('/objects-full.inv'),
    help: withRoot('/meta/intersphinx/'),
  }
}
