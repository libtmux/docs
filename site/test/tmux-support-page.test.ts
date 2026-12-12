import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

/**
 * The guide explains optional features; it does not keep their facts. Which
 * release a feature needs and what each port does are generated from the
 * ports' `capabilities.json` onto the capability pages, so a table typed into
 * the guide would drift from them.
 */
const page = readFileSync(new URL('../src/content/docs/guides/tmux-support.md', import.meta.url), 'utf8')

describe('tmux support guide', () => {
  it('keeps no table of release requirements and links to the generated map', () => {
    expect(page.split('\n').filter((line) => /^\|.*\b3\.\d+[a-z]?\b.*\|\s*$/.test(line))).toEqual([])
    expect(page).toContain('(/reference/capabilities/)')
  })
})
