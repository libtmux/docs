/*
 * Where a port's built references are.
 *
 * The core library answers under `<port>/reference/`, and the Workspace Manager
 * and MCP server under `<port>/<product>/reference/`. One module, because five
 * checks ask the same question and the answer has moved before.
 */
import { existsSync } from 'node:fs'
import { join } from 'node:path'

/** Product sections carrying a reference of their own. */
export const PRODUCT_SECTIONS = ['workspace', 'mcp']

/**
 * A port's reference directories: its core tree, and each product's beside it.
 *
 * `products` is off by default because most checks measure the core library;
 * the ones that cover the whole estate ask for it.
 */
export function referenceDirs(site, port, { products = false } = {}) {
  return ['reference', ...(products ? PRODUCT_SECTIONS.map((product) => `${product}/reference`) : [])]
    .map((path) => join(site, port, path)).filter((path) => existsSync(path))
}
