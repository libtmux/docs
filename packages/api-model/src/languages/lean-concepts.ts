/**
 * Cross-port links for Lean. A Snapshot traversal reads a complete observation.
 * A Connection command acts on the daemon and can fail after the observation.
 */
import type { Concept } from '../concepts.ts'

type Binding = { symbol: string; note?: string; variants?: string[] }

const direct: Record<string, Binding> = {
  server: { symbol: 'Connection', note: 'Use withConnection to borrow an endpoint or withPrivateServer to own a daemon.',
    variants: ['withConnection', 'withPrivateServer'] },
  session: { symbol: 'Session', note: 'Commands require a SessionRef from the same connection.' },
  window: { symbol: 'Window', note: 'A window can have several placements. The session, index and activity belong to WindowLink.' },
  pane: { symbol: 'Pane', note: 'An observed pane has one window ID. Its sessions follow from that window’s links.' },
  'capture-pane': { symbol: 'Connection.captureText', variants: ['Connection.captureBytes'],
    note: 'captureText checks UTF-8. Use captureBytes to keep native bytes.' },
  'send-keys': { symbol: 'Connection.sendKeys', variants: ['Connection.sendText', 'Control.sendKeys', 'Control.sendText'],
    note: 'sendText sends literal input. Pass .enter explicitly to sendKeys to press Enter.' },
  'split-pane': { symbol: 'Connection.splitPane', note: 'Returns a PaneRef from the native reply.' },
  'set-pane-title': { symbol: 'Connection.setPaneTitle', variants: ['Control.setPaneTitle'] },
  'paste-buffer': { symbol: 'Connection.pasteBuffer', note: 'Paste an existing named buffer into an explicit target.' },
  'select-layout': { symbol: 'Connection.selectLayout', variants: ['Connection.applyLayout'],
    note: 'selectLayout chooses a named arrangement. applyLayout validates a layout against the window’s current panes.' },
  'unlink-window': { symbol: 'Connection.unlinkWindow', note: 'A LinkRef identifies one session slot and the expected window.' },
  'list-clients': { symbol: 'Snapshot.attachedClients' },
  'new-session': { symbol: 'Connection.createSession', note: 'Creates a detached session and returns its reference.' },
  'new-window': { symbol: 'Connection.newWindow' },
  'list-sessions': { symbol: 'Snapshot.sessions', note: 'Acquire a fresh snapshot first. Iteration over the result performs no I/O.' },
  'attach-session': { symbol: 'Connection.withControl', variants: ['Connection.withControlReport'],
    note: 'A scoped control attachment requires tmux 3.7 or later. It does not open an interactive terminal.' },
  'kill-session': { symbol: 'Connection.killSession' },
  'kill-window': { symbol: 'Connection.killWindow', note: 'Removes the window across all its links.' },
  'kill-pane': { symbol: 'Connection.killPane' },
  'rename-session': { symbol: 'Connection.renameSession' },
  'rename-window': { symbol: 'Connection.renameWindow' },
  'select-pane': { symbol: 'Connection.selectPane' },
  'list-windows': { symbol: 'Snapshot.windowsLinkedTo', note: 'Lists distinct windows. Use windowLinksIn for placements in this session.' },
  'list-panes': { symbol: 'Snapshot.panesIn', note: 'Filters by the captured window ID.' },
  'list-server-windows': { symbol: 'Snapshot.windows', note: 'Each physical window appears once, even with several links.' },
  'list-server-panes': { symbol: 'Snapshot.panes', note: 'Each pane appears once. Use paneOccurrences for every placement.' },
  'set-buffer': { symbol: 'Connection.setBuffer' },
  'delete-buffer': { symbol: 'Connection.deleteBuffer', note: 'Deleting a named buffer requires tmux 3.4 or later.' },
  'run-shell': { symbol: 'Connection.runJob', note: 'Returns line-oriented job output with merged streams.' },
  'list-keys': { symbol: 'Connection.listKeys', note: 'Lists key names in one table on tmux 3.7 or later.' },
  'run-session-hook': { symbol: 'Connection.invokeHook' },
  'server-version': { symbol: 'Daemon.version', note: 'Read connection.daemon.version. The client executable is qualified separately.' },
  snapshot: { symbol: 'Connection.snapshot', variants: ['Snapshot'], note: 'Four listings form an immutable observation with a bounded acquisition interval.' },
  'server-cmd': { symbol: 'Connection.raw', note: 'One native argv command from the reviewed subset. Capability checks apply.' },
  'socket-path': { symbol: 'Endpoint.path' },
  'get-pane': { symbol: 'Snapshot.findPane?', note: 'Look up a PaneId in the captured observation.' },
  'window-index': { symbol: 'WindowLink.index' },
  'window-active': { symbol: 'WindowLink.active' },
  'pane-window-id': { symbol: 'Pane.windowId' },
  'window-session-id': { symbol: 'WindowLink.sessionId', note: 'The session belongs to this placement of the window.' },
  'client-session': { symbol: 'Snapshot.sessionFor?', note: 'Resolve a captured client in its observation. The client can be unattached.' },
  'window-layout': { symbol: 'Connection.windowLayout', variants: ['Control.windowLayout'], note: 'Request and validate the negotiated layout encoding.' },
  'pane-current-command': { symbol: 'Connection.processField', note: 'Request .command separately from the core snapshot.' },
  'pane-current-path': { symbol: 'Connection.processField', note: 'Request .path separately from the core snapshot.' },
  'link-window': { symbol: 'Connection.linkWindow' },
  'move-window': { symbol: 'Connection.moveWindow', note: 'Validate and move a session slot with a LinkRef.' },
  'break-pane': { symbol: 'Connection.breakPane', note: 'The operation refuses exact tmux 3.7 because it can rename the wrong window.' },
  'move-pane': { symbol: 'Connection.movePane' },
  'press-enter': { symbol: 'Connection.sendKeys', note: 'Supply #[.enter] as the keys argument.' },
  selection: { symbol: 'Selection', note: 'Pairs an ordered array of observed values with the captured Snapshot they came from.' },
  'filter-selection': { symbol: 'Selection.filter', variants: ['Selection.matching'],
    note: 'Selection.filter takes a Boolean predicate. Selection.matching evaluates a typed PanePred against the captured snapshot.' },
  'select-one': { symbol: 'Selection.one', note: 'Requires exactly one row and returns CardinalityError on zero or multiple matches.' },
  'select-at-most-one': { symbol: 'Selection.one?', note: 'Returns .ok none on empty input and CardinalityError on multiple matches.' },
}

const gaps: Record<string, string> = {
  'workspace-description': 'The Lean package covers the client library. A pane command plan operates on an existing daemon.',
  'build-workspace': 'Use explicit creation and linking commands. The package has no workspace loader.',
  'freeze-workspace': 'A Snapshot captures observations for local use. It does not describe a restorable workspace.',
  'list-session-panes': 'Use windowsLinkedTo, then panesIn on each distinct window.',
  'pane-window': 'Match the observed Pane.windowId against the captured windows.',
  'pane-session': 'Use Snapshot.sessionsContaining to find every session reached through the pane’s window.',
  'pane-session-id': 'A shared pane can occur in more than one session. Follow its window links.',
  'window-session': 'Use the sessionId of the specific WindowLink to find its session.',
  'window-link-window': 'Use WindowLink.windowId with Snapshot.windows.',
  'linked-sessions': 'Filter Snapshot.windowLinks on the physical window ID and look up the session IDs.',
  'kill-server': 'withPrivateServer stops its own daemon on scope exit. The client leaves borrowed servers running.',
  'server-from-env': 'Select a socket path explicitly when borrowing a daemon.',
  'session-from-env': 'Select a session in the captured graph and resolve a reference explicitly.',
  'wait-for': 'waitForText polls joined pane captures for text. It does not signal a named wait channel.',
  'chain-commands': 'Plan.run serializes individual requests and records partial effects. Each step has its own dispatch.',
}

/** Register exact public IDs. The concept tests require every target to resolve in the compiler model. */
export function registerLeanConcepts(concepts: Record<string, Concept>) {
  const bindings = { ...direct }
  for (const [owner, fields] of [
    ['Session', ['id', 'name']], ['Window', ['id', 'name', 'height', 'width']],
    ['Pane', ['id', 'height', 'width', 'title', 'active', 'dead']],
  ] as const) {
    for (const field of fields) bindings[`${owner.toLowerCase()}-${field}`] = { symbol: `${owner}.${field}` }
  }
  for (const scope of ['server', 'session', 'window', 'pane']) {
    for (const [verb, method] of [['', 'getOption'], ['set-', 'setOption'], ['unset-', 'unsetOption']]) {
      bindings[`${verb}${scope}-option`] = { symbol: `Connection.${method}`, note: `Pass the .${scope} option scope.` }
    }
  }
  for (const scope of ['server', 'session']) {
    const note = scope === 'server' ? 'Use .global for a named hook.' : 'Use .session with a SessionRef for a named hook.'
    bindings[`${scope}-hooks`] = { symbol: 'Connection.getHooks', note }
    bindings[`set-${scope}-hook`] = { symbol: 'Connection.setHook', note }
    bindings[`unset-${scope}-hook`] = { symbol: 'Connection.unsetHook', note }
  }
  for (const id of [...Object.keys(bindings), ...Object.keys(gaps)]) {
    if (!concepts[id]) throw new Error(`concepts: Lean names an unknown concept ${id}`)
  }
  for (const [id, concept] of Object.entries(concepts)) {
    const binding = bindings[id]
    if (!binding) {
      (concept.absent ??= {}).lean = gaps[id] ?? 'The Lean core library has no dedicated operation for this task.'
      continue
    }
    concept.symbols.lean = `Tmux.${binding.symbol}`
    if (binding.note) (concept.notes ??= {}).lean = binding.note
    if (binding.variants) (concept.variants ??= {}).lean = binding.variants.map((variant) => `Tmux.${variant}`)
  }
}
