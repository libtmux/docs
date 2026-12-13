import { expect, it, vi } from 'vitest'

vi.stubEnv('LIBTMUX_DOCS_PORT_ROOT', '/pr-42/en')
vi.stubEnv('LIBTMUX_DOCS_LOCALES_ROOT', '/pr-42')
const { referencePageLinks } = await import('../src/lib/reference-page-links')

// Publishing this manifest resolves concepts across the complete API catalog.
it('keeps reverse links, variants and overloads in the same preview', () => {
  const manifest = referencePageLinks()
  // A variant shares destinations. An overloaded method needs every matching concept.
  const lean = manifest.symbols.lean
  expect(lean['Tmux.Connection.captureBytes']).toEqual(lean['Tmux.Connection.captureText'])
  expect(lean['Tmux.Connection.captureBytes']).toContainEqual(expect.objectContaining({
    port: 'lean', href: '/pr-42/en/lean/latest/reference/tmux-connection-capturetext/',
    note: expect.stringContaining('captureBytes'),
  }))
  expect(new Set(lean['Tmux.Connection.getOption'].map((entry) => entry.label))).toEqual(new Set([
    'Read one session option', 'Read one window option', 'Read one pane option', 'Read one server option',
  ]))
  const server = manifest.symbols.cxx['libtmux::Server']
  expect(server.find((entry) => entry.port === 'powershell')).toMatchObject({
    kind: 'cmdlet', href: '/pr-42/en/powershell/latest/reference/libtmux-new-tmuxserver/',
    note: expect.stringContaining('shared .NET `LibTmux.Server`'),
  })
  expect(server.find((entry) => entry.port === 'fsharp')).toMatchObject({ kind: 'module' })
  expect(manifest.symbols.julia['LibTmux.SessionRef']).toEqual(expect.arrayContaining([
    expect.objectContaining({ port: 'cxx', href: '/pr-42/en/cxx/latest/reference/libtmux-session/' }),
  ]))
})
