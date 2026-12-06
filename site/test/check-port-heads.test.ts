import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { matrix } from '../../scripts/check-port-heads.mjs'
import { PORTS } from '../src/lib/ports.ts'

describe('port-heads matrix', () => {
  type Leg = { port: string; repo: string; ref: string; members: string }
  const head = () => 'f'.repeat(40)
  const legs = [...matrix(head).include, ...matrix(head, { own: true }).include] as Leg[]

  it('covers every port, wrappers with their parent and python included', () => {
    expect(legs.flatMap((leg) => leg.members.split(' ')).sort()).toEqual(PORTS.map((port) => port.slug).sort())
    expect(legs.find((leg) => leg.port === 'java')?.members).toBe('java clojure kotlin scala')
    expect(legs.find((leg) => leg.port === 'py')).toBeTruthy()
  })

  it('sends lua and ruby, whose repositories build their own docs, to the own-workflow job only', () => {
    expect(matrix(head, { own: true }).include.map((leg: Leg) => leg.port)).toEqual(['ruby', 'lua'])
    expect(matrix(head).include.map((leg: Leg) => leg.port)).not.toContain('lua')
  })

  it('names each leg by the repository the port builds from', () => {
    for (const leg of legs) expect(PORTS.find((port) => port.slug === leg.port)?.repo).toBe(leg.repo)
  })

  it('resolves only the selected shared family, including its wrappers', () => {
    const lookups: string[] = []
    const resolve = (repo: string) => {
      lookups.push(repo)
      return head()
    }

    expect(matrix(resolve, { family: 'java' }).include).toEqual([
      { port: 'java', repo: 'libtmux/libtmux-java', ref: head(), members: 'java clojure kotlin scala' },
    ])
    expect(matrix(resolve, { family: 'java', own: true }).include).toEqual([])
    expect(lookups).toEqual(['libtmux/libtmux-java'])
  })

  it('resolves only the selected family with a native exporter', () => {
    const lookups: string[] = []
    const resolve = (repo: string) => {
      lookups.push(repo)
      return head()
    }

    expect(matrix(resolve, { family: 'lua' }).include).toEqual([])
    expect(matrix(resolve, { family: 'lua', own: true }).include).toEqual([
      { port: 'lua', repo: 'libtmux/libtmux-lua', ref: head(), members: 'lua' },
    ])
    expect(lookups).toEqual(['libtmux/libtmux-lua'])
  })

  it.each(['kotlin', 'unknown', 'lua,java', '', 'constructor'])('refuses family %j before resolving heads', (family) => {
    const lookups: string[] = []
    const resolve = (repo: string) => {
      lookups.push(repo)
      return head()
    }

    expect(() => matrix(resolve, { family })).toThrow('unknown port-heads family')
    expect(lookups).toEqual([])
  })

  it('uses the default family selection when explicitly asked for all', () => {
    for (const own of [false, true]) {
      expect(matrix(head, { family: 'all', own })).toEqual(matrix(head, { own }))
    }
  })
})

describe('port-heads workflow', () => {
  const workflow = readFileSync(new URL('../../.github/workflows/port-heads.yml', import.meta.url), 'utf8')

  it('defaults manual and scheduled runs to all and forwards a named manual family', () => {
    expect(workflow).toMatch(/workflow_dispatch:\n    inputs:\n      family:\n(?: {8}[^\n]+\n)* {8}default: all/)
    expect(workflow).toContain(`FAMILY: \${{ github.event_name == 'schedule' && 'all' || inputs.family }}`)
    expect(workflow).toContain('run: node scripts/check-port-heads.mjs matrix "$FAMILY"')
  })

  it('skips the build job whose matrix has no rows', () => {
    expect(workflow).toMatch(/  build:\n    needs: matrix\n    if: .*fromJSON\(needs\.matrix\.outputs\.matrix\)\.include\[0\] != null/)
    expect(workflow).toMatch(/  native:\n    needs: matrix\n    if: .*fromJSON\(needs\.matrix\.outputs\.own\)\.include\[0\] != null/)
  })
})
