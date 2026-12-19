import { readFileSync, realpathSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import type { AstroIntegration } from 'astro'

/**
 * Build from package registry state resolved outside the checkout.
 *
 * A port publish resolves `registry.json` against the live registries
 * (`scripts/resolve-registry.sh`) and names the result in
 * `LIBTMUX_DOCS_REGISTRY`. Writing it over the committed file would leave the
 * docs checkout dirty, which the publisher refuses, so every module that
 * imports `src/data/registry.json` reads the resolved file instead.
 */
export function releaseStatePlugin(committed: string, resolved: string) {
  return {
    name: 'libtmux:release-state',
    enforce: 'pre' as const,
    load(id: string) {
      // Vite's JSON transform still turns the text into a module.
      return id.split('?')[0] === committed ? readFileSync(resolved, 'utf8') : undefined
    },
  }
}

export function releaseState(resolved = process.env.LIBTMUX_DOCS_REGISTRY): AstroIntegration {
  return {
    name: 'libtmux:release-state',
    hooks: {
      'astro:config:setup': ({ config, logger, updateConfig }) => {
        if (!resolved) return
        logger.info(`package registry state from ${resolved}`)
        // Vite names a module by its real path.
        const committed = realpathSync(fileURLToPath(new URL('data/registry.json', config.srcDir)))
        updateConfig({ vite: { plugins: [releaseStatePlugin(committed, resolved)] } })
      },
    },
  }
}
