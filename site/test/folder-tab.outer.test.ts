import { chromium, type Browser } from 'playwright'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { checkFolderTab } from '../scripts/check-native-layout.mjs'

/**
 * `checkFolderTab` holds that a declaration's badges sit inside the card header above the signature
 * without overlapping any signature text boxes. Protruding above the card or falling onto the signature
 * are the negative controls: the check must be able to fail.
 */
let browser: Browser
beforeAll(async () => { browser = await chromium.launch({ headless: true }) }, 60_000)
afterAll(async () => { await browser?.close() })

const chips = '<span style="display:block;box-sizing:border-box;height:18px;width:70px;background:#ddd"></span><span style="display:block;box-sizing:border-box;height:18px;width:70px;background:#ccc"></span>'
const strip = (extraStyle = '') => `<div class="api-corner" style="order:-1;flex:1 0 100%;display:flex;justify-content:flex-end;gap:4px;${extraStyle}">${chips}</div>`

const card = (signature: string, extraStyle = '') => `<!doctype html><html><body style="margin:0;padding:40px 16px">
  <dl style="margin:24px 0 0;width:343px;border:1px solid #888;border-radius:.5rem">
    <dt style="position:relative;padding:.5rem .75rem .5rem 1rem;font:14px/1.6 monospace">
      <div class="gp-sphinx-api-layout" style="display:flex;flex-wrap:wrap;gap:6px 16px">
        <div class="gp-sphinx-api-layout-left" style="flex:1 0 100%"><span style="display:block;white-space:pre">${signature}</span></div>
        ${strip(extraStyle)}
      </div></dt></dl></body></html>`

async function measure(html: string) {
  const page = await browser.newPage()
  try {
    await page.setContent(html)
    return await checkFolderTab(page.locator('dt'), 'fixture')
  } finally { await page.close() }
}

describe('checkFolderTab', () => {
  it('passes when the badge strip sits inside the header above the full-width signature', async () => {
    expect(await measure(card('func (p Pane) Capture(\n) error'))).toMatchObject({ covered: 0 })
    expect(await measure(card('func (p Pane) Capture(\n) (lines []string, err error, extra int)'))).toMatchObject({ covered: 0 })
  })

  it('fails when badges move below the signature, protrude above the card, or overlap text (negative controls)', async () => {
    await expect(measure(card('func (p Pane) Capture(\n) error', 'order:2;'))).rejects.toThrow(/not above it/)
    await expect(measure(card('func (p Pane) Capture(\n) error', 'position:absolute;right:.75rem;bottom:calc(100% + 1px);'))).rejects.toThrow(/outside the header's top edge/)
    await expect(measure(card('func (p Pane) Capture(\n) error', 'position:absolute;left:1rem;top:0;'))).rejects.toThrow(/covers \d+ text box/)
  })

  it('skips a header with no strip', async () => {
    const page = await browser.newPage()
    try {
      await page.setContent('<dl><dt><div class="gp-sphinx-api-layout-left">x</div></dt></dl>')
      expect(await checkFolderTab(page.locator('dt'), 'no strip')).toBeNull()
    } finally { await page.close() }
  })
})
