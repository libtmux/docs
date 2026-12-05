import TABLE from '../data/core-capabilities.json'
import SOURCES from '../data/example-sources.json'
import { API_MODELS } from './api-models'
import { CAPABILITIES, portCapabilities, type CapabilityTable } from './core-capabilities'
import type { CachedSource } from './port-landing'
import { QUICKSTARTS } from './quickstarts'

/** Which Core programs and CI source links the reader sees for this library revision. */
export function coreShowcase(port: string, table: CapabilityTable = TABLE as CapabilityTable) {
  const revision = API_MODELS[port]?.revision
  const programs = portCapabilities(port, table, SOURCES as Record<string, CachedSource>, revision)
  const home = QUICKSTARTS[port]?.complete
  const capability = CAPABILITIES.find((item) => item.id === (home?.capability ?? 'typed-graph'))
  if (!capability) throw new Error(`CoreShowcase: ${port} names an unknown quickstart capability`)

  // A program verified at this revision can replace a quickstart for an older library.
  const pin = table[port]?.[capability.id]?.revision
  const quickstart = pin && pin === revision && pin !== (home?.libraryRevision ?? home?.sourceRevision) ? undefined : home
  return { quickstart, capability, programs: quickstart ? programs.filter((item) => item.id !== capability.id) : programs }
}
