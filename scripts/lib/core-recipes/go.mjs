import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { statementLines } from '../../../site/src/lib/core-statement.ts'
import { capabilitySource, checkoutOf, instrumentLines, quickstartSource, withoutMarks } from './common.mjs'

export { withoutMarks }

/**
 * How Go's programs are recorded, one recipe per capability: the calls to
 * mark, what to build, and how libtmux-go's own tmux preamble is recognised.
 *
 * HAND-WRITTEN: `steps` is a person's map from the calls of one program to
 * their anchors and to a Go expression for the value each returned. It is
 * checked against the program (every anchor must be found once and in the
 * order the marks arrive), not derived from it. A generated map would read the
 * calls of the program from its syntax tree (for Go, `go/ast`: every call
 * whose receiver is a type of the library) and take the returned value from
 * the variable the statement binds; the recorder would not change.
 */

/** The Go helper the instrumented copy of a program links in; it runs `docs-mark` and stops the program if that fails. */
const GO_HELPER = `package main

import (
	"encoding/json"
	"fmt"
	"os"
	"os/exec"
)

// docsMark tells the recorder that an API call has returned, and what it returned.
func docsMark(step string, value any) {
	encoded, err := json.Marshal(value)
	if err != nil {
		fmt.Fprintln(os.Stderr, "docs mark:", err)
		os.Exit(70)
	}
	mark := exec.Command(os.Getenv("LIBTMUX_DOCS_MARK"), step, string(encoded))
	mark.Stderr = os.Stderr
	if err := mark.Run(); err != nil {
		fmt.Fprintln(os.Stderr, "docs mark:", step, err)
		if exit, ok := err.(*exec.ExitError); ok {
			os.Exit(exit.ExitCode())
		}
		os.Exit(70)
	}
}

// docsError is an error as a recording stores it: nil, or its message.
func docsError(err error) any {
	if err == nil {
		return nil
	}
	return err.Error()
}
`

/** A control-mode notification as a recording stores it: its kind, and a subscription's name and value. */
const GO_NOTIFICATION_HELPER = `package main

import "github.com/libtmux/libtmux-go/tmux"

// docsNotification is a control-mode notification as a recording stores it.
func docsNotification(notification tmux.ControlNotification) any {
	value := map[string]any{"kind": notification.Kind()}
	if change, ok := notification.Subscription(); ok {
		value["subscription"] = map[string]any{"name": change.Name, "value": change.Value}
	}
	return value
}
`

/**
 * Insert a mark after each step's statement. A statement that opens a block
 * (`if _, err := ...; err != nil {`) is marked after the block closes, where
 * the mark runs only when the call succeeded. An `if` whose condition goes on
 * past the call's closing parenthesis opens its block on a later line.
 */
export function instrumentGo(source, steps) {
  const lines = source.split('\n')
  const closed = steps.map((step) => {
    const range = statementLines(source, step.anchor, '//', step.occurrence)
    if (!range) return step
    let header = range[1]
    if (/^\s*if\s/.test(lines[range[0] - 1])) while (header < lines.length && !lines[header - 1].trimEnd().endsWith('{')) header += 1
    if (!lines[header - 1].trimEnd().endsWith('{')) return step
    const indent = /^\s*/.exec(lines[range[0] - 1])[0]
    const close = lines.findIndex((line, index) => index >= header && line === `${indent}}`)
    if (close < 0) throw new Error(`${step.id}: the block the call opens is not closed at its own indentation`)
    return { ...step, after: close + 1 }
  })
  return instrumentLines(source, closed, (step) => `docsMark(${JSON.stringify(step.id)}, ${step.value}) // docs:mark`)
}

const DEVICES = ['exact', 'marked']

/** What every Go recipe shares: the toolchain, the build against the checkout, and libtmux-go's tmux preamble. */
const GO = {
  stepMap: 'hand-written',
  /** What a pane runs once it has settled: the sandbox pins SHELL to /bin/sh. */
  paneCommands: ['sh'],
  /** Every libtmux-go command begins with a guard that fails if the daemon was replaced since it was checked. */
  fence: (command) => command[0] === 'if-shell' && command.some((word) => word.startsWith('__libtmux_daemon_replaced_')),
  /** What the library asks tmux about itself before it sends a command: `tmux -V`, and a `run-shell -C` that expands the daemon's identity. */
  probe: ({ flags, commands, line }) => line === '\\400' || line === '\\uZZZZ' || (commands.length === 0 && flags.includes('-V')) || (commands.length > 0 && commands.every((command) => command[0] === 'run-shell' && command.some((word) => word.startsWith('libtmux-version-')))),
  checkout: (port, env, expand) => checkoutOf(port, env, expand),
  instrument: instrumentGo,
  command: (dir) => [join(dir, 'program')],
  toolchain: () => ({ go: execFileSync('go', ['version'], { encoding: 'utf8' }).trim().split(' ')[2] }),
  /** Write the displayed and the marked copy as modules that use the checkout, and build both. */
  build({ sandbox, checkout, code, marked, helpers }) {
    const goMod = `module example.com/libtmux-home\n\ngo 1.26.0\n\nrequire github.com/libtmux/libtmux-go v0.1.0\n\nreplace github.com/libtmux/libtmux-go => ${checkout}\n`
    const build = { ...process.env, GOFLAGS: '-mod=mod', GOPROXY: 'off', GOWORK: 'off' }
    for (const [dir, source] of [['exact', code], ['marked', marked]]) {
      mkdirSync(join(sandbox, dir), { recursive: true })
      writeFileSync(join(sandbox, dir, 'go.mod'), goMod)
      writeFileSync(join(sandbox, dir, this.file), source)
    }
    for (const helper of helpers) writeFileSync(join(sandbox, 'marked', helper.file), helper.source)
    for (const dir of DEVICES) execFileSync('go', ['build', '-p', '2', '-o', join(sandbox, dir, 'program'), '.'], { cwd: join(sandbox, dir), env: build, stdio: 'inherit' })
  },
}

const SERVER = 'map[string]any{"socketPath": server.SocketPath(), "configFile": server.ConfigFile(), "executable": server.Executable()}'
const SESSION = 'func() any { name, _ := session.Name(); return map[string]any{"id": session.ID(), "name": name} }()'
/** A window or a pane as a recording stores it, from the variable the statement binds. */
const WINDOW = (name) => `func() any { windowName, _ := ${name}.Name(); return map[string]any{"id": ${name}.ID(), "index": ${name}.Index(), "name": windowName} }()`
const PANE = (name) => `map[string]any{"id": ${name}.ID()}`

/**
 * The recipe of a program that makes its socket's directory with os.MkdirTemp: the program runs with TMPDIR in the
 * sandbox, where the recorder looks for a socket a program made, and the random name is given a fixed one. A run
 * stopped before its cleanup leaves the directory, and a second socket would make the sandbox ambiguous, so each run
 * starts without one. `windowNames` are the window names the settle check takes as they are
 * (`LIBTMUX_DOCS_WINDOW_NAMES`).
 */
const temporarySocket = (prefix, windowNames = []) => ({
  command: (dir) => ['sh', '-c', 'rm -rf "$1"/' + prefix + '* && mkdir -p "$1" && TMPDIR="$1" LIBTMUX_DOCS_WINDOW_NAMES="$3" exec "$2"', 'sh', join(dir, '..', 'tmp'), join(dir, 'program'), windowNames.join(',')],
  socket: { pattern: `${prefix}[0-9]+`, fixed: `${prefix}1234567890` },
})

/** One recipe per capability of the landing page that Go plays. */
export const RECIPES = {
  'typed-graph': {
    ...GO,
    capability: 'typed-graph',
    file: 'quickstart.go',
    source: (root) => quickstartSource(root, 'go', 'quickstart.go'),
    helpers: [{ file: 'docs_mark.go', source: GO_HELPER }],
    // In the order the calls run. The deferred Kill runs when `run` returns, so the page marks it on the `return nil` that ends `run`.
    // The last three read the snapshot's records and send tmux nothing.
    steps: [
      { id: 'new-server', label: 'tmux.NewServer', anchor: 'tmux.NewServer(', type: 'tmux.Server', value: SERVER },
      { id: 'new-session', label: 'Server.NewSession', anchor: 'server.NewSession(', type: 'tmux.Session', value: SESSION },
      { id: 'resolve-window', label: 'Session.ResolveActiveWindow', anchor: 'session.ResolveActiveWindow(', type: 'tmux.Window', value: WINDOW('editor') },
      { id: 'rename', label: 'Window.Rename', anchor: 'editor.Rename(', type: 'tmux.Window', value: WINDOW('editor') },
      { id: 'resolve-pane', label: 'Window.ResolveActivePane', anchor: 'editor.ResolveActivePane(', type: 'tmux.Pane', value: PANE('left') },
      { id: 'split', label: 'Pane.Split', anchor: 'left.Split(', type: 'tmux.Pane', value: PANE('right') },
      { id: 'new-window', label: 'Session.NewWindow', anchor: 'session.NewWindow(', type: 'tmux.Window', value: WINDOW('logs') },
      { id: 'send-keys', label: 'Pane.SendKeys', anchor: 'right.SendKeys(', type: 'error', value: 'docsError(err)' },
      { id: 'wait', label: 'Pane.WaitForText', anchor: 'right.WaitForText(', type: 'error', value: 'docsError(err)' },
      { id: 'select-pane', label: 'Pane.Select', anchor: 'right.Select(', type: 'error', value: 'docsError(err)' },
      { id: 'select-window', label: 'Window.Select', anchor: 'logs.Select(', type: 'error', value: 'docsError(err)' },
      { id: 'snapshot', label: 'Server.Snapshot', anchor: 'server.Snapshot(', type: 'tmux.Snapshot', value: 'map[string]any{"sessions": len(snapshot.Sessions()), "windows": len(snapshot.Windows()), "panes": len(snapshot.Panes())}' },
      { id: 'pane-by-id', label: 'Snapshot.PaneByID', anchor: 'snapshot.PaneByID(', type: 'tmux.Pane', value: PANE('pane') },
      { id: 'pane-window', label: 'Pane.Window', anchor: 'pane.Window()', type: 'tmux.Window', value: WINDOW('window') },
      { id: 'window-session', label: 'Window.Session', anchor: 'window.Session()', type: 'tmux.Session', value: 'func() any { name, _ := owner.Name(); return map[string]any{"id": owner.ID(), "name": name} }()' },
      { id: 'kill', label: 'Server.Kill', anchor: 'server.Kill(', scopeExit: true, marker: 'return nil', type: 'error', value: 'docsError(err)' },
    ],
  },
  'run-applications': {
    ...GO,
    // tmux renames a window for its pane's program only once the pane writes again, so a pane whose program the
    // library replaced leaves the window named for the one before: the shell or the `tmux wait-for` that holds the
    // pane until the library listens, once a program starts, and `cat` once the streaming program is stopped.
    ...temporarySocket('lt-run-', ['sh', 'tmux', 'cat']),
    capability: 'run-applications',
    file: 'main.go',
    source: (root) => capabilitySource(root, 'go', 'examples/run-to-completion/main.go'),
    // The streamed lines are the terminal's bytes and end "\r\n"; the port's own test compares them as the page shows them.
    normalizeOutput: (text) => text.replaceAll('\r\n', '\n'),
    // A wait for a program blocks on a `wait-for` channel and asks with `list-panes`, at a backoff, whether the pane
    // died unheard; how many rounds it takes depends on when the program ends.
    polls: ['list-panes', 'wait-for'],
    // The streaming program is `cat` itself, started without a shell.
    paneCommands: ['sh', 'cat'],
    helpers: [{ file: 'docs_mark.go', source: GO_HELPER }],
    // In the order the calls run. `start` makes the server and `run` the rest. When `run` returns, its deferred
    // Session.Kill runs and then the Server.Kill `start` deferred, so the page marks both on the `return nil` that ends `run`.
    // A call that opens a block is marked after the block, where its error is out of scope; the mark runs only when
    // the call did what the block checks for, so those steps record that outcome.
    steps: [
      { id: 'new-server', label: 'tmux.NewServer', anchor: 'tmux.NewServer(', type: 'tmux.Server', value: SERVER },
      { id: 'new-session', label: 'Server.NewSession', anchor: 'server.NewSession(', type: 'tmux.Session', value: SESSION },
      { id: 'capability', label: 'Server.Capability', anchor: 'server.Capability(', type: 'tmux.CapabilityStatus', value: 'map[string]any{"id": capability.ID, "since": capability.Since.String(), "current": capability.Current.String(), "supported": capability.Supported}' },
      { id: 'run', label: 'Session.RunProgram', anchor: 'session.RunProgram(', type: 'tmux.RunResult', value: 'result' },
      { id: 'start', label: 'Session.StartProgram', anchor: 'session.StartProgram(', occurrence: 1, type: '*tmux.Running', value: 'map[string]any{"pane": running.Pane().ID()}' },
      { id: 'observe', label: 'Pane.OpenObservation', anchor: 'running.Pane().OpenObservation(', type: '*tmux.PaneObservation', value: 'map[string]any{"pane": observation.PaneID()}' },
      { id: 'send-live', label: 'Running.SendKeys', anchor: 'running.SendKeys(', type: 'error', value: 'nil' },
      { id: 'read', label: 'PaneObservation.Reader', anchor: 'observation.Reader(ctx)', type: 'string', value: 'line' },
      { id: 'close-observation', label: 'PaneObservation.Close', anchor: 'observation.Close()', occurrence: 2, type: 'error', value: 'nil' },
      { id: 'stop', label: 'Running.Kill', anchor: 'running.Kill(', type: 'error', value: 'nil' },
      { id: 'wait-stopped', label: 'Running.Wait', anchor: 'running.Wait(', type: 'tmux.RunResult', value: 'streamed' },
      { id: 'start-reader', label: 'Session.StartProgram', anchor: 'session.StartProgram(', occurrence: 2, type: '*tmux.Running', value: 'map[string]any{"pane": terminal.Pane().ID()}' },
      { id: 'wait-canceled', label: 'Running.Wait', anchor: 'terminal.Wait(canceled)', type: 'error', value: 'docsError(context.Canceled)' },
      { id: 'send-input', label: 'Running.SendKeys', anchor: 'terminal.SendKeys(', type: 'error', value: 'nil' },
      { id: 'send-eof', label: 'Running.SendKeySequence', anchor: 'terminal.SendKeySequence(', type: 'error', value: 'nil' },
      { id: 'wait-input', label: 'Running.Wait', anchor: 'terminal.Wait(ctx)', type: 'tmux.RunResult', value: 'echoed' },
      { id: 'kill', label: 'Session.Kill', anchor: 'session.Kill(', scopeExit: true, marker: 'return nil', type: 'error', value: 'docsError(err)' },
      { id: 'kill-server', label: 'Server.Kill', anchor: 'server.Kill(', scopeExit: true, marker: 'return nil', type: 'error', value: 'nil' },
    ],
  },
  watch: {
    ...GO,
    ...temporarySocket('lt-watch-'),
    capability: 'watch',
    file: 'main.go',
    source: (root) => capabilitySource(root, 'go', 'examples/control-mode-subscribe/main.go'),
    helpers: [{ file: 'docs_mark.go', source: GO_HELPER }, { file: 'docs_notification.go', source: GO_NOTIFICATION_HELPER }],
    // In the order the calls run. `start` makes the server and `run` the rest. When `run` returns, its deferred
    // Session.Kill runs and then the Server.Kill `start` deferred, so the page marks both on the `return nil` that ends `run`.
    steps: [
      { id: 'new-server', label: 'tmux.NewServer', anchor: 'tmux.NewServer(', type: 'tmux.Server', value: SERVER },
      { id: 'new-session', label: 'Server.NewSession', anchor: 'server.NewSession(', type: 'tmux.Session', value: SESSION },
      { id: 'open', label: 'Session.OpenNotifications', anchor: 'session.OpenNotifications(', type: '*tmux.NotificationStream', value: 'map[string]any{"session": session.ID()}' },
      { id: 'rename', label: 'Session.Rename', anchor: 'session.Rename(', type: 'error', value: 'nil' },
      { id: 'next', label: 'NotificationStream.Next', anchor: 'stream.Next(ctx)', occurrence: 1, type: 'tmux.ControlNotification', value: 'docsNotification(notification)', repeat: true },
      { id: 'subscribe', label: 'NotificationStream.Subscribe', anchor: 'stream.Subscribe(', type: 'error', value: 'nil' },
      { id: 'new-window', label: 'Session.NewWindow', anchor: 'session.NewWindow(', type: 'error', value: 'nil' },
      { id: 'next-change', label: 'NotificationStream.Next', anchor: 'stream.Next(ctx)', occurrence: 2, type: 'tmux.ControlNotification', value: 'docsNotification(notification)', repeat: true },
      { id: 'kill', label: 'Session.Kill', anchor: 'session.Kill(', scopeExit: true, marker: 'return nil', type: 'error', value: 'docsError(err)' },
      { id: 'kill-server', label: 'Server.Kill', anchor: 'server.Kill(', scopeExit: true, marker: 'return nil', type: 'error', value: 'docsError(stopErr)' },
    ],
  },
}
