import { describe, expect, it } from 'vitest'
import type { ApiSymbol } from '@libtmux/api-model'
import { apiSignatureLayouts } from '../src/lib/code-layout'
import model from '../src/data/api/php.json'

const layoutOf = async (id: string) => {
  const symbol = (model.symbols as unknown as ApiSymbol[]).find((entry) => entry.id === id)!
  return (await apiSignatureLayouts(symbol, 'php')).get(symbol.signatures[0]!)!
}

describe('PHP signatures', () => {
  it('mark each keyword, including the visibility of a promoted parameter', async () => {
    const layout = await layoutOf('LibTmux\\Query\\ManyField::__construct')
    const keywords = layout.syntax!.filter((span) => span.kind === 'keyword').map((span) => layout.text.slice(span.start, span.end))
    expect(layout.text).toContain('private ')
    expect(new Set(keywords)).toEqual(new Set(layout.text.match(/\b(?:public|function|private|readonly|static)\b/g)))
  })

  it('keep the source\'s own lines and fit the reference column', async () => {
    const layout = await layoutOf('LibTmux\\Transport\\OutputPolicy::__construct')
    expect(layout.text).toContain('\n')
    expect(layout.failures).toEqual([])
  })
})
