import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { PORTS } from '../src/lib/ports'
import { SITE_BUILT, BUCKET_ROOT, ASSEMBLY_ROOT, PREVIEW_PREFIX } from './site-root'

/** The assembled tree holds no preview but the one asked for, no version folder and no scratch. */
describe.skipIf(!SITE_BUILT)('assembled tree', () => {
  it('serves only the requested preview tree', () => {
    // A preview is deleted when its PR closes. One left behind is noindex, so
    // it is invisible to search and to us — it just keeps being served.
    const previews = readdirSync(BUCKET_ROOT).filter((n) => n.startsWith('pr-'))
    expect(previews).toEqual(PREVIEW_PREFIX ? [PREVIEW_PREFIX.slice(1)] : [])
    expect(readdirSync(ASSEMBLY_ROOT).filter((n) => n.startsWith('pr-'))).toEqual([])
  })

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
