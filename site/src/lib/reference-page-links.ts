import { CONCEPTS } from '@libtmux/api-model/reference'
import { referenceAlternatives, type ConceptLinks } from './api-models'
import { PORTS, referenceUrl } from './ports'
import { defaultVersionFor } from './versions'

/** Verified concept relationships, also published for external shells. */
export function referencePageLinks() {
  // Limit reuse to this render. Another tree can have different version roots.
  const resolved: ConceptLinks = new Map()
  const symbols: Record<string, Record<string, { port: string; href: string; label: string; kind?: string; note?: string }[]>> = {}
  for (const concept of Object.values(CONCEPTS)) {
    for (const [port, publicId] of Object.entries(concept.symbols).flatMap(([port, publicId]) =>
      [publicId, ...(concept.variants?.[port] ?? [])].map((id) => [port, id] as const))) {
      const entries = referenceAlternatives(port, publicId, resolved).flatMap((alternative) =>
        alternative.ports.flatMap((entry) => entry.href
          ? [{ port: entry.port, href: entry.href, label: alternative.label, kind: entry.kind, note: entry.note }]
          : []),
      )
      ;(symbols[port] ??= {})[publicId] = entries
    }
  }
  return {
    schema: 1,
    indexes: Object.fromEntries(PORTS.map((port) => [port.slug, referenceUrl(port, defaultVersionFor(port.slug))])),
    symbols,
  }
}
