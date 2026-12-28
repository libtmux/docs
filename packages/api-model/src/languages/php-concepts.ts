/**
 * Cross-port links for PHP. A snapshot holds what tmux reported at one time, and reading it runs no command.
 * A pane is operated through the target that `Server::pane()` returns.
 */
import type { Concept } from '../concepts.ts'

type Binding = { symbol: string; note?: string; variants?: string[] }

const direct: Record<string, Binding> = {
  server: { symbol: 'Server', note: '`Server::connect()` borrows a running server. `Server::createPrivate()` starts one that stops when its handle closes.',
    variants: ['Server::connect', 'Server::createPrivate'] },
  session: { symbol: 'Model\\Session' },
  window: { symbol: 'Model\\Window', note: 'A window can be linked into several sessions. Its session, index and active flag belong to `WindowLink`.' },
  pane: { symbol: 'Model\\Pane', note: 'Observed state from a snapshot. Pass its `ref` to `Server::pane()` for a `PaneTarget` that accepts commands.', variants: ['PaneTarget'] },
  snapshot: { symbol: 'Server::snapshot', variants: ['Snapshot'], note: 'Reads sessions, window links, panes and clients, and captures again when membership changes between the listings.' },
  'list-sessions': { symbol: 'Snapshot::sessions' },
  'list-clients': { symbol: 'Snapshot::clients' },
  'list-server-windows': { symbol: 'Snapshot::windows', note: 'Each window appears once. `windowLinks()` keeps every session and index it is linked at.' },
  'list-server-panes': { symbol: 'Snapshot::panes', note: 'Each pane appears once. `paneRows()` repeats it for every session that links its window.' },
  'list-windows': { symbol: 'Model\\Session::windowLinks', note: 'Returns `WindowLink` rows. Follow `window()` on a row for the window itself.' },
  'list-panes': { symbol: 'Model\\Window::panes' },
  'list-session-panes': { symbol: 'Model\\Session::paneRows', note: 'Returns `PaneRow` values, each pairing a pane with the window link that reached it.' },
  'pane-window': { symbol: 'Model\\Pane::window' },
  'window-session': { symbol: 'Model\\WindowLink::session', note: 'The session belongs to a window link, because a window can have several.' },
  'window-link-window': { symbol: 'Model\\WindowLink::window' },
  'client-session': { symbol: 'Model\\Client::session', note: 'Returns null for a client with no session.' },
  'get-session': { symbol: 'Snapshot::sessionById', note: 'Takes a `SessionId`. An ID that the snapshot does not hold throws `IncompleteSnapshot`.' },
  'get-window': { symbol: 'Snapshot::windowById', note: 'Takes a `WindowId`. An ID that the snapshot does not hold throws `IncompleteSnapshot`.' },
  'server-from-env': { symbol: 'Server::connect', note: 'With no socket argument it follows `LIBTMUX_SOCKET_PATH` or `LIBTMUX_SOCKET`. Without those, tmux chooses, and inside tmux that is the current server.' },
  'new-session': { symbol: 'Server::newSession', note: 'Creates a detached session and returns a `SessionTarget` with its ID and first pane.' },
  'start-server': { symbol: 'Server::createPrivate', note: 'Starts an isolated server that this handle owns.' },
  'kill-server': { symbol: 'Server::close', note: 'Stops only a server that `createPrivate()` started. A borrowed server keeps running.' },
  'link-window': { symbol: 'Server::linkWindow', variants: ['Server::linkObservedWindow'],
    note: '`linkObservedWindow()` takes references from a snapshot and refuses ones from another server or an earlier run of it.' },
  'capture-pane': { symbol: 'PaneTarget::capture', note: 'Returns the visible screen as bytes. Pass `joinWrapped: true` to join rows that tmux wrapped.' },
  'send-keys': { symbol: 'PaneTarget::sendKeys', variants: ['PaneTarget::sendText'], note: '`sendKeys()` takes named `Key` cases. `sendText()` sends literal bytes and does not press Enter.' },
  'press-enter': { symbol: 'PaneTarget::sendKeys', note: 'Pass `Key::Enter`.' },
  'split-pane': { symbol: 'PaneTarget::splitHorizontal', note: 'Splits side by side and returns the new pane. The package has no split into rows.' },
  'server-cmd': { symbol: 'Server::raw', note: 'Accepts a reviewed set of commands and argument shapes, and throws `InvalidArgumentException` for the rest.' },
  'server-version': { symbol: 'Snapshot::$release', note: 'The release that the server reported when the snapshot was taken.' },
  'socket-path': { symbol: 'Server::$socketPath', note: 'Null for a server that was chosen by socket name or by tmux’s own default.' },
  'search-server-panes': { symbol: 'Server::queryPanes', variants: ['Query\\PaneQuery::fetch'], note: 'Builds the query. `fetch()` reads the server, and `explain()` shows which conditions tmux evaluates.' },
  selection: { symbol: 'Query\\Selection' },
  'filter-selection': { symbol: 'Query\\Selection::filter', variants: ['Query\\Selection::matching'], note: '`filter()` takes a closure. `matching()` takes a filter built from fields, which can be saved.' },
  'select-one': { symbol: 'Query\\Selection::one' },
  'select-at-most-one': { symbol: 'Query\\Selection::oneOrNull' },
  'window-index': { symbol: 'Model\\WindowLink::$index' },
  'window-active': { symbol: 'Model\\WindowLink::$active' },
  'window-session-id': { symbol: 'Model\\WindowLink::$sessionId' },
  'window-layout': { symbol: 'Model\\Window::$layout', variants: ['Model\\Window::visibleLayout'], note: 'A parsed `Layout`. Its `raw` property keeps the string that tmux reported.' },
  'pane-window-id': { symbol: 'Model\\Pane::$windowId' },
  'pane-current-command': { symbol: 'Model\\Pane::$currentCommand' },
}
for (const [model, fields] of Object.entries({ Session: ['id', 'name'], Window: ['id', 'name'], Pane: ['id', 'height', 'width', 'title', 'active', 'dead'] })) {
  for (const field of fields) direct[`${model.toLowerCase()}-${field}`] = { symbol: `Model\\${model}::$${field}` }
}

/** What a caller can do instead. An operation outside this list has no counterpart in the package. */
const gaps: Record<string, string> = {
  'workspace-description': 'The PHP package covers the client library and has no workspace files.',
  'build-workspace': 'The PHP package covers the client library and has no workspace files.',
  'freeze-workspace': 'A `Snapshot` is for reading. It cannot be turned back into a session.',
  'pane-session': 'A pane has no single session. Filter `Snapshot::paneRows()` on the pane, and read each link’s session.',
  'pane-session-id': 'A pane has no single session. Filter `Snapshot::paneRows()` on the pane, and read each link’s `sessionId`.',
  'attached-sessions': 'Read `session()` on each client in `Snapshot::clients()`.',
  'session-attached': 'Look for the session among the `session()` values of `Snapshot::clients()`.',
  'linked-sessions': 'Filter `Snapshot::windowLinks()` on the window ID, and call `session()` on each link.',
  'get-pane': 'Filter `Snapshot::panes()` on the ID, and call `one()`.',
  'active-window': 'Filter `Session::windowLinks()` on `active`, and call `one()`.',
  'active-pane': 'Filter `Window::panes()` on `active`, and call `one()`.',
  'window-width': 'Read `value(\'window_width\')` on the window, or the size of its `layout` root.',
  'window-height': 'Read `value(\'window_height\')` on the window, or the size of its `layout` root.',
  'window-pane-count': 'Read `value(\'window_panes\')` on the window.',
  'session-window-count': 'Read `value(\'session_windows\')` on the session.',
  'chain-commands': '`Server::batch()` runs commands in order, each as its own tmux invocation with its own result.',
  'wait-for': '`PaneTarget::waitForText()` waits for text on a pane’s screen. The package does not use named wait channels.',
  'attach-session': '`Server::watchOutput()` attaches a control client to read pane output. The package opens no interactive client.',
  'session-active-pane': 'Filter `Session::windowLinks()` on `active`, then `Window::panes()` on `active`, and call `one()` on each.',
  'global-options': 'Pass `show-options -gqv` and an option name that starts with `@` to `Server::raw()`. The package reads no other option.',
  'set-global-option': 'Pass `set-option -g`, an option name that starts with `@` and a value to `Server::raw()`. The package sets no other option.',
  'has-session': 'Pass `has-session -t` with a session ID to `Server::raw()`, or look for the session in a snapshot.',
  'show-buffer': 'Pass `show-buffer -b` with a buffer name to `Server::raw()`.',
  'set-buffer': 'Pass `set-buffer -b` with a buffer name and the text to `Server::raw()`.',
  'delete-buffer': 'Pass `delete-buffer -b` with a buffer name to `Server::raw()`. It needs tmux 3.4.',
  'run-shell': 'Pass `run-shell` with one command to `Server::raw()`. It is refused on tmux 3.3a and 3.4, which can send the output to a pane.',
  ...Object.fromEntries(['session', 'window', 'pane'].map((object) => [`refresh-${object}`, `Take a new snapshot with \`Server::snapshot()\`, and select the ${object} in it again.`])),
  ...Object.fromEntries(['session', 'window', 'pane', 'client'].map((object) => [`${object}-server`, 'A snapshot holds no connection. Keep the `Server` that took it.'])),
  'window-linked': 'Count the rows of `Snapshot::windowLinks()` that have the window’s ID.',
  'server-alive': 'Call `Server::snapshot()`. It throws `EndpointUnavailable` when no server answers.',
  'raise-if-dead': 'Call `Server::snapshot()`. It throws `EndpointUnavailable` when no server answers.',
  'split-window': 'Filter `Window::panes()` on `active`, and pass the pane’s `ref` to `Server::pane()` for a target that can split.',
  'break-pane': 'Pass `break-pane -d -s` with a pane ID to `Server::raw()`. It is refused on tmux 3.7, which misnames the new window.',
}

/** Register the ids. The concept tests require every symbol named here to be in the reference. */
export function registerPhpConcepts(concepts: Record<string, Concept>) {
  for (const id of [...Object.keys(direct), ...Object.keys(gaps)]) {
    if (!concepts[id]) throw new Error(`concepts: PHP names an unknown concept ${id}`)
  }
  for (const [id, concept] of Object.entries(concepts)) {
    const binding = direct[id]
    if (!binding) {
      (concept.absent ??= {}).php = gaps[id] ?? 'The PHP package has no operation for this.'
      continue
    }
    concept.symbols.php = `LibTmux\\${binding.symbol}`
    if (binding.note) (concept.notes ??= {}).php = binding.note
    if (binding.variants) (concept.variants ??= {}).php = binding.variants.map((variant) => `LibTmux\\${variant}`)
  }
}
