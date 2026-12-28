import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { PORTS } from '../src/lib/ports'
import { SITE_BUILT, ASSEMBLY_ROOT } from './site-root'

/** The assembled tree holds no version folder and no scratch. */
describe.skipIf(!SITE_BUILT)('assembled tree', () => {
  it('gives a port one tree, with no folder for a release or a channel', () => {
    for (const { slug } of PORTS) {
      if (!existsSync(join(ASSEMBLY_ROOT, slug))) continue
      expect(readdirSync(join(ASSEMBLY_ROOT, slug)).filter((n) => /^(?:latest|next|v?\d+(?:\.\d.*)?)$/.test(n)), slug).toEqual([])
    }
  })

  it('leaves no build scratch inside the published tree', () => {
    const stray = readdirSync(ASSEMBLY_ROOT).filter((n) => /\.tmp$|^\.build-|~$/.test(n) && n !== '.build-logs')
    expect(stray, 'scratch left in the output tree').toEqual([])
  })
})
