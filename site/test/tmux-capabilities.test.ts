import { describe, expect, it } from 'vitest'
import { capabilityPorts, commandRows, mapRows, portColumns, portRows, recordingPorts, releaseGroups, unrecordedPorts, workaroundMapRows } from '../src/lib/tmux-capabilities'
import { acrossPorts, requirement } from '../src/lib/tmux-capability-cells'
import { PORT_BY_SLUG } from '../src/lib/ports'

describe('release phrases', () => {
  it('words a floor, an exception and a defective release', () => {
    expect(requirement({ since: '3.7' })).toBe('3.7 and later')
    expect(requirement({ since: '3.3a', except: ['3.4'] })).toBe('3.3a and later, not 3.4')
    expect(requirement({ releases: ['3.3a', '3.4'] })).toBe('Workaround for 3.3a, 3.4')
  })

  it('names the ports only where they disagree', () => {
    const name = (port: string) => port.toUpperCase()
    expect(acrossPorts([['go', 'A'], ['rs', 'A']], name)).toBe('A')
    expect(acrossPorts([['go', 'A'], ['rs', 'B'], ['ts', 'B']], name)).toBe('A (GO); B (RS, TS)')
  })
})

describe('the tables computed from the ports manifests', () => {
  it('draws every cell of a port from its columns, from the floor up', () => {
    for (const port of capabilityPorts()) {
      const columns = releaseGroups(port)
      const { capabilities, workarounds } = portRows(port)
      for (const row of [...capabilities, ...workarounds]) expect(row.cells, `${port} ${row.anchor}`).toHaveLength(columns.length)
    }
  })

  it('merges neighbouring releases only where no cell changes between them', () => {
    const port = recordingPorts()[0]
    const { capabilities, workarounds } = portRows(port)
    const rows = [...capabilities, ...workarounds]
    const columns = releaseGroups(port)
    for (let i = 1; i < columns.length; i++) {
      expect(rows.some((row) => row.cells[i].state !== row.cells[i - 1].state), `${columns[i - 1].label} and ${columns[i].label}`).toBe(true)
    }
  })

  it('compares ports in one column each, for the ports that record something', () => {
    const columns = portColumns()
    expect(columns.map((column) => column.key)).toEqual(recordingPorts())
    for (const row of mapRows()) expect(row.cells).toHaveLength(columns.length)
  })

  it('marks a workaround on the map as its port page does', () => {
    const states = (rows: { cells: { state: string }[] }[]) => new Set(rows.flatMap((row) => row.cells.map((cell) => cell.state)))
    const onPorts = states(recordingPorts().flatMap((port) => portRows(port).workarounds))
    for (const state of states(workaroundMapRows())) expect(state === 'absent' || onPorts.has(state), state).toBe(true)
  })

  it('lists a command only where a port names it', () => {
    for (const row of commandRows('select-layout')) expect(row.commands.map((command) => command.command)).toContain('select-layout')
    expect(commandRows('no-such-command')).toEqual([])
  })

  it('leaves out wrapper libraries and ports with a manifest of their own that is not documented', () => {
    const missing = unrecordedPorts()
    expect(missing).not.toContain('scala')
    for (const slug of missing) expect(PORT_BY_SLUG[slug].parentLibrary, slug).toBeUndefined()
    expect(missing.filter((slug) => capabilityPorts().includes(slug))).toEqual([])
  })
})
