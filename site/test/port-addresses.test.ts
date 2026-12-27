import { expect, it } from 'vitest'
import { PORT_BY_SLUG, pathInPort, portHomeUrl, portPageUrl, portTree, referenceUrl } from '../src/lib/ports'

it.each([
  ['/go/guides/a/', 'guides/a'], ['/pr-go-12/guides/a/', 'guides/a'], ['/pr-42/go/guides/a/', 'guides/a'],
  ['/go/', ''], ['/pr-go-12/', ''], ['/go/reference/versions/', 'reference/versions'], ['/ts/', undefined], ['/pr-ts-12/guides/a/', undefined],
])('reads the page of %s', (address, page) => {
  expect(pathInPort('go', address)).toBe(page)
})

it('names one folder for a port, and one beside it for each preview', () => {
  expect(['latest', 'pr-12'].map((version) => portTree('go', version))).toEqual(['go/', 'pr-go-12/'])
  for (const address of [(version: string) => portPageUrl(PORT_BY_SLUG.go, version, 'guides'), (version: string) => portHomeUrl(PORT_BY_SLUG.go, version), (version: string) => referenceUrl(PORT_BY_SLUG.go, version)]) {
    expect(address('pr-12')).toMatch(/^\/pr-go-12\//)
    expect(address('latest')).toMatch(/^\/go\/(?!latest)/)
  }
})
