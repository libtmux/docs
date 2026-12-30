import { SITE_ROOT } from './src/lib/site-root.ts'
import { rehypeHeadingIds, unified } from '@astrojs/markdown-remark'
import mdx from '@astrojs/mdx'
import sitemap from '@astrojs/sitemap'
import tailwindcss from '@tailwindcss/vite'
import { createReadStream, existsSync, statSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { availableParallelism } from 'node:os'
import { fileURLToPath } from 'node:url'
import { defineConfig, fontProviders } from 'astro/config'
import { HEADING_LINK_AUTOLINK } from './src/lib/heading-link.ts'
import expressiveCode from 'astro-expressive-code'
import rehypeAutolinkHeadings from 'rehype-autolink-headings'
import { apiDb } from './src/integrations/api-db'
import { pagefind } from './src/integrations/pagefind'
import { markdownTwins } from './src/integrations/markdown-twins'
import { codeStylesheet } from './src/integrations/code-stylesheet'
import { externalLinks } from './src/integrations/external-links'
import { pageHeads } from './src/integrations/sitemap-heads'
import { remarkPortCode } from './src/plugins/remark-port-code.mjs'
import { rehypeSiteRoot } from './src/plugins/rehype-site-root.mjs'
import { rehypeCodeTabs } from './src/plugins/rehype-code-tabs.mjs'
import { danglingReport } from './src/integrations/dangling-report'
import { inventory } from './src/integrations/inventory'
import { rehypeApiLinks } from './src/plugins/rehype-api-links'
import { rehypeRowAnchors } from './src/plugins/rehype-row-anchors'
import { rehypeTmuxKeys } from './src/plugins/rehype-tmux-keys'
import { remarkDocumenterHeadings } from './src/plugins/remark-documenter-headings'
import { PORTS, portTree } from './src/lib/ports.ts'
import { MOVED_PAGES } from './src/lib/docs-paths.ts'
import { isLegacyTmuxManualPath } from './src/lib/tmux-manual-data.ts'

/**
 * Every build targets one version. CI supplies these; a bare `pnpm dev`
 * falls back to a root-mounted trunk build so the site is browsable with no
 * environment set at all.
 *
 *   LIBTMUX_DOCS_VERSION       'latest' | 'pr-123'
 *   LIBTMUX_DOCS_VERSION_KIND  'trunk' | 'pr'
 *   LIBTMUX_DOCS_BASE          override the URL base; defaults to '/'
 *   LIBTMUX_DOCS_SITE          origin, for canonical/sitemap absolute URLs
 */
const env = process.env
const base = env.LIBTMUX_DOCS_BASE ?? '/'
const site = env.LIBTMUX_DOCS_SITE ?? 'https://libtmux.org'
const versionKind = env.LIBTMUX_DOCS_VERSION_KIND ?? 'trunk'

/** A retired URL that now only redirects to the page's new home. */
const isMovedPage = (page: string): boolean => {
  const path = new URL(page).pathname.replace(/^\/+|\/+$/g, '')
  return MOVED_PAGES.some((moved) => moved.path === path)
}

/** `/home-landing/<port>/`: a block of the front page that its script fetches, not a page. */
const isHomeLandingBlock = (page: string): boolean => new URL(page).pathname.split('/').filter(Boolean)[0] === 'home-landing'

// Only the root shell build contributes a sitemap.
//
// A port's build renders a copy of the shared pages, which Seo.astro marks
// noindex, so its own sitemap is written from the finished tree instead.
// Not `base === '/'`: a preview's root build is mounted at `/pr-N/`.
const isRootBuild = !env.LIBTMUX_DOCS_PORT
const wantSitemap = isRootBuild && versionKind !== 'pr'

/*
 * The shell renders only some of a port's pages, and a port's publisher owns
 * the rest of its tree, so each port tree carries a sitemap of its own
 * (scripts/gen-port-sitemap.mjs) and the root's index names it.
 */
const portSitemaps = [...PORTS.map((port) => portTree(port.slug, 'latest')), ...(env.LIBTMUX_DOCS_PART === 'root' ? ['tmux/latest/'] : [])]
  .map((tree) => new URL(`${SITE_ROOT}/${tree}sitemap-0.xml`, site).href)
// A page's own head says whether it belongs in a sitemap; see src/lib/sitemap-heads.ts.
const heads = pageHeads(site, base)

const parallelPrerender = (() => {
  if (env.LIBTMUX_DOCS_PARALLEL_PRERENDER === 'false') return false
  const requested = Number(env.LIBTMUX_DOCS_PARALLEL_PRERENDER_WORKERS)
  if (Number.isInteger(requested) && requested > 0) return { workers: requested }
  return { workers: Math.min(Math.max(1, availableParallelism() - 1), 3) }
})()

export default defineConfig({
  site,
  base,
  output: 'static',
  // Trailing slashes keep the CloudFront directory-index function simple:
  // one rule, every URL ends in '/', no per-generator special cases.
  trailingSlash: 'always',
  build: {
    format: 'directory',
    // tmux's tree is published apart from the root's, so its assets are inside it.
    ...(env.LIBTMUX_DOCS_PART === 'tmux' ? { assets: 'tmux/_astro' } : {}),
    concurrency: Number(env.LIBTMUX_DOCS_BUILD_CONCURRENCY) || 4,
  },
  experimental: {
    parallelPrerender,
  },

  integrations: [
    inventory(),
    danglingReport(),
    // Before everything: pages query the projection from `getStaticPaths`,
    // which runs before any build hook.
    apiDb(),
    expressiveCode(),
    mdx(),
    ...(wantSitemap
      ? [
          heads.integration,
          sitemap({
            customSitemaps: portSitemaps,
            filter: (page) =>
              heads.listed(page) && !page.includes('/pr-') && !page.includes('/demo')  &&
              !isMovedPage(page) && !isHomeLandingBlock(page) &&
              !isLegacyTmuxManualPath(new URL(page).pathname) &&
              !/\/tmux\/(?!latest\/)[^/]+\/(?:manual|reference|catalog)\//.test(new URL(page).pathname),
          }),
        ]
      : []),
    markdownTwins(),
    codeStylesheet(),
    externalLinks(),
    pagefind(),
  ],

  fonts: [
    {
      name: 'IBM Plex Sans',
      cssVariable: '--font-ibm-plex-sans',
      provider: fontProviders.local(),
      fallbacks: ['ui-sans-serif', 'system-ui', 'sans-serif', 'Apple Color Emoji', 'Segoe UI Emoji'],
      optimizedFallbacks: true,
      options: {
        // The same twenty faces gp-sphinx serves: five weights of each family,
        // upright and italic.
        //
        // Six were declared — one weight of the monospace, no italic at all —
        // so a signature name at weight 700 and a parameter name in italic
        // were both synthesised by the browser from the 400 upright. Synthetic
        // bold smears a monospace face and synthetic oblique shears it, which
        // is what "the fonts look blurred" was.
        //
        // `display: block`, also matching. A reference is read rather than
        // skimmed, and a repaint that reflows every signature mid-read costs
        // more than the few hundred milliseconds swapping saves.
        // Spelled out rather than mapped: the fonts API types `variants` as a
        // non-empty tuple, and .map() widens to a plain array.
        variants: [
          {
            src: ['node_modules/@fontsource/ibm-plex-sans/files/ibm-plex-sans-latin-300-normal.woff2'],
            weight: 300,
            style: 'normal' as const,
            display: 'block' as const,
          },
          {
            src: ['node_modules/@fontsource/ibm-plex-sans/files/ibm-plex-sans-latin-300-italic.woff2'],
            weight: 300,
            style: 'italic' as const,
            display: 'block' as const,
          },
          {
            src: ['node_modules/@fontsource/ibm-plex-sans/files/ibm-plex-sans-latin-400-normal.woff2'],
            weight: 400,
            style: 'normal' as const,
            display: 'block' as const,
          },
          {
            src: ['node_modules/@fontsource/ibm-plex-sans/files/ibm-plex-sans-latin-400-italic.woff2'],
            weight: 400,
            style: 'italic' as const,
            display: 'block' as const,
          },
          {
            src: ['node_modules/@fontsource/ibm-plex-sans/files/ibm-plex-sans-latin-500-normal.woff2'],
            weight: 500,
            style: 'normal' as const,
            display: 'block' as const,
          },
          {
            src: ['node_modules/@fontsource/ibm-plex-sans/files/ibm-plex-sans-latin-500-italic.woff2'],
            weight: 500,
            style: 'italic' as const,
            display: 'block' as const,
          },
          {
            src: ['node_modules/@fontsource/ibm-plex-sans/files/ibm-plex-sans-latin-600-normal.woff2'],
            weight: 600,
            style: 'normal' as const,
            display: 'block' as const,
          },
          {
            src: ['node_modules/@fontsource/ibm-plex-sans/files/ibm-plex-sans-latin-600-italic.woff2'],
            weight: 600,
            style: 'italic' as const,
            display: 'block' as const,
          },
          {
            src: ['node_modules/@fontsource/ibm-plex-sans/files/ibm-plex-sans-latin-700-normal.woff2'],
            weight: 700,
            style: 'normal' as const,
            display: 'block' as const,
          },
          {
            src: ['node_modules/@fontsource/ibm-plex-sans/files/ibm-plex-sans-latin-700-italic.woff2'],
            weight: 700,
            style: 'italic' as const,
            display: 'block' as const,
          },
        ] as const,
      },
    },
    {
      name: 'IBM Plex Mono',
      cssVariable: '--font-ibm-plex-mono',
      provider: fontProviders.local(),
      fallbacks: ['ui-monospace', 'SFMono-Regular', 'Menlo', 'monospace'],
      optimizedFallbacks: true,
      options: {
        variants: [
          {
            src: ['node_modules/@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-300-normal.woff2'],
            weight: 300,
            style: 'normal' as const,
            display: 'block' as const,
          },
          {
            src: ['node_modules/@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-300-italic.woff2'],
            weight: 300,
            style: 'italic' as const,
            display: 'block' as const,
          },
          {
            src: ['node_modules/@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-400-normal.woff2'],
            weight: 400,
            style: 'normal' as const,
            display: 'block' as const,
          },
          {
            src: ['node_modules/@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-400-italic.woff2'],
            weight: 400,
            style: 'italic' as const,
            display: 'block' as const,
          },
          {
            src: ['node_modules/@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-500-normal.woff2'],
            weight: 500,
            style: 'normal' as const,
            display: 'block' as const,
          },
          {
            src: ['node_modules/@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-500-italic.woff2'],
            weight: 500,
            style: 'italic' as const,
            display: 'block' as const,
          },
          {
            src: ['node_modules/@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-600-normal.woff2'],
            weight: 600,
            style: 'normal' as const,
            display: 'block' as const,
          },
          {
            src: ['node_modules/@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-600-italic.woff2'],
            weight: 600,
            style: 'italic' as const,
            display: 'block' as const,
          },
          {
            src: ['node_modules/@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-700-normal.woff2'],
            weight: 700,
            style: 'normal' as const,
            display: 'block' as const,
          },
          {
            src: ['node_modules/@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-700-italic.woff2'],
            weight: 700,
            style: 'italic' as const,
            display: 'block' as const,
          },
        ] as const,
      },
    },
  ],

  markdown: {
    // Astro 7 defaults Markdown to the native Sätteri engine, which runs no
    // remark/rehype plugins. unified() opts back into the remark pipeline so
    // heading IDs and anchor links keep working.
    processor: unified({
      // Runs before expressive-code's own transform, so a fence dropped here
      // is never highlighted or emitted at all.
      remarkPlugins: [remarkPortCode, remarkDocumenterHeadings],
      rehypePlugins: [
        rehypeHeadingIds,
        rehypeSiteRoot,
        // Before expressive-code, like everything in this processor — so the
        // fences are still plain `pre > code.language-*`. Wrapping them here
        // is what lets expressive-code render inside the panels.
        rehypeCodeTabs,
        // Before the API linker, so a key such as `C-c` is never read as a reference.
        rehypeTmuxKeys,
        // After the tab grouping, before the autolinker: the tables it reads
        // are untouched by both, and running last keeps its <a> wrappers out
        // of the heading-anchor pass.
        rehypeApiLinks,
        rehypeRowAnchors,
        [
          rehypeAutolinkHeadings,
          HEADING_LINK_AUTOLINK,
        ],
      ],
    }),
  },

  // Mutable HTML revalidates on navigation, so speculative fetches add work.
  prefetch: false,
  compressHTML: true,
  server: { port: 4321 },

  vite: {
    // Generated catalogs need only their default export.
    json: { stringify: true, namedExports: false },
    // Required module execution must have an observable load/error outcome.
    build: { assetsInlineLimit: 0 },
    resolve: { tsconfigPaths: false, noExternal: ['@tailwindcss/typography'] },
    plugins: [tailwindcss() as never, {
      name: 'libtmux-shared-assets-dev',
      apply: 'serve',
      enforce: 'post',
      configureServer(server) {
        // Port builds use a nested base, while their shell assets belong to
        // the published root. Serve the same public files at that root in dev.
        const root = (env.LIBTMUX_DOCS_ROOT ?? '/').replace(/\/+$/, '')
        if (base.replace(/\/+$/, '') === root) return
        const serve = (request: IncomingMessage, response: ServerResponse, next: () => void) => {
          const pathname = new URL(request.url ?? '/', 'http://localhost').pathname
          if (!pathname.startsWith(`${root}/`)) return next()
          const asset = pathname.slice(root.length + 1)
          if (!/^(?:brand\/|_shell\/|versions\.json$)/.test(asset) || asset.includes('..')) return next()
          const file = fileURLToPath(new URL(`./public/${asset}`, import.meta.url))
          if (!existsSync(file) || !statSync(file).isFile()) return next()
          const contentType = asset.endsWith('.svg') ? 'image/svg+xml' : asset.endsWith('.css') ? 'text/css'
            : asset.endsWith('.js') ? 'text/javascript' : 'application/json'
          response.setHeader('Content-Type', contentType)
          createReadStream(file).pipe(response)
        }
        // Astro puts its own check for the base first once every plugin is set up, and that answers 404 outside the base.
        return () => { server.middlewares.stack.unshift({ route: '', handle: serve }) }
      },
    }],
  },
})
