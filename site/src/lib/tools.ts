/**
 * Tools that install tmux. Each has a site of its own at the root, beside
 * tmux's: `/mise-tmux/`, `/setup-tmux/`.
 *
 * The pages are Markdown in `src/content/docs/<slug>/`. Everything else the
 * site says about a tool comes from its entry here.
 */
import type { RootProject } from './branding.ts'

export interface Tool extends RootProject {
  /** What the tool is, under its name in the documentation picker. */
  summary: string
  /** What a reader may type into the port picker instead of the name. */
  keywords: string
}

const author = { name: 'Tony Narlock', url: 'https://tony.sh/' }

export const TOOLS: readonly Tool[] = [
  {
    slug: 'mise-tmux',
    name: 'mise-tmux',
    repo: 'libtmux/mise-tmux',
    artwork: '/brand/tools/mise-tmux/icon.svg',
    summary: 'mise plugin that installs tmux',
    description: 'A mise plugin that installs tmux: pin a release in mise.toml, or build a git ref, a patch or a local checkout.',
    keywords: 'plugin install tmux versions mise.toml',
    programmingLanguage: 'Lua',
    author,
  },
  {
    slug: 'setup-tmux',
    name: 'setup-tmux',
    repo: 'libtmux/setup-tmux',
    artwork: '/brand/tools/setup-tmux/icon.svg',
    summary: 'GitHub Action that installs tmux',
    description: 'A GitHub Action that installs and caches tmux on Linux and macOS runners, at a release, a git ref or the version in mise.toml.',
    keywords: 'github actions action ci workflow install tmux versions',
    programmingLanguage: 'Python',
    author,
  },
]

/** The tool whose site a root path is in: `mise-tmux/options` is mise-tmux's. */
export function toolOf(path: string): Tool | undefined {
  const [first] = path.split('/').filter(Boolean)
  return TOOLS.find(({ slug }) => slug === first)
}
