import type { ApiSymbol } from './model.ts'
import { registerLeanConcepts } from './languages/lean-concepts.ts'
import { registerPhpConcepts } from './languages/php-concepts.ts'

/** Source-verified relationships across ports; similar spelling does not prove matching behavior. */
export interface Concept {
  /** What the operation does, in one line, in no particular language. */
  label: string
  /** Public id of the API for this concept, per port; its native kind may differ. */
  symbols: Record<string, string>
  /** Additional APIs in the same port for the same concept. */
  variants?: Record<string, string[]>
  /** Native differences in representation, receiver scope, or acquisition behavior. */
  notes?: Record<string, string>
  /** The containing object returned by this relationship, nearest parent first. */
  parentObject?: 'window' | 'session' | 'server'
  /** Source-verified public receivers when extraction keeps only the base declaration. */
  inheritedBy?: Record<string, string[]>
  /** Why a port is missing, when it is. */
  absent?: Record<string, string>
}

export const CONCEPTS: Record<string, Concept> = {
  'workspace-description': {
    label: 'Describe a workspace as data',
    symbols: {
      ts: 'config.Workspace',
      rs: 'config.Workspace',
      go: 'workspace.Workspace',
      java: 'io.github.libtmux.workspace.Workspace.Workspace',
      csharp: 'LibTmux.Workspace.WorkspaceFile',
      cxx: 'libtmux::workspace::Workspace',
      swift: 'Workspace',
    },
    absent: {
      py: 'tmuxp uses configuration dictionaries rather than a dedicated workspace value type',
    },
  },
  'build-workspace': {
    label: 'Build a session from a workspace description',
    symbols: {
      py: 'tmuxp.workspace.builder.ClassicWorkspaceBuilder.build',
      ts: 'builder.applyWorkspace',
      rs: 'src.WorkspaceBuilder.build',
      go: 'workspace.Build',
      java: 'io.github.libtmux.workspace.WorkspaceBuilder.WorkspaceBuilder.build',
      csharp: 'LibTmux.Workspace.WorkspaceBuilder.BuildAsync',
      cxx: 'libtmux::workspace::build',
      swift: 'WorkspaceBuilder.build(_:on:)',
      powershell: 'LibTmux.Workspace\\Invoke-TmuxWorkspace',
      julia: 'LibTmuxWorkspace.apply',
      lisp: 'libtmux.workspace:apply-workspace',
    },
    notes: {
      powershell: 'Applies the exact reviewed `-Plan` after PowerShell confirmation. `-WhatIf` previews without applying it; application is detached.',
      julia: 'Applies a prepared `WorkspacePlan` on an explicit `Server`, detached and under one deadline. Existing session names fail unless reuse is explicit.',
    },
  },
  'freeze-workspace': {
    label: 'Export a live session as workspace data',
    symbols: {
      py: 'tmuxp.workspace.freezer.freeze',
      rs: 'freeze.freeze',
    },
    absent: {
      ts: 'the workspace package applies descriptions but does not export live sessions',
      go: 'the workspace module builds descriptions but has no live-session export',
      java: 'the workspace module builds descriptions but has no live-session export',
      csharp: 'the workspace package builds descriptions but has no live-session export',
      cxx: 'the source-only workspace consumer builds descriptions but has no live-session export',
      swift: 'encoding a Workspace serializes an existing description; it does not read a live session',
    },
  },
  server: {
    label: 'A tmux server',
    symbols: {
      py: 'libtmux.Server',
      ts: 'server.Server',
      rs: 'server.Server',
      go: 'tmux.Server',
      java: 'io.github.libtmux.Server.Server',
      kotlin: 'io.github.libtmux.kotlin.Server',
      scala: 'io.github.libtmux.scaladsl.Server',
      csharp: 'LibTmux.Server',
      cxx: 'libtmux::Server',
      swift: 'Server',
    },
  },
  session: {
    label: 'A tmux session',
    symbols: {
      py: 'libtmux.Session',
      ts: 'session.Session',
      rs: 'session.Session',
      go: 'tmux.Session',
      java: 'io.github.libtmux.Session.Session',
      kotlin: 'io.github.libtmux.kotlin.Session',
      scala: 'io.github.libtmux.scaladsl.Session',
      csharp: 'LibTmux.Session',
      cxx: 'libtmux::Session',
      swift: 'Session',
    },
  },
  window: {
    label: 'A tmux window',
    symbols: {
      py: 'libtmux.Window',
      ts: 'window.Window',
      rs: 'window.Window',
      go: 'tmux.Window',
      java: 'io.github.libtmux.Window.Window',
      kotlin: 'io.github.libtmux.kotlin.Window',
      scala: 'io.github.libtmux.scaladsl.Window',
      csharp: 'LibTmux.Window',
      cxx: 'libtmux::Window',
      swift: 'Window',
    },
  },
  pane: {
    label: 'A tmux pane',
    symbols: {
      py: 'libtmux.Pane',
      ts: 'pane.Pane',
      rs: 'pane.Pane',
      go: 'tmux.Pane',
      java: 'io.github.libtmux.Pane.Pane',
      kotlin: 'io.github.libtmux.kotlin.Pane',
      scala: 'io.github.libtmux.scaladsl.Pane',
      csharp: 'LibTmux.Pane',
      cxx: 'libtmux::Pane',
      swift: 'Pane',
    },
  },
  'capture-pane': {
    label: 'Read a pane’s visible contents',
    symbols: {
      py: 'libtmux.Pane.capture_pane',
      ts: 'pane.Pane.capture',
      rs: 'pane.Pane.capture',
      go: 'tmux.Pane.Capture',
      java: 'io.github.libtmux.Pane.Pane.capture',
      kotlin: 'io.github.libtmux.kotlin.Pane.capture',
      scala: 'io.github.libtmux.scaladsl.Pane.capture',
      fsharp: 'LibTmux.FSharp.Pane.capture',
      csharp: 'LibTmux.Pane.CaptureAsync',
      cxx: 'libtmux::Pane::capture',
      swift: 'Server.capture(_:includingHistory:)',
    },
  },
  'send-keys': {
    label: 'Send keystrokes to a pane',
    symbols: {
      scala: 'io.github.libtmux.scaladsl.Pane.sendKeys',
      kotlin: 'io.github.libtmux.kotlin.Pane.sendKeys',
      py: 'libtmux.Pane.send_keys',
      ts: 'pane.Pane.sendKeys',
      rs: 'pane.Pane.send_keys',
      go: 'tmux.Pane.SendKeys',
      csharp: 'LibTmux.Pane.SendKeysAsync',
      cxx: 'libtmux::Pane::send_text',
      swift: 'Server.sendKeys(_:to:literally:)',
      lisp: 'libtmux:send-keys',
    },
    absent: {
      java: 'no direct equivalent; `Pane.paste` writes a buffer instead',
    },
  },
  'split-pane': {
    label: 'Split a pane in two',
    symbols: {
      scala: 'io.github.libtmux.scaladsl.Pane.split',
      kotlin: 'io.github.libtmux.kotlin.Pane.split',
      py: 'libtmux.Pane.split',
      ts: 'pane.Pane.split',
      rs: 'pane.Pane.split',
      go: 'tmux.Pane.Split',
      java: 'io.github.libtmux.Pane.Pane.split',
      csharp: 'LibTmux.Pane.SplitAsync',
      swift: 'Server.split(_:direction:size:startDirectory:)',
      cxx: 'libtmux::Pane::split',
    },
    notes: {
      cxx: 'It sends `split-window -t` with the pane’s own target, and is refused against psmux.',
    },
  },
  'split-window': {
    label: "Split a window's active pane",
    symbols: {
      scala: 'io.github.libtmux.scaladsl.Window.split',
      kotlin: 'io.github.libtmux.kotlin.Window.split',
      py: 'libtmux.Window.split',
      ts: 'window.Window.split',
      rs: 'window.Window.split',
      go: 'tmux.Window.SplitPane',
      java: 'io.github.libtmux.Window.Window.split',
      csharp: 'LibTmux.Window.SplitPaneAsync',
      cxx: 'libtmux::Window::split',
      swift: 'Server.splitWindow(_:direction:size:startDirectory:)',
    },
  },
  'respawn-pane': {
    label: "Restart a pane's command",
    symbols: {
      py: 'libtmux.Pane.respawn',
      ts: 'pane.Pane.respawn',
      rs: 'pane.Pane.respawn',
      go: 'tmux.Pane.Respawn',
      java: 'io.github.libtmux.Pane.Pane.respawn',
      csharp: 'LibTmux.Pane.RespawnAsync',
      cxx: 'libtmux::Pane::respawn',
      swift: 'Server.respawn(_:running:killingExisting:)',
    },
  },
  'clear-history': {
    label: "Clear a pane's scrollback",
    symbols: {
      py: 'libtmux.Pane.clear_history',
      ts: 'pane.Pane.clearHistory',
      rs: 'pane.Pane.clear_history',
      go: 'tmux.Pane.ClearHistory',
      java: 'io.github.libtmux.Pane.Pane.clearHistory',
      csharp: 'LibTmux.Pane.ClearHistoryAsync',
      cxx: 'libtmux::Pane::clear_history',
      swift: 'Server.clearHistory(_:)',
    },
  },
  'set-pane-title': {
    label: "Set a pane's title",
    symbols: {
      py: 'libtmux.Pane.set_title',
      ts: 'pane.Pane.setTitle',
      rs: 'pane.Pane.set_title',
      go: 'tmux.Pane.SetTitle',
      java: 'io.github.libtmux.Pane.Pane.retitle',
      csharp: 'LibTmux.Pane.SetTitleAsync',
      cxx: 'libtmux::Pane::set_title',
      swift: 'Server.setTitle(_:of:)',
    },
  },
  'paste-buffer': {
    label: 'Paste a buffer into a pane',
    symbols: {
      py: 'libtmux.Pane.paste_buffer',
      ts: 'pane.Pane.pasteBuffer',
      rs: 'pane.Pane.paste_buffer',
      go: 'tmux.Pane.PasteBuffer',
      java: 'io.github.libtmux.Pane.Pane.pasteBuffer',
      csharp: 'LibTmux.Pane.PasteBufferAsync',
      cxx: 'libtmux::Pane::paste',
      swift: 'Server.paste(buffer:into:)',
    },
  },
  'select-layout': {
    label: "Set a window's pane layout",
    symbols: {
      py: 'libtmux.Window.select_layout',
      ts: 'window.Window.selectLayout',
      rs: 'window.Window.select_layout',
      go: 'tmux.Window.SelectLayout',
      java: 'io.github.libtmux.Window.Window.selectLayout',
      csharp: 'LibTmux.Window.SelectLayoutAsync',
      cxx: 'libtmux::Window::select_layout',
      swift: 'Server.selectLayout(_:_:)',
    },
  },
  'rotate-panes': {
    label: "Rotate panes within a window",
    symbols: {
      py: 'libtmux.Window.rotate',
      ts: 'window.Window.rotate',
      rs: 'window.Window.rotate',
      go: 'tmux.Window.Rotate',
      java: 'io.github.libtmux.Window.Window.rotate',
      csharp: 'LibTmux.Window.RotateAsync',
      cxx: 'libtmux::Window::rotate',
      swift: 'Server.rotate(_:upward:)',
    },
  },
  'unlink-window': {
    label: 'Unlink a window from a session',
    symbols: {
      py: 'libtmux.Window.unlink',
      ts: 'window.Window.unlink',
      rs: 'window.Window.unlink',
      go: 'tmux.Window.Unlink',
      java: 'io.github.libtmux.Window.Window.unlink',
      csharp: 'LibTmux.Window.UnlinkAsync',
      cxx: 'libtmux::Window::unlink',
      swift: 'Server.unlink(_:)',
    },
  },
  'source-file': {
    label: 'Load a tmux configuration file',
    symbols: {
      py: 'libtmux.Server.source_file',
      ts: 'server.Server.sourceFile',
      rs: 'server.Server.source_file',
      go: 'tmux.Server.SourceFile',
      java: 'io.github.libtmux.Server.Server.sourceFile',
      csharp: 'LibTmux.Server.SourceFileAsync',
      cxx: 'libtmux::ServerOptions::source_file',
      swift: 'Server.sourceFile(_:)',
    },
  },
  'list-clients': {
    label: "List the server's attached clients",
    symbols: {
      fsharp: 'LibTmux.FSharp.Server.clients',
      scala: 'io.github.libtmux.scaladsl.Server.clients',
      kotlin: 'io.github.libtmux.kotlin.Server.clients',
      py: 'libtmux.Server.clients',
      ts: 'server.Server.clients',
      rs: 'server.Server.clients',
      go: 'tmux.Server.Clients',
      java: 'io.github.libtmux.Server.Server.clients',
      csharp: 'LibTmux.Server.Clients',
      cxx: 'libtmux::Server::clients',
      swift: 'Server.clients()',
    },
  },
  'pane-window': {
    label: "Find a pane's containing window",
    parentObject: 'window',
    symbols: {
      kotlin: 'io.github.libtmux.kotlin.Pane.window',
      scala: 'io.github.libtmux.scaladsl.Pane.window',
      py: 'libtmux.Pane.window',
      ts: 'pane.Pane.window',
      rs: 'pane.Pane.window',
      go: 'tmux.Pane.Window',
      java: 'io.github.libtmux.Pane.Pane.window',
      csharp: 'LibTmux.Pane.Window',
      cxx: 'libtmux::Pane::window',
    },
    variants: { go: ['tmux.Pane.ResolveWindow'] },
    absent: {
      swift: 'no direct accessor; match Pane.windowID against Snapshot.windows',
    },
  },
  'window-session': {
    label: "Find the session containing a window placement",
    parentObject: 'session',
    symbols: {
      kotlin: 'io.github.libtmux.kotlin.Window.session',
      scala: 'io.github.libtmux.scaladsl.Window.session',
      ruby: 'LibTmux::WindowLink#session',
      lua: 'libtmux.SnapshotWindowLink.session',
      py: 'libtmux.Window.session',
      ts: 'window.Window.session',
      rs: 'window.Window.session',
      go: 'tmux.Window.Session',
      java: 'io.github.libtmux.Window.Window.session',
      csharp: 'LibTmux.Window.Session',
      cxx: 'libtmux::Window::session',
    },
    variants: {
      go: ['tmux.Window.ResolveSession'],
      ruby: ['LibTmux::WindowLinkSnapshot#session'],
    },
    absent: {
      swift: 'a Window has no single parent; Snapshot.sessions(of:) lists every linking session',
    },
  },
  'new-session': {
    label: 'Create a session',
    symbols: {
      scala: 'io.github.libtmux.scaladsl.Server.newSession',
      kotlin: 'io.github.libtmux.kotlin.Server.newSession',
      py: 'libtmux.Server.new_session',
      ts: 'server.Server.newSession',
      rs: 'server.Server.new_session',
      go: 'tmux.Server.NewSession',
      java: 'io.github.libtmux.Server.Server.newSession',
      csharp: 'LibTmux.Server.CreateSessionAsync',
      cxx: 'libtmux::Server::new_session',
      swift: 'Server.newSession(named:startDirectory:windowName:width:height:)',
    },
  },
  'new-window': {
    label: 'Create a window',
    symbols: {
      scala: 'io.github.libtmux.scaladsl.Session.newWindow',
      kotlin: 'io.github.libtmux.kotlin.Session.newWindow',
      py: 'libtmux.Session.new_window',
      ts: 'session.Session.newWindow',
      rs: 'session.Session.new_window',
      go: 'tmux.Session.NewWindow',
      java: 'io.github.libtmux.Session.Session.newWindow',
      csharp: 'LibTmux.Session.CreateWindowAsync',
      cxx: 'libtmux::Session::new_window',
      swift: 'Server.newWindow(in:named:startDirectory:)',
    },
  },
  'kill-server': {
    label: 'Shut the tmux server down',
    symbols: {
      scala: 'io.github.libtmux.scaladsl.Server.killServer',
      kotlin: 'io.github.libtmux.kotlin.Server.killServer',
      py: 'libtmux.Server.kill',
      ts: 'server.Server.kill',
      rs: 'server.Server.kill',
      go: 'tmux.Server.Kill',
      java: 'io.github.libtmux.Server.Server.killServer',
      csharp: 'LibTmux.Server.KillAsync',
      cxx: 'libtmux::Server::kill',
      swift: 'Server.killServer()',
    },
  },
  'list-sessions': {
    label: 'List the server’s sessions',
    symbols: {
      fsharp: 'LibTmux.FSharp.Server.sessions',
      scala: 'io.github.libtmux.scaladsl.Server.sessions',
      kotlin: 'io.github.libtmux.kotlin.Server.sessions',
      py: 'libtmux.Server.sessions',
      ts: 'server.Server.sessions',
      rs: 'server.Server.sessions',
      go: 'tmux.Server.Sessions',
      java: 'io.github.libtmux.Server.Server.sessions',
      csharp: 'LibTmux.Server.Sessions',
      cxx: 'libtmux::Server::sessions',
      swift: 'Server.sessions()',
    },
  },
  'attach-session': {
    label: 'Attach a client to a session',
    symbols: {
      py: 'libtmux.Session.attach',
      rs: 'control.ControlMode.attach',
      go: 'tmux.Server.AttachSession',
      java: 'io.github.libtmux.control.ControlClient.ControlClient.attach',
      csharp: 'LibTmux.Server.AttachSessionAsync',
      cxx: 'libtmux::Session::attach_command',
    },
    absent: {
      ts: 'no direct equivalent; the client is out of scope for this port',
      swift: 'reached through `Server.connected(attachingTo:)`, which scopes a block rather than attaching a client',
    },
  },
  'kill-session': {
    label: 'End a session',
    // Swift overloads this method for sessions, windows, and panes.
    symbols: {
      py: 'libtmux.Session.kill',
      ts: 'session.Session.kill',
      rs: 'session.Session.kill',
      go: 'tmux.Session.Kill',
      java: 'io.github.libtmux.Session.Session.kill',
      csharp: 'LibTmux.Session.KillAsync',
      cxx: 'libtmux::Session::kill',
      swift: 'Server.kill(_:)',
    },
  },
  'kill-window': {
    label: 'Close a window',
    symbols: {
      py: 'libtmux.Window.kill',
      ts: 'window.Window.kill',
      rs: 'window.Window.kill',
      go: 'tmux.Window.Kill',
      java: 'io.github.libtmux.Window.Window.kill',
      csharp: 'LibTmux.Window.KillAsync',
      cxx: 'libtmux::Window::kill',
      swift: 'Server.kill(_:)',
    },
  },
  'kill-pane': {
    label: 'Close a pane',
    symbols: {
      py: 'libtmux.Pane.kill',
      ts: 'pane.Pane.kill',
      rs: 'pane.Pane.kill',
      go: 'tmux.Pane.Kill',
      java: 'io.github.libtmux.Pane.Pane.kill',
      csharp: 'LibTmux.Pane.KillAsync',
      cxx: 'libtmux::Pane::kill',
      swift: 'Server.kill(_:)',
    },
  },
  'rename-session': {
    label: 'Rename a session',
    symbols: {
      py: 'libtmux.Session.rename_session',
      ts: 'session.Session.rename',
      rs: 'session.Session.rename',
      go: 'tmux.Session.Rename',
      java: 'io.github.libtmux.Session.Session.rename',
      csharp: 'LibTmux.Session.RenameAsync',
      cxx: 'libtmux::Session::rename',
      swift: 'Server.rename(_:to:)',
    },
  },
  'rename-window': {
    label: 'Rename a window',
    symbols: {
      py: 'libtmux.Window.rename_window',
      ts: 'window.Window.rename',
      rs: 'window.Window.rename',
      go: 'tmux.Window.Rename',
      java: 'io.github.libtmux.Window.Window.rename',
      csharp: 'LibTmux.Window.RenameAsync',
      cxx: 'libtmux::Window::rename',
      swift: 'Server.rename(_:to:)',
    },
  },
  'select-window': {
    label: 'Make a window active',
    symbols: {
      py: 'libtmux.Window.select',
      ts: 'window.Window.select',
      rs: 'window.Window.select',
      go: 'tmux.Window.Select',
      java: 'io.github.libtmux.Window.Window.select',
      csharp: 'LibTmux.Window.SelectAsync',
      cxx: 'libtmux::Window::select',
      swift: 'Server.select(_:)',
    },
  },
  'select-pane': {
    label: 'Make a pane active',
    symbols: {
      py: 'libtmux.Pane.select',
      ts: 'pane.Pane.select',
      rs: 'pane.Pane.select',
      go: 'tmux.Pane.Select',
      java: 'io.github.libtmux.Pane.Pane.select',
      csharp: 'LibTmux.Pane.SelectAsync',
      cxx: 'libtmux::Pane::select',
      swift: 'Server.select(_:)',
    },
  },
  'resize-pane': {
    label: 'Resize a pane',
    symbols: {
      py: 'libtmux.Pane.resize',
      ts: 'pane.Pane.resize',
      rs: 'pane.Pane.resize',
      go: 'tmux.Pane.Resize',
      java: 'io.github.libtmux.Pane.Pane.resize',
      csharp: 'LibTmux.Pane.ResizeAsync',
      swift: 'Server.resize(_:width:height:)',
    },
    absent: {
      cxx: 'no single call; `Pane::set_width` and `Pane::set_height` each send `resize-pane` for one dimension, and `Window::resize` resizes the window',
    },
  },
  'list-windows': {
    label: "List a session's windows",
    symbols: {
      scala: 'io.github.libtmux.scaladsl.Session.windows',
      kotlin: 'io.github.libtmux.kotlin.Session.windows',
      py: 'libtmux.Session.windows',
      ts: 'session.Session.windows',
      rs: 'session.Session.windows',
      go: 'tmux.Session.Windows',
      java: 'io.github.libtmux.Session.Session.windows',
      csharp: 'LibTmux.Session.Windows',
      cxx: 'libtmux::Session::windows',
      swift: 'Snapshot.windows(of:)',
    },
  },
  'list-panes': {
    label: "List a window's panes",
    symbols: {
      scala: 'io.github.libtmux.scaladsl.Window.panes',
      kotlin: 'io.github.libtmux.kotlin.Window.panes',
      py: 'libtmux.Window.panes',
      ts: 'window.Window.panes',
      rs: 'window.Window.panes',
      go: 'tmux.Window.Panes',
      java: 'io.github.libtmux.Window.Window.panes',
      csharp: 'LibTmux.Window.Panes',
      cxx: 'libtmux::Window::panes',
      swift: 'Snapshot.panes(of:)',
    },
  },
  'list-session-panes': {
    label: "List a session's panes",
    symbols: {
      py: 'libtmux.Session.panes',
      ts: 'session.Session.panes',
      rs: 'session.Session.panes',
      go: 'tmux.Session.Panes',
      csharp: 'LibTmux.Session.Panes',
      cxx: 'libtmux::Session::panes',
      swift: 'Snapshot.panes(of:)',
    },
    absent: {
      java: 'no direct accessor; traverse Session.windows and Window.panes',
    },
  },
  'list-server-windows': {
    label: "List the server's windows",
    symbols: {
      fsharp: 'LibTmux.FSharp.Server.windows',
      scala: 'io.github.libtmux.scaladsl.Server.windows',
      kotlin: 'io.github.libtmux.kotlin.Server.windows',
      py: 'libtmux.Server.windows',
      ts: 'server.Server.windows',
      rs: 'server.Server.windows',
      go: 'tmux.Server.Windows',
      java: 'io.github.libtmux.Server.Server.windows',
      csharp: 'LibTmux.Server.Windows',
      cxx: 'libtmux::Server::windows',
      swift: 'Server.windows()',
    },
  },
  'list-server-panes': {
    label: "List the server's panes",
    symbols: {
      fsharp: 'LibTmux.FSharp.Server.panes',
      scala: 'io.github.libtmux.scaladsl.Server.panes',
      kotlin: 'io.github.libtmux.kotlin.Server.panes',
      py: 'libtmux.Server.panes',
      ts: 'server.Server.panes',
      rs: 'server.Server.panes',
      go: 'tmux.Server.Panes',
      java: 'io.github.libtmux.Server.Server.panes',
      csharp: 'LibTmux.Server.Panes',
      cxx: 'libtmux::Server::panes',
      swift: 'Server.panes()',
    },
  },
  'active-window': {
    label: "The session's active window",
    symbols: {
      py: 'libtmux.Session.active_window',
      ts: 'session.Session.activeWindow',
      rs: 'session.Session.active_window',
      go: 'tmux.Session.ActiveWindow',
      java: 'io.github.libtmux.Session.Session.activeWindow',
      csharp: 'LibTmux.Session.ActiveWindow',
      cxx: 'libtmux::Session::active_window',
    },
    absent: {
      swift: 'no accessor; `Pane.isActive` is a flag on the pane, so the active one is found by filtering a listing',
    },
  },
  'active-pane': {
    label: "The window's active pane",
    symbols: {
      py: 'libtmux.Window.active_pane',
      ts: 'window.Window.activePane',
      rs: 'window.Window.active_pane',
      go: 'tmux.Window.ActivePane',
      java: 'io.github.libtmux.Window.Window.activePane',
      csharp: 'LibTmux.Window.ActivePane',
      cxx: 'libtmux::Window::active_pane',
    },
    absent: {
      swift: 'no accessor; `Pane.isActive` is a flag on the pane, so the active one is found by filtering a listing',
    },
  },
  'server-alive': {
    label: 'Whether the server is running',
    symbols: {
      py: 'libtmux.Server.is_alive',
      ts: 'server.Server.isAlive',
      rs: 'server.Server.is_alive',
      go: 'tmux.Server.IsAlive',
      java: 'io.github.libtmux.Server.Server.isAlive',
      csharp: 'LibTmux.Server.IsAliveAsync',
      cxx: 'libtmux::Server::is_alive',
      swift: 'Server.isRunning()',
    },
  },
  'server-options': {
    label: 'Read the options set on the server',
    symbols: {
      py: 'libtmux.Server.show_options',
      ts: 'server.Server.showOptions',
      rs: 'server.Server.options',
      go: 'tmux.Server.Options',
      java: 'io.github.libtmux.Server.Server.options',
      csharp: 'LibTmux.Server.Options',
      cxx: 'libtmux::ServerOptions::server',
      swift: 'Server.options(_:)',
    },
  },
  'session-options': {
    label: 'Read the options set on a session',
    symbols: {
      py: 'libtmux.Session.show_options',
      ts: 'session.Session.showOptions',
      rs: 'session.Session.options',
      go: 'tmux.Session.Options',
      java: 'io.github.libtmux.Session.Session.options',
      csharp: 'LibTmux.Session.Options',
      cxx: 'libtmux::Session::options',
      swift: 'Server.options(_:)',
    },
  },
  'window-options': {
    label: 'Read the options set on a window',
    symbols: {
      py: 'libtmux.Window.show_options',
      ts: 'window.Window.showOptions',
      rs: 'window.Window.options',
      go: 'tmux.Window.Options',
      java: 'io.github.libtmux.Window.Window.options',
      csharp: 'LibTmux.Window.Options',
      cxx: 'libtmux::Window::options',
      swift: 'Server.options(_:)',
    },
  },
  'pane-options': {
    label: 'Read the options set on a pane',
    symbols: {
      py: 'libtmux.Pane.show_options',
      ts: 'pane.Pane.showOptions',
      rs: 'pane.Pane.options',
      go: 'tmux.Pane.Options',
      java: 'io.github.libtmux.Pane.Pane.options',
      csharp: 'LibTmux.Pane.Options',
      cxx: 'libtmux::Pane::options',
      swift: 'Server.options(_:)',
    },
  },
  'server-option': {
    label: 'Read one server option',
    symbols: {
      py: 'libtmux.Server.show_option',
      rs: 'server.Server.typed_option',
      go: 'tmux.Server.RawOption',
      swift: 'Server.option(_:scope:)',
    },
    absent: {
      ts: 'no single-option read; `Server.showOptions` returns them all',
      java: 'reached through `Server.options`, whose `Options.get` reads one',
      csharp: 'reached through `Server.Options`, whose `TmuxOptions.GetAsync` reads one',
      cxx: 'no single-option read; `ServerOptions::server` returns them all',
    },
  },
  'session-option': {
    label: 'Read one session option',
    symbols: {
      py: 'libtmux.Session.show_option',
      rs: 'session.Session.typed_option',
      go: 'tmux.Session.RawOption',
      cxx: 'libtmux::Session::option',
      swift: 'Server.option(_:scope:)',
    },
    absent: {
      ts: 'no single-option read; `Session.showOptions` returns them all',
      java: 'reached through `Session.options`, whose `Options.get` reads one',
      csharp: 'reached through `Session.Options`, whose `TmuxOptions.GetAsync` reads one',
    },
  },
  'window-option': {
    label: 'Read one window option',
    symbols: {
      py: 'libtmux.Window.show_option',
      rs: 'window.Window.typed_option',
      go: 'tmux.Window.RawOption',
      cxx: 'libtmux::Window::option',
      swift: 'Server.option(_:scope:)',
    },
    absent: {
      ts: 'no single-option read; `Window.showOptions` returns them all',
      java: 'reached through `Window.options`, whose `Options.get` reads one',
      csharp: 'reached through `Window.Options`, whose `TmuxOptions.GetAsync` reads one',
    },
  },
  'pane-option': {
    label: 'Read one pane option',
    symbols: {
      py: 'libtmux.Pane.show_option',
      rs: 'pane.Pane.typed_option',
      go: 'tmux.Pane.RawOption',
      cxx: 'libtmux::Pane::option',
      swift: 'Server.option(_:scope:)',
    },
    absent: {
      ts: 'no single-option read; `Pane.showOptions` returns them all',
      java: 'reached through `Pane.options`, whose `Options.get` reads one',
      csharp: 'reached through `Pane.Options`, whose `TmuxOptions.GetAsync` reads one',
    },
  },
  'set-server-option': {
    label: 'Set a server option',
    symbols: {
      py: 'libtmux.Server.set_option',
      ts: 'server.Server.setOption',
      rs: 'server.Server.set_option',
      go: 'tmux.Server.SetOption',
      cxx: 'libtmux::ServerOptions::set_server',
      swift: 'Server.setOption(_:to:scope:)',
    },
    absent: {
      java: 'reached through `Server.options`, whose `Options` carries the write',
      csharp: 'reached through `Server.Options`, whose `TmuxOptions` carries the write',
    },
  },
  'set-session-option': {
    label: 'Set a session option',
    symbols: {
      py: 'libtmux.Session.set_option',
      ts: 'session.Session.setOption',
      rs: 'session.Session.set_option',
      go: 'tmux.Session.SetOption',
      cxx: 'libtmux::Session::set_option',
      swift: 'Server.setOption(_:to:scope:)',
    },
    absent: {
      java: 'reached through `Session.options`, whose `Options` carries the write',
      csharp: 'reached through `Session.Options`, whose `TmuxOptions` carries the write',
    },
  },
  'set-window-option': {
    label: 'Set a window option',
    symbols: {
      py: 'libtmux.Window.set_option',
      ts: 'window.Window.setOption',
      rs: 'window.Window.set_option',
      go: 'tmux.Window.SetOption',
      cxx: 'libtmux::Window::set_option',
      swift: 'Server.setOption(_:to:scope:)',
    },
    absent: {
      java: 'reached through `Window.options`, whose `Options` carries the write',
      csharp: 'reached through `Window.Options`, whose `TmuxOptions` carries the write',
    },
  },
  'set-pane-option': {
    label: 'Set a pane option',
    symbols: {
      py: 'libtmux.Pane.set_option',
      ts: 'pane.Pane.setOption',
      rs: 'pane.Pane.set_option',
      go: 'tmux.Pane.SetOption',
      cxx: 'libtmux::Pane::set_option',
      swift: 'Server.setOption(_:to:scope:)',
    },
    absent: {
      java: 'reached through `Pane.options`, whose `Options` carries the write',
      csharp: 'reached through `Pane.Options`, whose `TmuxOptions` carries the write',
    },
  },
  'unset-server-option': {
    label: 'Unset a server option',
    symbols: {
      py: 'libtmux.Server.unset_option',
      ts: 'server.Server.unsetOption',
      rs: 'server.Server.unset_option',
      go: 'tmux.Server.UnsetOption',
      swift: 'Server.unsetOption(_:scope:)',
    },
    absent: {
      java: 'reached through `Server.options`, whose `Options` carries the write',
      csharp: 'reached through `Server.Options`, whose `TmuxOptions` carries the write',
      cxx: 'no equivalent on `Server`',
    },
  },
  'unset-session-option': {
    label: 'Unset a session option',
    symbols: {
      py: 'libtmux.Session.unset_option',
      ts: 'session.Session.unsetOption',
      rs: 'session.Session.unset_option',
      go: 'tmux.Session.UnsetOption',
      cxx: 'libtmux::Session::unset_option',
      swift: 'Server.unsetOption(_:scope:)',
    },
    absent: {
      java: 'reached through `Session.options`, whose `Options` carries the write',
      csharp: 'reached through `Session.Options`, whose `TmuxOptions` carries the write',
    },
  },
  'unset-window-option': {
    label: 'Unset a window option',
    symbols: {
      py: 'libtmux.Window.unset_option',
      ts: 'window.Window.unsetOption',
      rs: 'window.Window.unset_option',
      go: 'tmux.Window.UnsetOption',
      cxx: 'libtmux::Window::unset_option',
      swift: 'Server.unsetOption(_:scope:)',
    },
    absent: {
      java: 'reached through `Window.options`, whose `Options` carries the write',
      csharp: 'reached through `Window.Options`, whose `TmuxOptions` carries the write',
    },
  },
  'unset-pane-option': {
    label: 'Unset a pane option',
    symbols: {
      py: 'libtmux.Pane.unset_option',
      ts: 'pane.Pane.unsetOption',
      rs: 'pane.Pane.unset_option',
      go: 'tmux.Pane.UnsetOption',
      cxx: 'libtmux::Pane::unset_option',
      swift: 'Server.unsetOption(_:scope:)',
    },
    absent: {
      java: 'reached through `Pane.options`, whose `Options` carries the write',
      csharp: 'reached through `Pane.Options`, whose `TmuxOptions` carries the write',
    },
  },
  'global-options': {
    label: 'Read the defaults every session inherits',
    symbols: {
      ts: 'server.Server.showGlobalOptions',
      java: 'io.github.libtmux.Server.Server.globalOptions',
      cxx: 'libtmux::ServerOptions::global',
    },
    absent: {
      py: 'no equivalent on `Server`',
      rs: 'no whole-table read; `Server.get_global_option` reads one',
      go: 'no equivalent on `Server`',
      csharp: 'no equivalent on `Server`',
      swift: 'no equivalent on `Server`',
    },
  },
  'set-global-option': {
    label: 'Set a default every session inherits',
    symbols: {
      ts: 'server.Server.setGlobalOption',
      rs: 'server.Server.set_global_option',
      cxx: 'libtmux::ServerOptions::set_global',
    },
    absent: {
      py: 'no equivalent on `Server`',
      go: 'no equivalent on `Server`',
      java: 'no equivalent on `Server`',
      csharp: 'no equivalent on `Server`',
      swift: 'no equivalent on `Server`',
    },
  },
  'server-hooks': {
    label: "Read the server's global hooks",
    symbols: {
      py: 'libtmux.Server.show_hooks',
      ts: 'server.Server.showHooks',
      rs: 'server.Server.hooks',
      java: 'io.github.libtmux.Server.Server.hooks',
      csharp: 'LibTmux.Server.Hooks',
      cxx: 'libtmux::ServerOptions::global_hooks',
      swift: 'Server.hooks(_:)',
    },
    absent: {
      go: 'reached through `Server.GlobalSessionScope` and `Server.GlobalWindowScope`, whose `Hooks` reads them',
    },
  },
  'session-hooks': {
    label: "Read a session's hooks",
    symbols: {
      py: 'libtmux.Session.show_hooks',
      ts: 'session.Session.showHooks',
      rs: 'session.Session.hooks',
      go: 'tmux.Session.Hooks',
      java: 'io.github.libtmux.Session.Session.hooks',
      csharp: 'LibTmux.Session.Hooks',
      cxx: 'libtmux::Session::hooks',
      swift: 'Server.hooks(_:)',
    },
  },
  'window-hooks': {
    label: "Read a window's hooks",
    symbols: {
      py: 'libtmux.Window.show_hooks',
      ts: 'window.Window.showHooks',
      go: 'tmux.Window.Hooks',
      java: 'io.github.libtmux.Window.Window.hooks',
      csharp: 'LibTmux.Window.Hooks',
    },
    absent: {
      rs: 'no whole-table read; `Window.hook` reads one',
      cxx: 'no equivalent on `Window`',
      swift: 'no window scope in `HookScope`',
    },
  },
  'pane-hooks': {
    label: "Read a pane's hooks",
    symbols: {
      py: 'libtmux.Pane.show_hooks',
      ts: 'pane.Pane.showHooks',
      go: 'tmux.Pane.Hooks',
      java: 'io.github.libtmux.Pane.Pane.hooks',
      csharp: 'LibTmux.Pane.Hooks',
    },
    absent: {
      rs: 'no whole-table read; `Pane.hook` reads one',
      cxx: 'no equivalent on `Pane`',
      swift: 'no pane scope in `HookScope`',
    },
  },
  'set-server-hook': {
    label: 'Bind a command to a global hook',
    symbols: {
      py: 'libtmux.Server.set_hook',
      ts: 'server.Server.setHook',
      rs: 'server.Server.set_hook',
      cxx: 'libtmux::ServerOptions::set_global_hook',
      swift: 'Server.setHook(_:to:at:in:)',
    },
    absent: {
      go: 'reached through `Server.GlobalSessionScope` and `Server.GlobalWindowScope`, whose `SetHook` carries the write',
      java: 'reached through `Server.hooks`, whose `Hooks` carries the write',
      csharp: 'reached through `Server.Hooks`, whose `TmuxHooks` carries the write',
    },
  },
  'set-session-hook': {
    label: 'Bind a command to a session hook',
    symbols: {
      py: 'libtmux.Session.set_hook',
      ts: 'session.Session.setHook',
      rs: 'session.Session.set_hook',
      go: 'tmux.Session.SetHook',
      cxx: 'libtmux::Session::set_hook',
      swift: 'Server.setHook(_:to:at:in:)',
    },
    absent: {
      java: 'reached through `Session.hooks`, whose `Hooks` carries the write',
      csharp: 'reached through `Session.Hooks`, whose `TmuxHooks` carries the write',
    },
  },
  'set-window-hook': {
    label: 'Bind a command to a window hook',
    symbols: {
      py: 'libtmux.Window.set_hook',
      ts: 'window.Window.setHook',
      rs: 'window.Window.set_hook',
      go: 'tmux.Window.SetHook',
    },
    absent: {
      java: 'reached through `Window.hooks`, whose `Hooks` carries the write',
      csharp: 'reached through `Window.Hooks`, whose `TmuxHooks` carries the write',
      cxx: 'no equivalent on `Window`',
      swift: 'no window scope in `HookScope`',
    },
  },
  'set-pane-hook': {
    label: 'Bind a command to a pane hook',
    symbols: {
      py: 'libtmux.Pane.set_hook',
      ts: 'pane.Pane.setHook',
      rs: 'pane.Pane.set_hook',
      go: 'tmux.Pane.SetHook',
    },
    absent: {
      java: 'reached through `Pane.hooks`, whose `Hooks` carries the write',
      csharp: 'reached through `Pane.Hooks`, whose `TmuxHooks` carries the write',
      cxx: 'no equivalent on `Pane`',
      swift: 'no pane scope in `HookScope`',
    },
  },
  'unset-server-hook': {
    label: 'Unbind a global hook',
    symbols: {
      py: 'libtmux.Server.unset_hook',
      ts: 'server.Server.unsetHook',
      rs: 'server.Server.unset_hook',
      swift: 'Server.unsetHook(_:in:)',
    },
    absent: {
      go: 'reached through `Server.GlobalSessionScope` and `Server.GlobalWindowScope`, whose `UnsetHook` carries the write',
      java: 'reached through `Server.hooks`, whose `Hooks` carries the write',
      csharp: 'reached through `Server.Hooks`, whose `TmuxHooks` carries the write',
      cxx: 'no equivalent on `Server`',
    },
  },
  'unset-session-hook': {
    label: 'Unbind a session hook',
    symbols: {
      py: 'libtmux.Session.unset_hook',
      ts: 'session.Session.unsetHook',
      rs: 'session.Session.unset_hook',
      go: 'tmux.Session.UnsetHook',
      swift: 'Server.unsetHook(_:in:)',
    },
    absent: {
      java: 'reached through `Session.hooks`, whose `Hooks` carries the write',
      csharp: 'reached through `Session.Hooks`, whose `TmuxHooks` carries the write',
      cxx: 'no equivalent on `Session`',
    },
  },
  'unset-window-hook': {
    label: 'Unbind a window hook',
    symbols: {
      py: 'libtmux.Window.unset_hook',
      ts: 'window.Window.unsetHook',
      rs: 'window.Window.unset_hook',
      go: 'tmux.Window.UnsetHook',
    },
    absent: {
      java: 'reached through `Window.hooks`, whose `Hooks` carries the write',
      csharp: 'reached through `Window.Hooks`, whose `TmuxHooks` carries the write',
      cxx: 'no equivalent on `Window`',
      swift: 'no window scope in `HookScope`',
    },
  },
  'unset-pane-hook': {
    label: 'Unbind a pane hook',
    symbols: {
      py: 'libtmux.Pane.unset_hook',
      ts: 'pane.Pane.unsetHook',
      rs: 'pane.Pane.unset_hook',
      go: 'tmux.Pane.UnsetHook',
    },
    absent: {
      java: 'reached through `Pane.hooks`, whose `Hooks` carries the write',
      csharp: 'reached through `Pane.Hooks`, whose `TmuxHooks` carries the write',
      cxx: 'no equivalent on `Pane`',
      swift: 'no pane scope in `HookScope`',
    },
  },
  'set-session-hooks': {
    label: 'Write a session hook and its indexed commands at once',
    symbols: {
      py: 'libtmux.Session.set_hooks',
      rs: 'session.Session.set_hooks',
      go: 'tmux.Session.SetHooks',
    },
    absent: {
      ts: 'no equivalent on `Session`',
      java: 'no equivalent on `Session`',
      csharp: 'reached through `Session.Hooks`, whose `TmuxHooks` carries the write',
      cxx: 'no equivalent on `Session`',
      swift: 'no equivalent on `Session`',
    },
  },
  'set-window-hooks': {
    label: 'Write a window hook and its indexed commands at once',
    symbols: {
      py: 'libtmux.Window.set_hooks',
      rs: 'window.Window.set_hooks',
      go: 'tmux.Window.SetHooks',
    },
    absent: {
      ts: 'no equivalent on `Window`',
      java: 'no equivalent on `Window`',
      csharp: 'reached through `Window.Hooks`, whose `TmuxHooks` carries the write',
      cxx: 'no equivalent on `Window`',
      swift: 'no equivalent on `Window`',
    },
  },
  'run-session-hook': {
    label: "Run a session hook's commands now",
    symbols: {
      py: 'libtmux.Session.run_hook',
      go: 'tmux.Session.RunHook',
      swift: 'Server.runHook(_:in:)',
    },
    absent: {
      ts: 'no equivalent on `Session`',
      rs: 'no equivalent on `Session`',
      java: 'reached through `Session.hooks`, whose `Hooks` runs the hook',
      csharp: 'reached through `Session.Hooks`, whose `TmuxHooks` runs the hook',
      cxx: 'no equivalent on `Session`',
    },
  },
  'run-window-hook': {
    label: "Run a window hook's commands now",
    symbols: {
      py: 'libtmux.Window.run_hook',
      go: 'tmux.Window.RunHook',
    },
    absent: {
      ts: 'no equivalent on `Window`',
      rs: 'no equivalent on `Window`',
      java: 'reached through `Window.hooks`, whose `Hooks` runs the hook',
      csharp: 'reached through `Window.Hooks`, whose `TmuxHooks` runs the hook',
      cxx: 'no equivalent on `Window`',
      swift: 'no window scope in `HookScope`',
    },
  },
  'run-pane-hook': {
    label: "Run a pane hook's commands now",
    symbols: {
      py: 'libtmux.Pane.run_hook',
      go: 'tmux.Pane.RunHook',
    },
    absent: {
      ts: 'no equivalent on `Pane`',
      rs: 'no equivalent on `Pane`',
      java: 'reached through `Pane.hooks`, whose `Hooks` runs the hook',
      csharp: 'reached through `Pane.Hooks`, whose `TmuxHooks` runs the hook',
      cxx: 'no equivalent on `Pane`',
      swift: 'no pane scope in `HookScope`',
    },
  },
  'server-environment': {
    label: "Read the server's global environment",
    symbols: {
      py: 'libtmux.Server.show_environment',
      ts: 'server.Server.showEnvironment',
      rs: 'server.Server.environment',
      go: 'tmux.Server.ShowEnvironment',
      csharp: 'LibTmux.Server.Environment',
      cxx: 'libtmux::ServerEnvironment::list',
      swift: 'Server.environment(_:)',
    },
    absent: {
      java: 'no equivalent on `Server`',
    },
  },
  'session-environment': {
    label: "Read a session's environment",
    symbols: {
      py: 'libtmux.Session.show_environment',
      ts: 'session.Session.showEnvironment',
      rs: 'session.Session.environment',
      go: 'tmux.Session.ShowEnvironment',
      csharp: 'LibTmux.Session.Environment',
      swift: 'Server.environment(_:)',
    },
    absent: {
      java: 'no equivalent on `Session`',
      cxx: 'no equivalent on `Session`',
    },
  },
  'set-server-environment': {
    label: "Set a variable in the server's environment",
    symbols: {
      py: 'libtmux.Server.set_environment',
      ts: 'server.Server.setEnvironment',
      rs: 'server.Server.set_environment',
      go: 'tmux.Server.SetEnvironment',
      cxx: 'libtmux::ServerEnvironment::set',
      swift: 'Server.setEnvironment(_:to:in:)',
    },
    absent: {
      java: 'no equivalent on `Server`',
      csharp: 'no equivalent on `Server`',
    },
  },
  'set-session-environment': {
    label: "Set a variable in a session's environment",
    symbols: {
      py: 'libtmux.Session.set_environment',
      ts: 'session.Session.setEnvironment',
      rs: 'session.Session.set_environment',
      go: 'tmux.Session.SetEnvironment',
      swift: 'Server.setEnvironment(_:to:in:)',
    },
    absent: {
      java: 'no equivalent on `Session`',
      csharp: 'no equivalent on `Session`',
      cxx: 'no equivalent on `Session`',
    },
  },
  'unset-server-environment': {
    label: "Unset a variable in the server's environment",
    symbols: {
      py: 'libtmux.Server.unset_environment',
      ts: 'server.Server.unsetEnvironment',
      rs: 'server.Server.unset_environment',
      go: 'tmux.Server.UnsetEnvironment',
      cxx: 'libtmux::ServerEnvironment::unset',
      swift: 'Server.unsetEnvironment(_:in:)',
    },
    absent: {
      java: 'no equivalent on `Server`',
      csharp: 'no equivalent on `Server`',
    },
  },
  'unset-session-environment': {
    label: "Unset a variable in a session's environment",
    symbols: {
      py: 'libtmux.Session.unset_environment',
      ts: 'session.Session.unsetEnvironment',
      rs: 'session.Session.unset_environment',
      go: 'tmux.Session.UnsetEnvironment',
      swift: 'Server.unsetEnvironment(_:in:)',
    },
    absent: {
      java: 'no equivalent on `Session`',
      csharp: 'no equivalent on `Session`',
      cxx: 'no equivalent on `Session`',
    },
  },
  'remove-server-environment': {
    label: 'Mark a variable so new processes start without it',
    symbols: {
      py: 'libtmux.Server.remove_environment',
      ts: 'server.Server.removeEnvironment',
      go: 'tmux.Server.RemoveEnvironment',
      cxx: 'libtmux::ServerEnvironment::remove',
      swift: 'Server.removeEnvironment(_:in:)',
    },
    absent: {
      rs: 'no equivalent on `Server`',
      java: 'no equivalent on `Server`',
      csharp: 'no equivalent on `Server`',
    },
  },
  'remove-session-environment': {
    label: 'Mark a session variable so new processes start without it',
    symbols: {
      py: 'libtmux.Session.remove_environment',
      ts: 'session.Session.removeEnvironment',
      go: 'tmux.Session.RemoveEnvironment',
      swift: 'Server.removeEnvironment(_:in:)',
    },
    absent: {
      rs: 'no equivalent on `Session`',
      java: 'no equivalent on `Session`',
      csharp: 'no equivalent on `Session`',
      cxx: 'no equivalent on `Session`',
    },
  },
  'list-buffers': {
    label: 'List the paste buffers',
    symbols: {
      py: 'libtmux.Server.list_buffers',
      ts: 'server.Server.listBuffers',
      rs: 'server.Server.buffer_names',
      go: 'tmux.Server.ListBuffers',
      java: 'io.github.libtmux.Server.Server.buffers',
      csharp: 'LibTmux.TmuxBuffers.GetAllAsync',
      cxx: 'libtmux::ServerBuffers::list',
      swift: 'Server.buffers()',
    },
  },
  'show-buffer': {
    label: "Read a paste buffer's contents",
    symbols: {
      py: 'libtmux.Server.show_buffer',
      ts: 'server.Server.showBuffer',
      rs: 'server.Server.buffer',
      go: 'tmux.Server.ShowBuffer',
      csharp: 'LibTmux.TmuxBuffers.GetAsync',
      cxx: 'libtmux::Buffer::contents',
      swift: 'Server.buffer(named:)',
    },
    notes: {
      cxx: 'A method of each `Buffer` that `ServerBuffers::list` returns, not of `Server`. It sends `show-buffer -b` with the buffer’s name, and is refused against psmux.',
    },
    absent: {
      java: 'no equivalent on `Server`',
    },
  },
  'set-buffer': {
    label: 'Put text into a paste buffer',
    symbols: {
      py: 'libtmux.Server.set_buffer',
      ts: 'server.Server.setBuffer',
      rs: 'server.Server.set_buffer',
      go: 'tmux.Server.SetBuffer',
      csharp: 'LibTmux.TmuxBuffers.SetAsync',
      cxx: 'libtmux::ServerBuffers::set',
      swift: 'Server.setBuffer(_:named:)',
    },
    absent: {
      java: 'no equivalent on `Server`',
    },
  },
  'delete-buffer': {
    label: 'Delete a paste buffer',
    symbols: {
      py: 'libtmux.Server.delete_buffer',
      ts: 'server.Server.deleteBuffer',
      rs: 'server.Server.delete_buffer',
      go: 'tmux.Server.DeleteBuffer',
      csharp: 'LibTmux.TmuxBuffers.DeleteAsync',
      cxx: 'libtmux::Buffer::remove',
      swift: 'Server.deleteBuffer(named:)',
    },
    notes: {
      cxx: 'A method of each `Buffer` that `ServerBuffers::list` returns, not of `Server`. It sends `delete-buffer -b` with the buffer’s name, and is refused before tmux 3.4 and against psmux.',
    },
    absent: {
      java: 'no equivalent on `Server`',
    },
  },
  'load-buffer': {
    label: 'Fill a paste buffer from a file',
    symbols: {
      py: 'libtmux.Server.load_buffer',
      ts: 'server.Server.loadBuffer',
      go: 'tmux.Server.LoadBuffer',
      csharp: 'LibTmux.TmuxBuffers.LoadAsync',
      cxx: 'libtmux::ServerBuffers::load',
      swift: 'Server.loadBuffer(from:named:)',
    },
    absent: {
      rs: 'no equivalent on `Server`',
      java: 'no equivalent on `Server`',
    },
  },
  'save-buffer': {
    label: 'Write a paste buffer to a file',
    symbols: {
      py: 'libtmux.Server.save_buffer',
      ts: 'server.Server.saveBuffer',
      go: 'tmux.Server.SaveBuffer',
      csharp: 'LibTmux.TmuxBuffers.SaveAsync',
      cxx: 'libtmux::ServerBuffers::save',
      swift: 'Server.saveBuffer(named:to:)',
    },
    absent: {
      rs: 'no equivalent on `Server`',
      java: 'no equivalent on `Server`',
    },
  },
  'has-session': {
    label: 'Whether a session with this name exists',
    symbols: {
      py: 'libtmux.Server.has_session',
      ts: 'server.Server.hasSession',
      rs: 'server.Server.has_session',
      go: 'tmux.Server.HasSession',
      java: 'io.github.libtmux.Server.Server.hasSession',
      csharp: 'LibTmux.Server.HasSessionAsync',
      swift: 'Server.hasSession(_:)',
    },
    absent: {
      cxx: 'no equivalent on `Server`',
    },
  },
  'run-shell': {
    label: 'Run a shell command through tmux',
    symbols: {
      py: 'libtmux.Server.run_shell',
      ts: 'server.Server.runShell',
      rs: 'server.Server.run_shell',
      go: 'tmux.Server.RunShell',
      java: 'io.github.libtmux.Shell.Shell.run',
      csharp: 'LibTmux.Server.RunShellAsync',
      cxx: 'libtmux::Server::run_shell',
    },
    absent: {
      swift: '`Server.run(_:in:)` types a command into a pane rather than running it on the host',
    },
  },
  'if-shell': {
    label: 'Run one tmux command or another, on a shell test',
    symbols: {
      py: 'libtmux.Server.if_shell',
      ts: 'server.Server.ifShell',
      go: 'tmux.Server.IfShell',
      java: 'io.github.libtmux.Shell.Shell.choose',
      csharp: 'LibTmux.Server.IfShellAsync',
    },
    absent: {
      rs: 'no equivalent on `Server`',
      cxx: 'no equivalent on `Server`',
      swift: 'no equivalent on `Server`',
    },
  },
  'list-commands': {
    label: 'List the commands this tmux understands',
    symbols: {
      py: 'libtmux.Server.list_commands',
      ts: 'server.Server.listCommands',
      go: 'tmux.Server.ListCommands',
      java: 'io.github.libtmux.Commands.Commands.list',
      csharp: 'LibTmux.Server.GetCommandsAsync',
      cxx: 'libtmux::Server::commands',
    },
    absent: {
      rs: 'no equivalent on `Server`',
      swift: 'no equivalent on `Server`',
    },
  },
  'list-keys': {
    label: 'List the key bindings',
    symbols: {
      py: 'libtmux.Server.list_keys',
      go: 'tmux.Server.ListKeys',
      java: 'io.github.libtmux.Keys.Keys.list',
      csharp: 'LibTmux.TmuxKeys.GetAllAsync',
    },
    absent: {
      ts: 'no equivalent on `Server`',
      rs: 'no equivalent on `Server`',
      cxx: 'no equivalent on `Server`',
      swift: 'no equivalent on `Server`',
    },
  },
  'bind-key': {
    label: 'Bind a key to a tmux command',
    symbols: {
      py: 'libtmux.Server.bind_key',
      rs: 'server.Server.bind_key',
      go: 'tmux.Server.BindKey',
      java: 'io.github.libtmux.Keys.Keys.bind',
      csharp: 'LibTmux.TmuxKeys.BindAsync',
      cxx: 'libtmux::ServerKeys::bind',
    },
    absent: {
      ts: 'no equivalent on `Server`',
      swift: 'no equivalent on `Server`',
    },
  },
  'unbind-key': {
    label: 'Unbind a key',
    symbols: {
      py: 'libtmux.Server.unbind_key',
      rs: 'server.Server.unbind_key',
      go: 'tmux.Server.UnbindKey',
      java: 'io.github.libtmux.Keys.Keys.unbind',
      csharp: 'LibTmux.TmuxKeys.UnbindAsync',
      cxx: 'libtmux::ServerKeys::unbind',
    },
    absent: {
      ts: 'no equivalent on `Server`',
      swift: 'no equivalent on `Server`',
    },
  },
  'show-messages': {
    label: "Read the server's message log",
    symbols: {
      py: 'libtmux.Server.show_messages',
      go: 'tmux.Server.ShowMessages',
      java: 'io.github.libtmux.MessageLog.MessageLog.lines',
      csharp: 'LibTmux.Server.GetMessagesAsync',
    },
    absent: {
      ts: 'no equivalent on `Server`',
      rs: 'no equivalent on `Server`',
      cxx: '`Server::show_message` posts a message rather than reading the log',
      swift: 'no equivalent on `Server`',
    },
  },
  'prompt-history': {
    label: 'Read what has been typed at command prompts',
    symbols: {
      py: 'libtmux.Server.show_prompt_history',
      rs: 'server.Server.prompt_history',
      go: 'tmux.Server.ShowPromptHistory',
      java: 'io.github.libtmux.Prompt.Prompt.history',
      csharp: 'LibTmux.Server.GetPromptHistoryAsync',
    },
    absent: {
      ts: 'no equivalent on `Server`',
      cxx: 'no equivalent on `Server`',
      swift: 'no equivalent on `Server`',
    },
  },
  'clear-prompt-history': {
    label: 'Forget what has been typed at command prompts',
    symbols: {
      py: 'libtmux.Server.clear_prompt_history',
      rs: 'server.Server.clear_prompt_history',
      go: 'tmux.Server.ClearPromptHistory',
      java: 'io.github.libtmux.Prompt.Prompt.clear',
      csharp: 'LibTmux.Server.ClearPromptHistoryAsync',
    },
    absent: {
      ts: 'no equivalent on `Server`',
      cxx: 'no equivalent on `Server`',
      swift: 'no equivalent on `Server`',
    },
  },
  'command-prompt': {
    label: 'Ask a client for input and run a command with it',
    symbols: {
      py: 'libtmux.Server.command_prompt',
      rs: 'server.Server.command_prompt',
      go: 'tmux.Server.CommandPrompt',
      csharp: 'LibTmux.Server.ShowCommandPromptAsync',
    },
    absent: {
      ts: 'no equivalent on `Server`',
      java: 'no equivalent on `Server`',
      cxx: 'no equivalent on `Server`',
      swift: 'no equivalent on `Server`',
    },
  },
  'confirm-before': {
    label: 'Ask a client to confirm before running a command',
    symbols: {
      py: 'libtmux.Server.confirm_before',
      go: 'tmux.Server.ConfirmBefore',
      csharp: 'LibTmux.Server.ConfirmBeforeAsync',
    },
    absent: {
      ts: 'no equivalent on `Server`',
      rs: 'no equivalent on `Server`',
      java: 'no equivalent on `Server`',
      cxx: 'no equivalent on `Server`',
      swift: 'no equivalent on `Server`',
    },
  },
  'display-menu': {
    label: 'Show a menu over a client',
    symbols: {
      py: 'libtmux.Server.display_menu',
      rs: 'server.Server.display_menu',
      go: 'tmux.Server.DisplayMenu',
    },
    absent: {
      ts: 'no equivalent on `Server`',
      java: 'no equivalent on `Server`',
      csharp: 'no equivalent on `Server`',
      cxx: 'no equivalent on `Server`',
      swift: 'no equivalent on `Server`',
    },
  },
  'server-display-message': {
    label: 'Show a message on a client',
    symbols: {
      py: 'libtmux.Server.display_message',
      go: 'tmux.Server.DisplayMessage',
      csharp: 'LibTmux.Server.DisplayMessageAsync',
      cxx: 'libtmux::Server::show_message',
    },
    absent: {
      ts: 'no equivalent on `Server`',
      rs: 'no equivalent on `Server`',
      java: 'no equivalent on `Server`',
      swift: 'no equivalent on `Server`',
    },
  },
  'detach-client': {
    label: 'Detach one client',
    symbols: {
      py: 'libtmux.Server.detach_client',
      go: 'tmux.Server.DetachClient',
      csharp: 'LibTmux.Server.DetachClientAsync',
      swift: 'Server.detach(_:)',
      cxx: 'libtmux::Client::detach',
    },
    notes: {
      cxx: 'A method of each `Client` that `Server::clients` returns, not of `Server`. It sends `detach-client -t` with the client’s name, and is refused against psmux.',
    },
    absent: {
      ts: 'no equivalent on `Server`',
      rs: 'no equivalent on `Server`',
      java: 'no equivalent on `Server`',
    },
  },
  'detach-all-clients': {
    label: 'Detach every client on the server',
    symbols: {
      py: 'libtmux.Server.detach_all_clients',
      go: 'tmux.Server.DetachAllClients',
      csharp: 'LibTmux.Server.DetachAllClientsAsync',
    },
    absent: {
      ts: 'no equivalent on `Server`',
      rs: 'no equivalent on `Server`',
      java: 'no equivalent on `Server`',
      cxx: 'no equivalent on `Server`',
      swift: 'no equivalent on `Server`',
    },
  },
  'lock-server': {
    label: 'Lock every client attached to the server',
    symbols: {
      py: 'libtmux.Server.lock_server',
      rs: 'server.Server.lock_all',
      go: 'tmux.Server.LockServer',
      java: 'io.github.libtmux.Server.Server.lock',
      csharp: 'LibTmux.Server.LockAsync',
    },
    absent: {
      ts: 'no equivalent on `Server`',
      cxx: 'no equivalent on `Server`',
      swift: 'no equivalent on `Server`',
    },
  },
  'lock-client': {
    label: 'Lock one client',
    symbols: {
      py: 'libtmux.Server.lock_client',
      go: 'tmux.Server.LockClient',
      csharp: 'LibTmux.Server.LockClientAsync',
    },
    absent: {
      ts: 'no equivalent on `Server`',
      rs: 'no equivalent on `Server`',
      java: 'no equivalent on `Server`',
      cxx: 'no equivalent on `Server`',
      swift: 'no equivalent on `Server`',
    },
  },
  'suspend-client': {
    label: 'Suspend one client',
    symbols: {
      py: 'libtmux.Server.suspend_client',
      go: 'tmux.Server.SuspendClient',
      csharp: 'LibTmux.Server.SuspendClientAsync',
    },
    absent: {
      ts: 'no equivalent on `Server`',
      rs: 'no equivalent on `Server`',
      java: 'no equivalent on `Server`',
      cxx: 'no equivalent on `Server`',
      swift: 'no equivalent on `Server`',
    },
  },
  'refresh-client': {
    label: "Redraw a client's display",
    symbols: {
      py: 'libtmux.Server.refresh_client',
      go: 'tmux.Server.RefreshClient',
      csharp: 'LibTmux.Server.RefreshClientAsync',
      cxx: 'libtmux::Client::refresh',
    },
    notes: {
      cxx: 'A method of each `Client` that `Server::clients` returns, not of `Server`. It sends `refresh-client -t` with the client’s name, and is refused against psmux.',
    },
    absent: {
      ts: 'no equivalent on `Server`',
      rs: 'no equivalent on `Server`',
      java: 'no equivalent on `Server`',
      swift: 'no equivalent on `Server`',
    },
  },
  'switch-client': {
    label: 'Switch a client to another session',
    symbols: {
      py: 'libtmux.Server.switch_client',
      go: 'tmux.Server.SwitchClient',
      csharp: 'LibTmux.Server.SwitchClientAsync',
      cxx: 'libtmux::Client::switch_to',
    },
    notes: {
      cxx: 'A method of each `Client` that `Server::clients` returns, not of `Server`. It sends `switch-client -c` with the client’s name and `-t` with the session, refuses a session from another server, and is refused against psmux.',
    },
    absent: {
      ts: 'no equivalent on `Server`',
      rs: 'no equivalent on `Server`',
      java: 'no equivalent on `Server`',
      swift: 'no equivalent on `Server`',
    },
  },
  'kill-session-by-name': {
    label: 'End a session named from the server',
    symbols: {
      py: 'libtmux.Server.kill_session',
      go: 'tmux.Server.KillSession',
      java: 'io.github.libtmux.Server.Server.killSession',
      csharp: 'LibTmux.Server.KillSessionAsync',
    },
    absent: {
      ts: 'no equivalent on `Server`',
      rs: 'no equivalent on `Server`',
      cxx: 'no equivalent on `Server`',
      swift: 'no equivalent on `Server`',
    },
  },
  'raise-if-dead': {
    label: 'Fail unless the server is answering',
    symbols: {
      py: 'libtmux.Server.raise_if_dead',
      ts: 'server.Server.checkAlive',
      go: 'tmux.Server.CheckAlive',
      java: 'io.github.libtmux.Server.Server.requireAlive',
      csharp: 'LibTmux.Server.ThrowIfDeadAsync',
      cxx: 'libtmux::Server::check_alive',
    },
    absent: {
      rs: 'no equivalent on `Server`',
      swift: 'no equivalent on `Server`',
    },
  },
  'start-server': {
    label: 'Start the server without creating a session',
    symbols: {
      py: 'libtmux.Server.start_server',
      rs: 'server.Server.start',
      go: 'tmux.Server.Start',
      csharp: 'LibTmux.Server.StartServerAsync',
      swift: 'Server.startServer()',
    },
    absent: {
      ts: 'no equivalent on `Server`',
      java: 'no equivalent on `Server`',
      cxx: 'no equivalent on `Server`',
    },
  },
  'server-version': {
    label: 'Which tmux this server runs',
    symbols: {
      ts: 'server.Server.version',
      go: 'tmux.Server.Version',
      java: 'io.github.libtmux.Server.Server.version',
      csharp: 'LibTmux.Server.Version',
      swift: 'Server.version()',
      cxx: 'libtmux::Server::tmux_version',
    },
    notes: {
      cxx: 'Reads the daemon’s `#{version}` when one answers, and otherwise runs `tmux -V` on the executable that would start one. On Windows it runs only `tmux -V`.',
    },
    absent: {
      py: 'no equivalent on `Server`',
      rs: 'no equivalent on `Server`',
    },
  },
  'snapshot': {
    label: 'Capture the tmux hierarchy',
    symbols: {
      scala: 'io.github.libtmux.scaladsl.Server.snapshot',
      kotlin: 'io.github.libtmux.kotlin.Server.snapshot',
      ts: 'server.Server.snapshot',
      go: 'tmux.Server.Snapshot',
      java: 'io.github.libtmux.Server.Server.snapshot',
      csharp: 'LibTmux.Server.CaptureSnapshotAsync',
      rs: 'server.Server.hierarchy',
      cxx: 'libtmux::Server::snapshot',
      swift: 'Server.snapshot()',
    },
    notes: {
      rs: 'Fetches the whole hierarchy with `list-sessions`, `list-windows -a` and `list-panes -a`, and stitches the rows by winlink. The three listings are separate commands, so the capture is not an atomic transaction.',
      cxx: 'Captures sessions, windows and panes into a `ServerSnapshot` with three listings: `list-sessions`, `list-windows -a` and `list-panes -a`. On Windows, against psmux, it lists windows and panes one session at a time. The listings are separate commands, so a change between them can leave an entity without its parent or child; the capture is not an atomic transaction.',
    },
    absent: {
      py: 'no equivalent on `Server`',
    },
  },
  'server-cmd': {
    label: 'Run a tmux command this port does not model',
    symbols: {
      py: 'libtmux.Server.cmd',
      ts: 'server.Server.cmd',
      rs: 'server.Server.cmd',
      go: 'tmux.Server.Cmd',
      java: 'io.github.libtmux.Server.Server.cmd',
      cxx: 'libtmux::Server::run',
    },
    notes: {
      cxx: 'Takes a `CommandRequest`, the arguments of one tmux command, and returns its standard output.',
    },
    absent: {
      csharp: 'no equivalent on `Server`',
      swift: 'no equivalent on `Server`',
    },
  },
  'session-cmd': {
    label: 'Run a tmux command addressed at a session',
    symbols: {
      py: 'libtmux.Session.cmd',
      ts: 'session.Session.cmd',
      rs: 'session.Session.cmd',
      go: 'tmux.Session.Cmd',
    },
    absent: {
      java: 'no equivalent on `Session`',
      csharp: 'no equivalent on `Session`',
      cxx: 'no equivalent on `Session`',
      swift: 'no equivalent on `Session`',
    },
  },
  'window-cmd': {
    label: 'Run a tmux command addressed at a window',
    symbols: {
      py: 'libtmux.Window.cmd',
      ts: 'window.Window.cmd',
      rs: 'window.Window.cmd',
      go: 'tmux.Window.Cmd',
    },
    absent: {
      java: 'no equivalent on `Window`',
      csharp: 'no equivalent on `Window`',
      cxx: 'no equivalent on `Window`',
      swift: 'no equivalent on `Window`',
    },
  },
  'pane-cmd': {
    label: 'Run a tmux command addressed at a pane',
    symbols: {
      py: 'libtmux.Pane.cmd',
      ts: 'pane.Pane.cmd',
      rs: 'pane.Pane.cmd',
      go: 'tmux.Pane.Cmd',
    },
    absent: {
      java: 'no equivalent on `Pane`',
      csharp: 'no equivalent on `Pane`',
      cxx: 'no equivalent on `Pane`',
      swift: 'no equivalent on `Pane`',
    },
  },
  'chain-commands': {
    label: 'Run several commands in one tmux invocation',
    symbols: {
      rs: 'server.Server.chain',
      java: 'io.github.libtmux.Server.Server.chain',
      csharp: 'LibTmux.Server.Chain',
      cxx: 'libtmux::Server::run_chain',
    },
    absent: {
      py: 'no equivalent on `Server`',
      ts: 'no equivalent on `Server`',
      go: 'no equivalent on `Server`',
      swift: 'no equivalent on `Server`',
    },
  },
  'wait-for': {
    label: 'Wait for, signal or lock a channel',
    symbols: {
      py: 'libtmux.Server.wait_for',
      rs: 'server.Server.wait_for_channel',
      go: 'tmux.Server.WaitFor',
      csharp: 'LibTmux.Server.WaitForAsync',
      cxx: 'libtmux::Server::wait_for',
      swift: 'Server.wait(for:)',
    },
    absent: {
      ts: 'no equivalent on `Server`',
      java: 'no equivalent on `Server`',
    },
  },
  'server-from-env': {
    label: 'The server this process is running inside',
    symbols: {
      py: 'libtmux.Server.from_env',
      rs: 'server.Server.from_env',
      csharp: 'LibTmux.Server.FromEnvironment',
      cxx: 'libtmux::Server::from_env',
    },
    absent: {
      ts: 'no equivalent on `Server`',
      go: 'no equivalent on `Server`',
      java: 'no equivalent on `Server`',
      swift: 'no equivalent on `Server`',
    },
  },
  'session-from-env': {
    label: 'The session this process is running inside',
    symbols: {
      py: 'libtmux.Session.from_env',
      ts: 'session.Session.fromEnv',
      rs: 'session.Session.from_env',
      csharp: 'LibTmux.Session.FromEnvironmentAsync',
    },
    absent: {
      go: 'no equivalent on `Session`',
      java: 'no equivalent on `Session`',
      cxx: 'no equivalent on `Session`',
      swift: 'no equivalent on `Session`',
    },
  },
  'config-file': {
    label: 'The configuration file this server was pointed at',
    symbols: {
      py: 'libtmux.Server.config_file',
      ts: 'server.Server.configFile',
      rs: 'server.Server.config_file',
      go: 'tmux.Server.ConfigFile',
    },
    absent: {
      java: 'no equivalent on `Server`',
      csharp: 'no equivalent on `Server`',
      cxx: 'no equivalent on `Server`',
      swift: 'no equivalent on `Server`',
    },
  },
  'socket-path': {
    label: 'The socket path this server addresses',
    symbols: {
      py: 'libtmux.Server.socket_path',
      ts: 'server.Server.socketPath',
      rs: 'server.Server.socket_path',
      go: 'tmux.Server.SocketPath',
      cxx: 'libtmux::Server::socket_path',
    },
    absent: {
      java: 'no equivalent on `Server`',
      csharp: 'no equivalent on `Server`',
      swift: 'no equivalent on `Server`',
    },
  },
  'attached-sessions': {
    label: 'List the sessions a client is attached to',
    symbols: {
      py: 'libtmux.Server.attached_sessions',
      rs: 'server.Server.attached_sessions',
      java: 'io.github.libtmux.Server.Server.attachedSessions',
      csharp: 'LibTmux.Server.GetAttachedSessionsAsync',
    },
    absent: {
      ts: 'no equivalent on `Server`',
      go: 'no equivalent on `Server`',
      cxx: 'no equivalent on `Server`',
      swift: 'no equivalent on `Server`',
    },
  },
  'get-session': {
    label: 'Look one session up by target',
    symbols: {
      rs: 'server.Server.session',
      go: 'tmux.Server.Session',
      csharp: 'LibTmux.Server.GetSessionAsync',
      cxx: 'libtmux::Server::session',
    },
    absent: {
      py: 'no equivalent on `Server`',
      ts: 'no equivalent on `Server`',
      java: 'no equivalent on `Server`',
      swift: 'no equivalent on `Server`',
    },
  },
  'get-window': {
    label: 'Look one window up by target',
    symbols: {
      rs: 'server.Server.window_by_id',
      go: 'tmux.Server.Window',
      csharp: 'LibTmux.Server.GetWindowAsync',
      cxx: 'libtmux::Server::window',
    },
    absent: {
      py: 'no equivalent on `Server`',
      ts: 'no equivalent on `Server`',
      java: 'no equivalent on `Server`',
      swift: 'no equivalent on `Server`',
    },
  },
  'get-pane': {
    label: 'Look one pane up by target',
    symbols: {
      rs: 'server.Server.pane_by_id',
      go: 'tmux.Server.Pane',
      csharp: 'LibTmux.Server.GetPaneAsync',
      cxx: 'libtmux::Server::pane',
    },
    absent: {
      py: 'no equivalent on `Server`',
      ts: 'no equivalent on `Server`',
      java: 'no equivalent on `Server`',
      swift: 'no equivalent on `Server`',
    },
  },
  'search-sessions': {
    label: 'Filter the sessions with a tmux expression',
    symbols: {
      py: 'libtmux.Server.search_sessions',
      go: 'tmux.Server.SearchSessions',
      csharp: 'LibTmux.Server.SearchSessionsAsync',
    },
    absent: {
      ts: 'no equivalent on `Server`',
      rs: 'no equivalent on `Server`',
      java: 'no equivalent on `Server`',
      cxx: 'no equivalent on `Server`',
      swift: 'no equivalent on `Server`',
    },
  },
  'search-server-windows': {
    label: 'Filter every window with a tmux expression',
    symbols: {
      py: 'libtmux.Server.search_windows',
      go: 'tmux.Server.SearchWindows',
      csharp: 'LibTmux.Server.SearchWindowsAsync',
    },
    absent: {
      ts: 'no equivalent on `Server`',
      rs: 'no equivalent on `Server`',
      java: 'no equivalent on `Server`',
      cxx: 'no equivalent on `Server`',
      swift: 'no equivalent on `Server`',
    },
  },
  'search-server-panes': {
    label: 'Filter every pane with a tmux expression',
    symbols: {
      py: 'libtmux.Server.search_panes',
      go: 'tmux.Server.SearchPanes',
      csharp: 'LibTmux.Server.SearchPanesAsync',
    },
    absent: {
      ts: 'no equivalent on `Server`',
      rs: 'no equivalent on `Server`',
      java: 'no equivalent on `Server`',
      cxx: 'no equivalent on `Server`',
      swift: 'no equivalent on `Server`',
    },
  },
  'search-session-windows': {
    label: "Filter a session's windows with a tmux expression",
    symbols: {
      py: 'libtmux.Session.search_windows',
      rs: 'session.Session.search_windows',
      go: 'tmux.Session.SearchWindows',
      csharp: 'LibTmux.Session.SearchWindowsAsync',
    },
    absent: {
      ts: 'no equivalent on `Session`',
      java: 'no equivalent on `Session`',
      cxx: 'no equivalent on `Session`',
      swift: 'no equivalent on `Session`',
    },
  },
  'search-session-panes': {
    label: "Filter a session's panes with a tmux expression",
    symbols: {
      py: 'libtmux.Session.search_panes',
      go: 'tmux.Session.SearchPanes',
      csharp: 'LibTmux.Session.SearchPanesAsync',
    },
    absent: {
      ts: 'no equivalent on `Session`',
      rs: 'no equivalent on `Session`',
      java: 'no equivalent on `Session`',
      cxx: 'no equivalent on `Session`',
      swift: 'no equivalent on `Session`',
    },
  },
  'search-window-panes': {
    label: "Filter a window's panes with a tmux expression",
    symbols: {
      py: 'libtmux.Window.search_panes',
      rs: 'window.Window.search_panes',
      go: 'tmux.Window.SearchPanes',
      csharp: 'LibTmux.Window.SearchPanesAsync',
    },
    absent: {
      ts: 'no equivalent on `Window`',
      java: 'no equivalent on `Window`',
      cxx: 'no equivalent on `Window`',
      swift: 'no equivalent on `Window`',
    },
  },
  selection: {
    label: 'An ordered local selection of captured objects',
    symbols: {
      py: 'libtmux._internal.query_list.QueryList',
      ts: 'selection.Selection',
      java: 'io.github.libtmux.query.Selections.Selections',
      fsharp: 'LibTmux.FSharp.Selection',
      ruby: 'LibTmux::Selection',
      lua: 'libtmux.Selection',
      lisp: 'libtmux.query:query-set',
      elixir: 'LibTmux.Selection',
      erlang: 'tmux_select',
      julia: 'LibTmux.Selection',
      perl: 'LibTmux::Selection',
      raku: 'LibTmux::Selection::Selection',
    },
    variants: {
      erlang: ['t:tmux_select:t/1', 't:tmux_select:t/0'],
      perl: [
        'LibTmux::SessionSelection',
        'LibTmux::WindowSelection',
        'LibTmux::WindowLinkSelection',
        'LibTmux::PaneSelection',
        'LibTmux::ClientSelection',
      ],
      raku: [
        'LibTmux::Model::SessionSelection',
        'LibTmux::Model::WindowSelection',
        'LibTmux::Model::WindowLinkSelection',
        'LibTmux::Model::PaneSelection',
        'LibTmux::Model::ClientSelection',
        'LibTmux::Model::BufferSelection',
        'LibTmux::Model::SessionGroupSelection',
      ],
    },
    notes: {
      java: 'Static cardinality helpers over ordinary Java iterables; captured listings return standard collections.',
      erlang: 'Module and opaque selection type for ordered captured rows without I/O.',
    },
    absent: {
      rs: 'Captured listings return standard Rust vectors and slices paired with `QueryIteratorExt` adapters.',
      go: 'Captured listings return plain slices operated on locally by `tmuxq` helpers.',
      csharp: 'Captured queries return `QueryResult` collections without a separate selection wrapper type.',
      cxx: 'Captured listings return standard ranges combined with range adaptors and cardinality helpers.',
      swift: 'Captured listings return standard Swift arrays extended with `Sequence` cardinality helpers.',
      kotlin: 'Captured listings return standard Kotlin lists filtered with `Iterable.filter`.',
      scala: 'Captured listings return standard Scala vectors with `IterableOnce` extensions for `matching` and cardinality.',
      clojure: 'Captured listings use persistent Clojure collections with `matching`, `exactly-one`, and `one-or-none`.',
      haskell: 'Queries return standard Haskell lists alongside `LibTmux.Query` helpers.',
      ocaml: 'Captured listings return standard OCaml sequences and lists alongside `Libtmux.Query` helpers.',
      powershell: 'Cmdlets stream native objects directly through PowerShell pipelines.',
    },
  },
  'filter-selection': {
    label: 'Filter captured objects locally',
    symbols: {
      py: 'libtmux._internal.query_list.QueryList.filter',
      ts: 'selection.Selection.filter',
      rs: 'query.QueryIteratorExt.matching',
      go: 'tmuxq.Where',
      csharp: 'LibTmux.Query.QueryExtensions.Matching',
      cxx: 'libtmux::tmuxq::matching',
      swift: 'Sequence.filter(_:)',
      ruby: 'LibTmux::Selection#filter',
      lua: 'libtmux.Selection:filter',
      kotlin: 'io.github.libtmux.kotlin.Iterable.filter',
      scala: 'io.github.libtmux.scaladsl.IterableOnce.matching',
      fsharp: 'LibTmux.FSharp.Query.matching',
      clojure: 'libtmux.data/matching',
      lisp: 'libtmux.query:matching',
      elixir: 'LibTmux.Selection.filter/2',
      erlang: 'tmux_select:filter/2',
      haskell: 'LibTmux.Query#v:matching',
      julia: 'LibTmux.Base.filter',
      ocaml: 'Libtmux.Query.matching',
      perl: 'LibTmux::Selection::grep',
      powershell: 'LibTmux\\Select-TmuxSession',
      raku: 'LibTmux::Selection::Selection.filter',
    },
    variants: {
      ts: ['selection.Selection.where'],
      rs: ['query.QueryIteratorExt.matching_owned'],
      go: ['tmuxq.Matching', 'tmuxq.WhereSeq', 'tmuxq.MatchingSeq'],
      cxx: ['libtmux::matching'],
      ruby: ['LibTmux::Selection#where', 'LibTmux::Selection#select', 'LibTmux::Selection#find_all'],
      lua: ['libtmux.Selection:where', 'libtmux.query.filter', 'libtmux.query.where'],
      fsharp: ['LibTmux.FSharp.Query.where'],
      lisp: ['libtmux.query:where'],
      elixir: ['LibTmux.Selection.where/2'],
      erlang: ['tmux_select:where/2', 'tmux_select:try_where/2', 'tmux_select:matching/2'],
      perl: [
        'LibTmux::Selection::where',
        'LibTmux::SessionSelection::grep',
        'LibTmux::WindowSelection::grep',
        'LibTmux::WindowLinkSelection::grep',
        'LibTmux::PaneSelection::grep',
        'LibTmux::ClientSelection::grep',
        'LibTmux::SessionSelection::where',
        'LibTmux::WindowSelection::where',
        'LibTmux::WindowLinkSelection::where',
        'LibTmux::PaneSelection::where',
        'LibTmux::ClientSelection::where',
      ],
      powershell: ['LibTmux\\Select-TmuxWindow', 'LibTmux\\Select-TmuxPane'],
      raku: [
        'LibTmux::Selection::Selection.where',
        'LibTmux::Model::SessionSelection.filter',
        'LibTmux::Model::WindowSelection.filter',
        'LibTmux::Model::WindowLinkSelection.filter',
        'LibTmux::Model::PaneSelection.filter',
        'LibTmux::Model::ClientSelection.filter',
        'LibTmux::Model::BufferSelection.filter',
        'LibTmux::Model::SessionGroupSelection.filter',
        'LibTmux::Model::SessionSelection.where',
        'LibTmux::Model::WindowSelection.where',
        'LibTmux::Model::WindowLinkSelection.where',
        'LibTmux::Model::PaneSelection.where',
        'LibTmux::Model::ClientSelection.where',
        'LibTmux::Model::BufferSelection.where',
        'LibTmux::Model::SessionGroupSelection.where',
      ],
    },
    notes: {
      ts: 'Selection.filter runs a JavaScript predicate; Selection.where evaluates declarative criteria locally.',
      ruby: 'Selection#filter runs a Ruby block; Selection#where evaluates declarative criteria locally.',
      elixir: 'Selection.filter/2 runs a local predicate function; Selection.where/2 evaluates portable criteria.',
      erlang: 'tmux_select:filter/2 runs a local Boolean function; where/2 and matching/2 evaluate portable criteria.',
      powershell: 'Filter captured native objects per entity with Select-TmuxSession, Select-TmuxWindow, or Select-TmuxPane.',
    },
    absent: {
      java: 'No wrapper method; pass a `FilterExpr` predicate to standard Java stream filtering.',
    },
  },
  'select-one': {
    label: 'Require a single matching object',
    symbols: {
      py: 'libtmux._internal.query_list.QueryList.get',
      ts: 'selection.Selection.one',
      rs: 'query.QueryIteratorExt.exactly_one',
      go: 'tmuxq.ExactlyOne',
      java: 'io.github.libtmux.query.Selections.Selections.exactlyOne',
      cxx: 'libtmux::exactly_one',
      swift: 'Sequence.exactlyOne(_:)',
      ruby: 'LibTmux::Selection#one',
      lua: 'libtmux.Selection:one',
      scala: 'io.github.libtmux.scaladsl.query.IterableOnce.exactlyOne',
      fsharp: 'LibTmux.FSharp.Selection.exactlyOne',
      clojure: 'libtmux.data/exactly-one',
      lisp: 'libtmux.query:one',
      elixir: 'LibTmux.Selection.one/2',
      erlang: 'tmux_select:one/1',
      haskell: 'LibTmux.Query#v:exactlyOne',
      julia: 'LibTmux.onlymatch',
      ocaml: 'Libtmux.Query.exactly_one',
      perl: 'LibTmux::Selection::one',
      raku: 'LibTmux::Selection::Selection.single',
    },
    variants: {
      go: ['tmuxq.ExactlyOneSeq'],
      cxx: ['libtmux::exactly_one_owned'],
      lua: ['libtmux.query.one'],
      fsharp: ['LibTmux.FSharp.Query.exactlyOne'],
      elixir: ['LibTmux.Selection.one!/2'],
      erlang: ['tmux_select:one/2', 'tmux_select:one_or_error/1', 'tmux_select:one_or_error/2'],
      perl: [
        'LibTmux::SessionSelection::one',
        'LibTmux::WindowSelection::one',
        'LibTmux::WindowLinkSelection::one',
        'LibTmux::PaneSelection::one',
        'LibTmux::ClientSelection::one',
      ],
      raku: [
        'LibTmux::Model::SessionSelection.single',
        'LibTmux::Model::WindowSelection.single',
        'LibTmux::Model::WindowLinkSelection.single',
        'LibTmux::Model::PaneSelection.single',
        'LibTmux::Model::ClientSelection.single',
        'LibTmux::Model::BufferSelection.single',
        'LibTmux::Model::SessionGroupSelection.single',
      ],
    },
    notes: {
      raku: 'Use Selection.single for exact cardinality; Selection.one constructs a native Raku junction.',
    },
    absent: {
      csharp: 'Use standard .NET single-item checks on `QueryResult`.',
      kotlin: 'Use Kotlin `single` or Java `Selections.exactlyOne`.',
      powershell: 'Pass `-ExactlyOne` to `Select-TmuxSession`, `Select-TmuxWindow`, or `Select-TmuxPane`.',
    },
  },
  'select-at-most-one': {
    label: 'Allow zero or one matching object',
    symbols: {
      ts: 'selection.Selection.oneOrUndefined',
      rs: 'query.QueryIteratorExt.one_or_none',
      java: 'io.github.libtmux.query.Selections.Selections.oneOrEmpty',
      swift: 'Sequence.oneOrNil(_:)',
      ruby: 'LibTmux::Selection#one_or_nil',
      lua: 'libtmux.Selection:one_or_nil',
      scala: 'io.github.libtmux.scaladsl.query.IterableOnce.atMostOne',
      fsharp: 'LibTmux.FSharp.Query.atMostOne',
      clojure: 'libtmux.data/one-or-none',
      lisp: 'libtmux.query:one-or-none',
      elixir: 'LibTmux.Selection.one_or_nil/2',
      erlang: 'tmux_select:one_or_none/1',
      haskell: 'LibTmux.Query#v:atMostOne',
      ocaml: 'Libtmux.Query.one_or_none',
      perl: 'LibTmux::Selection::one_or_undef',
      raku: 'LibTmux::Selection::Selection.single-or-nil',
    },
    variants: {
      lua: ['libtmux.query.one_or_nil'],
      elixir: ['LibTmux.Selection.one_or_nil!/2'],
      erlang: ['tmux_select:one_or_none/2'],
      perl: [
        'LibTmux::SessionSelection::one_or_undef',
        'LibTmux::WindowSelection::one_or_undef',
        'LibTmux::WindowLinkSelection::one_or_undef',
        'LibTmux::PaneSelection::one_or_undef',
        'LibTmux::ClientSelection::one_or_undef',
      ],
      raku: [
        'LibTmux::Model::SessionSelection.single-or-nil',
        'LibTmux::Model::WindowSelection.single-or-nil',
        'LibTmux::Model::WindowLinkSelection.single-or-nil',
        'LibTmux::Model::PaneSelection.single-or-nil',
        'LibTmux::Model::ClientSelection.single-or-nil',
        'LibTmux::Model::BufferSelection.single-or-nil',
        'LibTmux::Model::SessionGroupSelection.single-or-nil',
      ],
    },
    absent: {
      py: '`QueryList.get` accepts a `default` argument for zero matches while still raising on multiple matches.',
      go: '`tmuxq.ExactlyOne` distinguishes `ErrNoMatch` from `ErrMultipleMatches`.',
      csharp: 'Use standard .NET single-or-default checks on `QueryResult`.',
      cxx: '`exactly_one` returns a `CardinalityError` distinguishing empty from multiple matches.',
      kotlin: 'Use Kotlin `singleOrNull` or Java `Selections.oneOrEmpty`.',
      julia: '`onlymatch` requires a single match; check emptiness before calling it or handle `NoMatchError`.',
      powershell: 'Inspect the filtered pipeline count; `-ExactlyOne` requires one match.',
    },
  },
  'session-id': {
    label: "A session's stable tmux id",
    symbols: {
      py: 'libtmux.Session.id',
      rs: 'session.Session.id',
      go: 'tmux.Session.ID',
      java: 'io.github.libtmux.Session.Session.id',
      csharp: 'LibTmux.Session.Id',
      cxx: 'libtmux::Session::id',
      swift: 'Session.id',
    },
    absent: {
      ts: "no accessor; the field is read from `Session.format`, tmux's own row",
    },
  },
  'window-id': {
    label: "A window's stable tmux id",
    symbols: {
      py: 'libtmux.Window.id',
      rs: 'window.Window.id',
      go: 'tmux.Window.ID',
      java: 'io.github.libtmux.Window.Window.id',
      csharp: 'LibTmux.Window.Id',
      cxx: 'libtmux::Window::id',
      swift: 'Window.id',
    },
    absent: {
      ts: "no accessor; the field is read from `Window.format`, tmux's own row",
    },
  },
  'pane-id': {
    label: "A pane's stable tmux id",
    symbols: {
      py: 'libtmux.Pane.id',
      rs: 'pane.Pane.id',
      go: 'tmux.Pane.ID',
      java: 'io.github.libtmux.Pane.Pane.id',
      csharp: 'LibTmux.Pane.Id',
      cxx: 'libtmux::Pane::id',
      swift: 'Pane.id',
    },
    absent: {
      ts: "no accessor; the field is read from `Pane.format`, tmux's own row",
    },
  },
  'session-name': {
    label: "A session's name",
    symbols: {
      py: 'libtmux.Session.name',
      rs: 'session.Session.name',
      go: 'tmux.Session.Name',
      java: 'io.github.libtmux.Session.Session.name',
      csharp: 'LibTmux.Session.Name',
      cxx: 'libtmux::Session::name',
      swift: 'Session.name',
    },
    absent: {
      ts: "no accessor; the field is read from `Session.format`, tmux's own row",
    },
  },
  'window-name': {
    label: "A window's name",
    symbols: {
      py: 'libtmux.Window.name',
      rs: 'window.Window.name',
      go: 'tmux.Window.Name',
      java: 'io.github.libtmux.Window.Window.name',
      csharp: 'LibTmux.Window.Name',
      cxx: 'libtmux::Window::name',
      swift: 'Window.name',
    },
    absent: {
      ts: "no accessor; the field is read from `Window.format`, tmux's own row",
    },
  },
  'window-index': {
    label: "A window's index in its session",
    symbols: {
      py: 'libtmux.Window.index',
      rs: 'window.Window.index',
      go: 'tmux.Window.Index',
      java: 'io.github.libtmux.Window.Window.index',
      csharp: 'LibTmux.Window.Index',
      cxx: 'libtmux::Window::index',
    },
    absent: {
      ts: "no accessor; the field is read from `Window.format`, tmux's own row",
      swift: 'no equivalent on `Window`',
    },
  },
  'pane-index': {
    label: "A pane's index in its window",
    symbols: {
      py: 'libtmux.Pane.index',
      rs: 'pane.Pane.index',
      go: 'tmux.Pane.Index',
      java: 'io.github.libtmux.Pane.Pane.index',
      csharp: 'LibTmux.Pane.Index',
      cxx: 'libtmux::Pane::index',
      swift: 'Pane.index',
    },
    absent: {
      ts: "no accessor; the field is read from `Pane.format`, tmux's own row",
    },
  },
  'window-height': {
    label: "A window's height in cells",
    symbols: {
      py: 'libtmux.Window.height',
      rs: 'window.Window.height',
      go: 'tmux.Window.Height',
      csharp: 'LibTmux.Window.Height',
      cxx: 'libtmux::Window::height',
      swift: 'Window.height',
    },
    absent: {
      ts: "no accessor; the field is read from `Window.format`, tmux's own row",
      java: 'no equivalent on `Window`',
    },
  },
  'window-width': {
    label: "A window's width in cells",
    symbols: {
      py: 'libtmux.Window.width',
      rs: 'window.Window.width',
      go: 'tmux.Window.Width',
      csharp: 'LibTmux.Window.Width',
      cxx: 'libtmux::Window::width',
      swift: 'Window.width',
    },
    absent: {
      ts: "no accessor; the field is read from `Window.format`, tmux's own row",
      java: 'no equivalent on `Window`',
    },
  },
  'pane-height': {
    label: "A pane's height in cells",
    symbols: {
      py: 'libtmux.Pane.height',
      rs: 'pane.Pane.height',
      go: 'tmux.Pane.Height',
      csharp: 'LibTmux.Pane.Height',
      cxx: 'libtmux::Pane::height',
      swift: 'Pane.height',
    },
    absent: {
      ts: "no accessor; the field is read from `Pane.format`, tmux's own row",
      java: 'no equivalent on `Pane`',
    },
  },
  'pane-width': {
    label: "A pane's width in cells",
    symbols: {
      py: 'libtmux.Pane.width',
      rs: 'pane.Pane.width',
      go: 'tmux.Pane.Width',
      csharp: 'LibTmux.Pane.Width',
      cxx: 'libtmux::Pane::width',
      swift: 'Pane.width',
    },
    absent: {
      ts: "no accessor; the field is read from `Pane.format`, tmux's own row",
      java: 'no equivalent on `Pane`',
    },
  },
  'pane-title': {
    label: "A pane's title",
    symbols: {
      py: 'libtmux.Pane.title',
      rs: 'pane.Pane.title',
      go: 'tmux.Pane.Title',
      java: 'io.github.libtmux.Pane.Pane.title',
      csharp: 'LibTmux.Pane.Title',
      cxx: 'libtmux::Pane::title',
    },
    absent: {
      ts: "no accessor; the field is read from `Pane.format`, tmux's own row",
      swift: 'no equivalent on `Pane`',
    },
  },
  'window-active': {
    label: 'Whether this was the active window when captured',
    symbols: {
      py: 'libtmux.Window.window_active',
      rs: 'window.Window.is_active',
      go: 'tmux.Window.Active',
      java: 'io.github.libtmux.Window.Window.active',
      cxx: 'libtmux::Window::active',
    },
    absent: {
      ts: "no accessor; the field is read from `Window.format`, tmux's own row",
      csharp: 'no equivalent on `Window`',
      swift: 'no equivalent on `Window`',
    },
  },
  'pane-active': {
    label: 'Whether this was the active pane when captured',
    symbols: {
      py: 'libtmux.Pane.pane_active',
      rs: 'pane.Pane.is_active',
      go: 'tmux.Pane.Active',
      java: 'io.github.libtmux.Pane.Pane.active',
      cxx: 'libtmux::Pane::active',
      swift: 'Pane.isActive',
    },
    absent: {
      ts: "no accessor; the field is read from `Pane.format`, tmux's own row",
      csharp: 'no equivalent on `Pane`',
    },
  },
  'session-attached': {
    label: 'Whether a client was attached when captured',
    symbols: {
      py: 'libtmux.Session.session_attached',
      rs: 'session.Session.is_attached',
      go: 'tmux.Session.Attached',
      java: 'io.github.libtmux.Session.Session.attached',
      csharp: 'LibTmux.Session.Attached',
      cxx: 'libtmux::Session::attached',
      swift: 'Session.isAttached',
    },
    absent: {
      ts: "no accessor; the field is read from `Session.format`, tmux's own row",
    },
  },
  'session-created': {
    label: 'When the session was created',
    symbols: {
      py: 'libtmux.Session.session_created',
      rs: 'session.Session.created',
      go: 'tmux.Session.Created',
      cxx: 'libtmux::Session::created',
      swift: 'Session.createdAt',
    },
    absent: {
      ts: 'no equivalent on `Session`',
      java: 'no equivalent on `Session`',
      csharp: 'no equivalent on `Session`',
    },
  },
  'session-path': {
    label: 'The directory a new window in this session starts in',
    symbols: {
      rs: 'session.Session.path',
      go: 'tmux.Session.Path',
      cxx: 'libtmux::Session::path',
    },
    absent: {
      py: 'no equivalent on `Session`',
      ts: 'no equivalent on `Session`',
      java: 'no equivalent on `Session`',
      csharp: 'no equivalent on `Session`',
      swift: 'no equivalent on `Session`',
    },
  },
  'session-window-count': {
    label: 'How many windows the session holds',
    symbols: {
      rs: 'session.Session.window_count',
      go: 'tmux.Session.WindowCount',
      cxx: 'libtmux::Session::window_count',
      swift: 'Session.windowCount',
    },
    absent: {
      py: 'no equivalent on `Session`',
      ts: 'no equivalent on `Session`',
      java: 'no equivalent on `Session`',
      csharp: 'no equivalent on `Session`',
    },
  },
  'window-pane-count': {
    label: 'How many panes the window holds',
    symbols: {
      rs: 'window.Window.pane_count',
      go: 'tmux.Window.PaneCount',
      cxx: 'libtmux::Window::pane_count',
      swift: 'Window.paneCount',
    },
    absent: {
      py: 'no equivalent on `Window`',
      ts: 'no equivalent on `Window`',
      java: 'no equivalent on `Window`',
      csharp: 'no equivalent on `Window`',
    },
  },
  'window-layout': {
    label: "tmux's own description of a window's layout",
    symbols: {
      py: 'libtmux.Window.window_layout',
      rs: 'window.Window.layout',
      go: 'tmux.Window.Layout',
      java: 'io.github.libtmux.Window.Window.layout',
      cxx: 'libtmux::Window::layout',
    },
    absent: {
      ts: 'no equivalent on `Window`',
      csharp: 'no equivalent on `Window`',
      swift: 'no equivalent on `Window`',
    },
  },
  'pane-current-command': {
    label: 'The command tmux reports running in a pane',
    symbols: {
      py: 'libtmux.Pane.pane_current_command',
      rs: 'pane.Pane.current_command',
      go: 'tmux.Pane.CurrentCommand',
      java: 'io.github.libtmux.Pane.Pane.currentCommand',
      cxx: 'libtmux::Pane::command',
      swift: 'Pane.currentCommand',
    },
    absent: {
      ts: 'no equivalent on `Pane`',
      csharp: 'no equivalent on `Pane`',
    },
  },
  'pane-current-path': {
    label: "A pane process's working directory",
    symbols: {
      py: 'libtmux.Pane.pane_current_path',
      rs: 'pane.Pane.current_path',
      go: 'tmux.Pane.CurrentPath',
      java: 'io.github.libtmux.Pane.Pane.currentPath',
      swift: 'Pane.currentPath',
      cxx: 'libtmux::Pane::path',
    },
    absent: {
      ts: 'no equivalent on `Pane`',
      csharp: 'no equivalent on `Pane`',
    },
  },
  'pane-pid': {
    label: 'The process id of the program in a pane',
    symbols: {
      py: 'libtmux.Pane.pid',
      rs: 'pane.Pane.pid',
      java: 'io.github.libtmux.Pane.Pane.pid',
      cxx: 'libtmux::Pane::pid',
    },
    absent: {
      ts: 'no equivalent on `Pane`',
      go: 'no equivalent on `Pane`',
      csharp: 'no equivalent on `Pane`',
      swift: 'no equivalent on `Pane`',
    },
  },
  'pane-tty': {
    label: "A pane's controlling terminal",
    symbols: {
      rs: 'pane.Pane.tty',
      go: 'tmux.Pane.TTY',
      cxx: 'libtmux::Pane::tty',
    },
    absent: {
      py: 'no equivalent on `Pane`',
      ts: 'no equivalent on `Pane`',
      java: 'no equivalent on `Pane`',
      csharp: 'no equivalent on `Pane`',
      swift: 'no equivalent on `Pane`',
    },
  },
  'pane-at-top': {
    label: 'Whether a pane touches the top of its window',
    symbols: {
      py: 'libtmux.Pane.at_top',
      rs: 'pane.Pane.is_at_top',
      go: 'tmux.FormatValues.PaneAtTop',
      csharp: 'LibTmux.Pane.AtTop',
      cxx: 'libtmux::Pane::at_top',
      swift: 'Pane.isAtTop',
    },
    absent: {
      ts: 'no equivalent on `Pane`',
      java: 'no equivalent on `Pane`',
    },
  },
  'pane-at-bottom': {
    label: 'Whether a pane touches the bottom of its window',
    symbols: {
      py: 'libtmux.Pane.at_bottom',
      rs: 'pane.Pane.is_at_bottom',
      go: 'tmux.FormatValues.PaneAtBottom',
      csharp: 'LibTmux.Pane.AtBottom',
      cxx: 'libtmux::Pane::at_bottom',
      swift: 'Pane.isAtBottom',
    },
    absent: {
      ts: 'no equivalent on `Pane`',
      java: 'no equivalent on `Pane`',
    },
  },
  'pane-at-left': {
    label: 'Whether a pane touches the left of its window',
    symbols: {
      py: 'libtmux.Pane.at_left',
      rs: 'pane.Pane.is_at_left',
      go: 'tmux.FormatValues.PaneAtLeft',
      csharp: 'LibTmux.Pane.AtLeft',
      cxx: 'libtmux::Pane::at_left',
      swift: 'Pane.isAtLeft',
    },
    absent: {
      ts: 'no equivalent on `Pane`',
      java: 'no equivalent on `Pane`',
    },
  },
  'pane-at-right': {
    label: 'Whether a pane touches the right of its window',
    symbols: {
      py: 'libtmux.Pane.at_right',
      rs: 'pane.Pane.is_at_right',
      go: 'tmux.FormatValues.PaneAtRight',
      csharp: 'LibTmux.Pane.AtRight',
      cxx: 'libtmux::Pane::at_right',
      swift: 'Pane.isAtRight',
    },
    absent: {
      ts: 'no equivalent on `Pane`',
      java: 'no equivalent on `Pane`',
    },
  },
  'pane-window-id': {
    label: 'The id of the window holding a pane',
    symbols: {
      py: 'libtmux.Pane.window_id',
      rs: 'pane.Pane.window_id',
      go: 'tmux.Pane.WindowID',
      cxx: 'libtmux::Pane::window_id',
      swift: 'Pane.windowID',
    },
    absent: {
      ts: 'no equivalent on `Pane`',
      java: 'no equivalent on `Pane`',
      csharp: 'no equivalent on `Pane`',
    },
  },
  'pane-session-id': {
    label: 'The id of the session a pane was reached through',
    symbols: {
      py: 'libtmux.Pane.session_id',
      rs: 'pane.Pane.session_id',
      go: 'tmux.Pane.SessionID',
      cxx: 'libtmux::Pane::session_id',
    },
    absent: {
      ts: 'no equivalent on `Pane`',
      java: 'no equivalent on `Pane`',
      csharp: 'no equivalent on `Pane`',
      swift: 'no equivalent on `Pane`',
    },
  },
  'window-session-id': {
    label: 'The id of the session a window was reached through',
    symbols: {
      py: 'libtmux.Window.session_id',
      rs: 'window.Window.session_id',
      go: 'tmux.Window.SessionID',
      cxx: 'libtmux::Window::session_id',
    },
    absent: {
      ts: 'no equivalent on `Window`',
      java: 'no equivalent on `Window`',
      csharp: 'no equivalent on `Window`',
      swift: 'no equivalent on `Window`',
    },
  },
  'pane-session': {
    label: 'The session containing a pane',
    parentObject: 'session',
    symbols: {
      py: 'libtmux.Pane.session',
      ts: 'pane.Pane.session',
      rs: 'pane.Pane.session',
      go: 'tmux.Pane.Session',
      csharp: 'LibTmux.Pane.Session',
      cxx: 'libtmux::Pane::session',
    },
    variants: { go: ['tmux.Pane.ResolveSession'] },
    absent: {
      java: 'no equivalent on `Pane`',
      swift: 'no equivalent on `Pane`',
    },
  },
  'session-server': {
    label: 'The server a session lives on',
    parentObject: 'server',
    symbols: {
      kotlin: 'io.github.libtmux.kotlin.Session.server',
      scala: 'io.github.libtmux.scaladsl.Session.server',
      py: 'libtmux.Session.server',
      ts: 'session.Session.server',
      go: 'tmux.Session.Server',
      java: 'io.github.libtmux.Session.Session.server',
      csharp: 'LibTmux.Session.Server',
      cxx: 'libtmux::detail::Row::server',
    },
    inheritedBy: { cxx: ['libtmux::Session'] },
    absent: {
      rs: 'no equivalent on `Session`',
      swift: 'no equivalent on `Session`',
    },
  },
  'window-server': {
    label: 'The server a window lives on',
    parentObject: 'server',
    symbols: {
      kotlin: 'io.github.libtmux.kotlin.Window.server',
      scala: 'io.github.libtmux.scaladsl.Window.server',
      py: 'libtmux.Window.server',
      ts: 'window.Window.server',
      go: 'tmux.Window.Server',
      java: 'io.github.libtmux.Window.Window.server',
      csharp: 'LibTmux.Window.Server',
      cxx: 'libtmux::detail::Row::server',
    },
    inheritedBy: { cxx: ['libtmux::Window'] },
    variants: { ruby: ['LibTmux::WindowLink#server'] },
    absent: {
      rs: 'no equivalent on `Window`',
      swift: 'no equivalent on `Window`',
    },
  },
  'pane-server': {
    label: 'The server a pane lives on',
    parentObject: 'server',
    symbols: {
      kotlin: 'io.github.libtmux.kotlin.Pane.server',
      scala: 'io.github.libtmux.scaladsl.Pane.server',
      py: 'libtmux.Pane.server',
      ts: 'pane.Pane.server',
      go: 'tmux.Pane.Server',
      java: 'io.github.libtmux.Pane.Pane.server',
      csharp: 'LibTmux.Pane.Server',
      cxx: 'libtmux::detail::Row::server',
    },
    inheritedBy: { cxx: ['libtmux::Pane'] },
    absent: {
      rs: 'no equivalent on `Pane`',
      swift: 'no equivalent on `Pane`',
    },
  },
  'client-server': {
    label: 'The server a client is connected to',
    parentObject: 'server',
    symbols: {
      py: 'libtmux.Client.server',
      ts: 'client.Client.server',
      go: 'tmux.Client.Server',
      java: 'io.github.libtmux.Client.Client.server',
      kotlin: 'io.github.libtmux.kotlin.Client.server',
      scala: 'io.github.libtmux.scaladsl.Client.server',
      csharp: 'LibTmux.Client.Server',
      cxx: 'libtmux::detail::Row::server',
    },
    inheritedBy: { cxx: ['libtmux::Client'] },
    absent: {
      rs: 'no public server accessor on `Client`',
      swift: 'Client is a captured value without a server handle',
    },
  },
  'client-session': {
    label: 'The session a client is attached to',
    parentObject: 'session',
    symbols: {
      ts: 'client.Client.session',
      rs: 'client.Client.attached_session',
      go: 'tmux.Client.AttachedSession',
      java: 'io.github.libtmux.Client.Client.session',
      kotlin: 'io.github.libtmux.kotlin.Client.session',
      scala: 'io.github.libtmux.scaladsl.Client.session',
      csharp: 'LibTmux.Client.GetAttachedSessionAsync',
      cxx: 'libtmux::Client::session',
      ruby: 'LibTmux::ClientSnapshot#session',
      lua: 'libtmux.SnapshotClient.session',
    },
    absent: {
      py: 'client_session is a session name, not a Session object',
      swift: 'the relationship is resolved through Snapshot.session(of:)',
    },
  },
  'window-link-window': {
    label: 'The window represented by a window placement',
    parentObject: 'window',
    symbols: {
      ruby: 'LibTmux::WindowLink#window',
      lua: 'libtmux.SnapshotWindowLink.window',
      swift: 'WindowAppearance.window',
    },
    variants: { ruby: ['LibTmux::WindowLinkSnapshot#window'] },
    absent: {
      py: 'Window itself carries the session placement',
      ts: 'Window itself carries the session placement',
      rs: 'Window itself carries the session placement',
      go: 'Window itself carries the session placement',
      java: 'Window itself carries the session placement',
      csharp: 'Window itself carries the session placement',
      cxx: 'Window itself carries the session placement',
    },
  },
  'linked-sessions': {
    label: 'Every session a window is linked into',
    symbols: {
      py: 'libtmux.Window.linked_sessions',
      ts: 'window.Window.linkedSessions',
      rs: 'window.Window.linked_sessions',
      go: 'tmux.Window.LinkedSessions',
      csharp: 'LibTmux.Window.LinkedSessions',
    },
    absent: {
      java: 'no equivalent on `Window`',
      cxx: '`Window::linked_sessions` counts them rather than listing them',
      swift: 'no equivalent on `Window`',
    },
  },
  'session-active-pane': {
    label: "The active pane of a session's active window",
    symbols: {
      py: 'libtmux.Session.active_pane',
      ts: 'session.Session.activePane',
      go: 'tmux.Session.ActivePane',
      java: 'io.github.libtmux.Session.Session.activePane',
      csharp: 'LibTmux.Session.ActivePane',
      cxx: 'libtmux::Session::active_pane',
    },
    absent: {
      rs: 'no equivalent on `Session`',
      swift: 'no equivalent on `Session`',
    },
  },
  'refresh-session': {
    label: 'Read a session again',
    symbols: {
      py: 'libtmux.Session.refresh',
      ts: 'session.Session.refreshed',
      rs: 'session.Session.refresh',
      go: 'tmux.Session.Refresh',
      java: 'io.github.libtmux.Session.Session.refresh',
      csharp: 'LibTmux.Session.RefreshAsync',
      cxx: 'libtmux::Session::refresh',
    },
    absent: {
      swift: 'reads are snapshots; `Server.snapshot()` takes a new one rather than refreshing a handle',
    },
  },
  'refresh-window': {
    label: 'Read a window again',
    symbols: {
      py: 'libtmux.Window.refresh',
      ts: 'window.Window.refreshed',
      rs: 'window.Window.refresh',
      go: 'tmux.Window.Refresh',
      java: 'io.github.libtmux.Window.Window.refresh',
      csharp: 'LibTmux.Window.RefreshAsync',
      cxx: 'libtmux::Window::refresh',
    },
    absent: {
      swift: 'reads are snapshots; `Server.snapshot()` takes a new one rather than refreshing a handle',
    },
  },
  'refresh-pane': {
    label: 'Read a pane again',
    symbols: {
      py: 'libtmux.Pane.refresh',
      ts: 'pane.Pane.refreshed',
      rs: 'pane.Pane.refresh',
      go: 'tmux.Pane.Refresh',
      java: 'io.github.libtmux.Pane.Pane.refresh',
      csharp: 'LibTmux.Pane.RefreshAsync',
      cxx: 'libtmux::Pane::refresh',
    },
    absent: {
      swift: 'reads are snapshots; `Server.snapshot()` takes a new one rather than refreshing a handle',
    },
  },
  'next-layout': {
    label: "Apply a window's next layout preset",
    symbols: {
      py: 'libtmux.Window.next_layout',
      ts: 'window.Window.nextLayout',
      rs: 'window.Window.next_layout',
      go: 'tmux.Window.NextLayout',
      java: 'io.github.libtmux.Window.Window.nextLayout',
      csharp: 'LibTmux.Window.SelectNextLayoutAsync',
      cxx: 'libtmux::Window::next_layout',
      swift: 'Server.nextLayout(_:)',
    },
  },
  'previous-layout': {
    label: "Apply a window's previous layout preset",
    symbols: {
      py: 'libtmux.Window.previous_layout',
      ts: 'window.Window.previousLayout',
      rs: 'window.Window.previous_layout',
      go: 'tmux.Window.PreviousLayout',
      csharp: 'LibTmux.Window.SelectPreviousLayoutAsync',
      cxx: 'libtmux::Window::previous_layout',
      swift: 'Server.previousLayout(_:)',
    },
    absent: {
      java: '`Window.applyLayout` restores a named layout; there is no previous step',
    },
  },
  'resize-window': {
    label: 'Resize a window',
    symbols: {
      py: 'libtmux.Window.resize',
      ts: 'window.Window.resize',
      rs: 'window.Window.resize',
      go: 'tmux.Window.Resize',
      java: 'io.github.libtmux.Window.Window.resizeTo',
      csharp: 'LibTmux.Window.ResizeAsync',
      cxx: 'libtmux::Window::resize',
    },
    absent: {
      swift: 'both `Server.resize` overloads size a pane, not a window',
    },
  },
  'respawn-window': {
    label: "Restart the command in a window's active pane",
    symbols: {
      py: 'libtmux.Window.respawn',
      ts: 'window.Window.respawn',
      rs: 'window.Window.respawn',
      go: 'tmux.Window.Respawn',
      java: 'io.github.libtmux.Window.Window.respawn',
      csharp: 'LibTmux.Window.RespawnAsync',
    },
    absent: {
      cxx: 'no equivalent on `Window`',
      swift: 'no equivalent on `Window`',
    },
  },
  'link-window': {
    label: 'Link a window into another session',
    symbols: {
      py: 'libtmux.Window.link',
      ts: 'window.Window.link',
      rs: 'window.Window.link_to',
      go: 'tmux.Window.Link',
      java: 'io.github.libtmux.Window.Window.linkTo',
      csharp: 'LibTmux.Window.LinkAsync',
      cxx: 'libtmux::Window::link_to',
      swift: 'Server.link(_:into:)',
    },
  },
  'move-window': {
    label: 'Move a window to another session or index',
    symbols: {
      py: 'libtmux.Window.move_window',
      ts: 'window.Window.move',
      rs: 'window.Window.move_to',
      go: 'tmux.Window.Move',
      java: 'io.github.libtmux.Window.Window.moveTo',
      csharp: 'LibTmux.Window.MoveAsync',
      cxx: 'libtmux::Window::move_to',
      swift: 'Server.move(_:to:at:)',
    },
  },
  'swap-window': {
    label: 'Exchange two windows',
    symbols: {
      py: 'libtmux.Window.swap',
      ts: 'window.Window.swapWith',
      rs: 'window.Window.swap_with',
      go: 'tmux.Window.Swap',
      csharp: 'LibTmux.Window.SwapAsync',
      cxx: 'libtmux::Window::swap_with',
      swift: 'Server.swap(_:with:)',
    },
    absent: {
      java: 'no equivalent on `Window`',
    },
  },
  'select-pane-in-window': {
    label: 'Make a pane of a window active',
    symbols: {
      py: 'libtmux.Window.select_pane',
      go: 'tmux.Window.SelectPane',
      csharp: 'LibTmux.Window.SelectPaneAsync',
    },
    absent: {
      ts: 'no equivalent on `Window`',
      rs: 'no equivalent on `Window`',
      java: 'no equivalent on `Window`',
      cxx: 'no equivalent on `Window`',
      swift: 'no equivalent on `Window`',
    },
  },
  'last-pane': {
    label: 'Return to the pane that was active before',
    symbols: {
      py: 'libtmux.Window.last_pane',
      rs: 'window.Window.last_pane',
      go: 'tmux.Window.LastPane',
      csharp: 'LibTmux.Window.SelectLastPaneAsync',
      cxx: 'libtmux::Window::select_last_pane',
      swift: 'Server.selectLastPane(in:)',
    },
    absent: {
      ts: 'no equivalent on `Window`',
      java: 'no equivalent on `Window`',
    },
  },
  'window-display-message': {
    label: 'Show a message on the client viewing a window',
    symbols: {
      py: 'libtmux.Window.display_message',
      rs: 'window.Window.display',
      go: 'tmux.Window.DisplayMessage',
      csharp: 'LibTmux.Window.DisplayMessageAsync',
      cxx: 'libtmux::Window::show_message',
    },
    absent: {
      ts: 'no equivalent on `Window`',
      java: 'no equivalent on `Window`',
      swift: 'no equivalent on `Window`',
    },
  },
  'select-window-in-session': {
    label: 'Make a window of a session active',
    symbols: {
      py: 'libtmux.Session.select_window',
      ts: 'session.Session.selectWindow',
      go: 'tmux.Session.SelectWindow',
      java: 'io.github.libtmux.Session.Session.selectWindow',
      csharp: 'LibTmux.Session.SelectWindowAsync',
    },
    absent: {
      rs: 'no equivalent on `Session`',
      cxx: 'no equivalent on `Session`',
      swift: 'no equivalent on `Session`',
    },
  },
  'next-window': {
    label: 'Move to the next window of a session',
    symbols: {
      py: 'libtmux.Session.next_window',
      rs: 'session.Session.next_window',
      go: 'tmux.Session.NextWindow',
      java: 'io.github.libtmux.Session.Session.nextWindow',
      csharp: 'LibTmux.Session.SelectNextWindowAsync',
      cxx: 'libtmux::Session::select_next_window',
      swift: 'Server.selectNextWindow(in:)',
    },
    absent: {
      ts: '`Session.selectWindow` takes `next`, `previous` or `last`',
    },
  },
  'previous-window': {
    label: 'Move to the previous window of a session',
    symbols: {
      py: 'libtmux.Session.previous_window',
      rs: 'session.Session.previous_window',
      go: 'tmux.Session.PreviousWindow',
      java: 'io.github.libtmux.Session.Session.previousWindow',
      csharp: 'LibTmux.Session.SelectPreviousWindowAsync',
      cxx: 'libtmux::Session::select_previous_window',
      swift: 'Server.selectPreviousWindow(in:)',
    },
    absent: {
      ts: '`Session.selectWindow` takes `next`, `previous` or `last`',
    },
  },
  'last-window': {
    label: 'Return to the window that was active before',
    symbols: {
      py: 'libtmux.Session.last_window',
      rs: 'session.Session.last_window',
      go: 'tmux.Session.LastWindow',
      java: 'io.github.libtmux.Session.Session.lastWindow',
      csharp: 'LibTmux.Session.SelectLastWindowAsync',
      cxx: 'libtmux::Session::select_last_window',
      swift: 'Server.selectLastWindow(in:)',
    },
    absent: {
      ts: '`Session.selectWindow` takes `next`, `previous` or `last`',
    },
  },
  'kill-window-by-target': {
    label: 'Close a window named from its session',
    symbols: {
      py: 'libtmux.Session.kill_window',
      go: 'tmux.Session.KillWindow',
      csharp: 'LibTmux.Session.KillWindowAsync',
    },
    absent: {
      ts: 'no equivalent on `Session`',
      rs: 'no equivalent on `Session`',
      java: 'no equivalent on `Session`',
      cxx: 'no equivalent on `Session`',
      swift: 'no equivalent on `Session`',
    },
  },
  'detach-session-clients': {
    label: 'Detach every client attached to a session',
    symbols: {
      py: 'libtmux.Session.detach_client',
      ts: 'session.Session.detach',
      rs: 'session.Session.detach_clients',
      go: 'tmux.Session.DetachClients',
      java: 'io.github.libtmux.Session.Session.detachClients',
      csharp: 'LibTmux.Session.DetachClientAsync',
      cxx: 'libtmux::Session::detach_clients',
      swift: 'Server.detachClients(from:)',
    },
  },
  'lock-session': {
    label: 'Lock every client attached to a session',
    symbols: {
      py: 'libtmux.Session.lock_session',
      rs: 'session.Session.lock',
      go: 'tmux.Session.Lock',
      csharp: 'LibTmux.Session.LockAsync',
    },
    absent: {
      ts: 'no equivalent on `Session`',
      java: 'no equivalent on `Session`',
      cxx: 'no equivalent on `Session`',
      swift: 'no equivalent on `Session`',
    },
  },
  'switch-client-to-session': {
    label: "Switch the caller's client to a session",
    symbols: {
      py: 'libtmux.Session.switch_client',
      go: 'tmux.Session.SwitchClient',
      csharp: 'LibTmux.Session.SwitchClientAsync',
    },
    absent: {
      ts: 'no equivalent on `Session`',
      rs: 'no equivalent on `Session`',
      java: 'no equivalent on `Session`',
      cxx: 'no equivalent on `Session`',
      swift: 'no equivalent on `Session`',
    },
  },
  'break-pane': {
    label: 'Move a pane out into a window of its own',
    symbols: {
      py: 'libtmux.Pane.break_pane',
      ts: 'pane.Pane.breakOut',
      rs: 'pane.Pane.break_out',
      go: 'tmux.Pane.BreakPane',
      java: 'io.github.libtmux.Pane.Pane.breakOut',
      csharp: 'LibTmux.Pane.BreakAsync',
      cxx: 'libtmux::Pane::break_out',
      swift: 'Server.breakPane(_:from:named:)',
    },
  },
  'join-pane': {
    label: 'Move a pane into another window',
    symbols: {
      py: 'libtmux.Pane.join',
      ts: 'pane.Pane.joinTo',
      go: 'tmux.Pane.Join',
      java: 'io.github.libtmux.Pane.Pane.joinTo',
      csharp: 'LibTmux.Pane.JoinAsync',
      cxx: 'libtmux::Pane::join',
      swift: 'Server.join(_:into:direction:size:)',
    },
    absent: {
      rs: 'no equivalent on `Pane`',
    },
  },
  'move-pane': {
    label: 'Move a pane to another position',
    symbols: {
      py: 'libtmux.Pane.move',
      go: 'tmux.Pane.Move',
      csharp: 'LibTmux.Pane.MoveAsync',
    },
    absent: {
      ts: 'no equivalent on `Pane`',
      rs: 'no equivalent on `Pane`',
      java: 'no equivalent on `Pane`',
      cxx: 'no equivalent on `Pane`',
      swift: '`Server.move(_:to:at:)` moves a window, not a pane',
    },
  },
  'swap-pane': {
    label: 'Exchange two panes',
    symbols: {
      py: 'libtmux.Pane.swap',
      ts: 'pane.Pane.swapWith',
      rs: 'pane.Pane.swap_with',
      go: 'tmux.Pane.Swap',
      java: 'io.github.libtmux.Pane.Pane.swapWith',
      csharp: 'LibTmux.Pane.SwapAsync',
      cxx: 'libtmux::Pane::swap_with',
    },
    absent: {
      swift: '`Server.swap(_:with:)` swaps windows, not panes',
    },
  },
  'set-pane-height': {
    label: "Set a pane's height",
    symbols: {
      py: 'libtmux.Pane.set_height',
      go: 'tmux.Pane.SetHeight',
      csharp: 'LibTmux.Pane.SetHeightAsync',
      cxx: 'libtmux::Pane::set_height',
    },
    absent: {
      ts: 'no equivalent on `Pane`',
      rs: 'no equivalent on `Pane`',
      java: 'no equivalent on `Pane`',
      swift: 'no equivalent on `Pane`',
    },
  },
  'set-pane-width': {
    label: "Set a pane's width",
    symbols: {
      py: 'libtmux.Pane.set_width',
      go: 'tmux.Pane.SetWidth',
      csharp: 'LibTmux.Pane.SetWidthAsync',
      cxx: 'libtmux::Pane::set_width',
    },
    absent: {
      ts: 'no equivalent on `Pane`',
      rs: 'no equivalent on `Pane`',
      java: 'no equivalent on `Pane`',
      swift: 'no equivalent on `Pane`',
    },
  },
  'pipe-pane': {
    label: "Copy a pane's output to a shell command",
    symbols: {
      py: 'libtmux.Pane.pipe',
      ts: 'pane.Pane.pipeTo',
      rs: 'pane.Pane.pipe',
      go: 'tmux.Pane.Pipe',
      java: 'io.github.libtmux.Pane.Pane.pipeTo',
      csharp: 'LibTmux.Pane.PipeAsync',
      cxx: 'libtmux::Pane::pipe_to',
      swift: 'Server.pipe(_:to:)',
    },
  },
  'copy-mode': {
    label: 'Put a pane into copy mode',
    symbols: {
      py: 'libtmux.Pane.copy_mode',
      ts: 'pane.Pane.enterCopyMode',
      rs: 'pane.Pane.copy_mode',
      go: 'tmux.Pane.CopyMode',
      java: 'io.github.libtmux.Pane.Pane.copyMode',
      csharp: 'LibTmux.Pane.EnterCopyModeAsync',
      cxx: 'libtmux::Pane::enter_copy_mode',
    },
    absent: {
      swift: 'no equivalent on `Pane`',
    },
  },
  'clock-mode': {
    label: 'Show the clock in a pane',
    symbols: {
      py: 'libtmux.Pane.clock_mode',
      rs: 'pane.Pane.clock_mode',
      go: 'tmux.Pane.ClockMode',
      csharp: 'LibTmux.Pane.EnterClockModeAsync',
    },
    absent: {
      java: 'no equivalent on `Pane`',
      ts: 'no equivalent on `Pane`',
      cxx: 'no equivalent on `Pane`',
      swift: 'no equivalent on `Pane`',
    },
  },
  'customize-mode': {
    label: "Open tmux's option editor in a pane",
    symbols: {
      py: 'libtmux.Pane.customize_mode',
      ts: 'pane.Pane.customizeMode',
      go: 'tmux.Pane.CustomizeMode',
      csharp: 'LibTmux.Pane.EnterCustomizeModeAsync',
    },
    absent: {
      java: 'no equivalent on `Pane`',
      rs: 'no equivalent on `Pane`',
      cxx: 'no equivalent on `Pane`',
      swift: 'no equivalent on `Pane`',
    },
  },
  'choose-tree': {
    label: 'Open the session and window chooser in a pane',
    symbols: {
      py: 'libtmux.Pane.choose_tree',
      ts: 'pane.Pane.chooseTree',
      go: 'tmux.Pane.ChooseTree',
      csharp: 'LibTmux.Pane.ChooseTreeAsync',
    },
    absent: {
      java: 'no equivalent on `Pane`',
      rs: 'no equivalent on `Pane`',
      cxx: 'no equivalent on `Pane`',
      swift: 'no equivalent on `Pane`',
    },
  },
  'choose-buffer': {
    label: 'Open the paste buffer chooser in a pane',
    symbols: {
      py: 'libtmux.Pane.choose_buffer',
      ts: 'pane.Pane.chooseBuffer',
      go: 'tmux.Pane.ChooseBuffer',
      csharp: 'LibTmux.Pane.ChooseBufferAsync',
    },
    absent: {
      java: 'no equivalent on `Pane`',
      rs: 'no equivalent on `Pane`',
      cxx: 'no equivalent on `Pane`',
      swift: 'no equivalent on `Pane`',
    },
  },
  'choose-client': {
    label: 'Open the client chooser in a pane',
    symbols: {
      py: 'libtmux.Pane.choose_client',
      go: 'tmux.Pane.ChooseClient',
      csharp: 'LibTmux.Pane.ChooseClientAsync',
    },
    absent: {
      java: 'no equivalent on `Pane`',
      ts: 'no equivalent on `Pane`',
      rs: 'no equivalent on `Pane`',
      cxx: 'no equivalent on `Pane`',
      swift: 'no equivalent on `Pane`',
    },
  },
  'find-window': {
    label: 'Search windows interactively from a pane',
    symbols: {
      py: 'libtmux.Pane.find_window',
      ts: 'pane.Pane.findWindow',
      go: 'tmux.Pane.FindWindow',
      csharp: 'LibTmux.Pane.OpenWindowFinderAsync',
    },
    absent: {
      java: 'no equivalent on `Pane`',
      rs: 'no equivalent on `Pane`',
      cxx: 'no equivalent on `Pane`',
      swift: 'no equivalent on `Pane`',
    },
  },
  'send-prefix': {
    label: 'Send the configured prefix key to a pane',
    symbols: {
      py: 'libtmux.Pane.send_prefix',
      ts: 'pane.Pane.sendPrefix',
      rs: 'pane.Pane.send_prefix',
      go: 'tmux.Pane.SendPrefix',
      csharp: 'LibTmux.Pane.SendPrefixAsync',
    },
    absent: {
      java: 'no equivalent on `Pane`',
      cxx: 'no equivalent on `Pane`',
      swift: 'no equivalent on `Pane`',
    },
  },
  'clear-pane': {
    label: "Clear a pane by running the shell's reset",
    symbols: {
      py: 'libtmux.Pane.clear',
      go: 'tmux.Pane.Clear',
      csharp: 'LibTmux.Pane.ClearAsync',
    },
    absent: {
      ts: 'no equivalent on `Pane`',
      rs: 'no equivalent on `Pane`',
      java: 'no equivalent on `Pane`',
      cxx: 'no equivalent on `Pane`',
      swift: 'no equivalent on `Pane`',
    },
  },
  'reset-pane': {
    label: "Reset a pane's terminal state and drop its history",
    symbols: {
      py: 'libtmux.Pane.reset',
      go: 'tmux.Pane.Reset',
      csharp: 'LibTmux.Pane.ResetAsync',
    },
    absent: {
      ts: 'no equivalent on `Pane`',
      rs: 'no equivalent on `Pane`',
      java: 'no equivalent on `Pane`',
      cxx: 'no equivalent on `Pane`',
      swift: 'no equivalent on `Pane`',
    },
  },
  'press-enter': {
    label: 'Press Enter in a pane',
    symbols: {
      py: 'libtmux.Pane.enter',
      go: 'tmux.Pane.Enter',
      csharp: 'LibTmux.Pane.SendEnterAsync',
      cxx: 'libtmux::Pane::send_line',
    },
    notes: {
      cxx: 'With empty text it sends Enter alone; otherwise it sends the text first. It is refused against psmux.',
    },
    absent: {
      ts: 'no equivalent on `Pane`',
      rs: 'no equivalent on `Pane`',
      java: 'no equivalent on `Pane`',
      swift: 'no equivalent on `Pane`',
    },
  },
  'pane-display-message': {
    label: 'Show a message on the client viewing a pane',
    symbols: {
      py: 'libtmux.Pane.display_message',
      ts: 'pane.Pane.displayMessage',
      rs: 'pane.Pane.display',
      go: 'tmux.Pane.DisplayMessage',
      csharp: 'LibTmux.Pane.DisplayMessageAsync',
      cxx: 'libtmux::Pane::show_message',
    },
    absent: {
      java: 'no equivalent on `Pane`',
      swift: 'no equivalent on `Pane`',
    },
  },
  'display-popup': {
    label: 'Open a popup over the client showing a pane',
    symbols: {
      py: 'libtmux.Pane.display_popup',
      ts: 'pane.Pane.displayPopup',
      go: 'tmux.Pane.DisplayPopup',
      csharp: 'LibTmux.Pane.DisplayPopupAsync',
    },
    absent: {
      rs: 'no equivalent on `Pane`',
      java: 'no equivalent on `Pane`',
      cxx: 'no equivalent on `Pane`',
      swift: 'no equivalent on `Pane`',
    },
  },
  'server-get-environment': {
    label: "Read one variable from the server's environment",
    symbols: {
      ts: 'server.Server.getEnvironment',
      rs: 'server.Server.environment',
      go: 'tmux.Server.GetEnvironment',
    },
    absent: {
      py: 'no single-variable read; the whole table is returned',
      java: 'no single-variable read; the whole table is returned',
      csharp: 'no single-variable read; the whole table is returned',
      cxx: 'no equivalent on `Server`; `Server::expand` reads one as `#{NAME}`, where the current session\'s own value comes first, and `ServerEnvironment::list` returns the whole table',
      swift: 'no single-variable read; the whole table is returned',
    },
  },
  'session-get-environment': {
    label: "Read one variable from a session's environment",
    symbols: {
      ts: 'session.Session.getEnvironment',
      rs: 'session.Session.environment',
      go: 'tmux.Session.GetEnvironment',
    },
    absent: {
      py: 'no single-variable read; the whole table is returned',
      java: 'no single-variable read; the whole table is returned',
      csharp: 'no single-variable read; the whole table is returned',
      cxx: 'no equivalent on `Session`; `Session::expand` reads one as `#{NAME}`, and `ServerEnvironment` reaches only the global environment',
      swift: 'no single-variable read; the whole table is returned',
    },
  },
  'server-colors': {
    label: 'How many colours the terminal was declared to have',
    symbols: {
      py: 'libtmux.Server.colors',
      ts: 'server.Server.colors',
      rs: 'server.Server.colors',
    },
    absent: {
      go: 'no equivalent on `Server`',
      java: 'no equivalent on `Server`',
      csharp: 'no equivalent on `Server`',
      cxx: 'no equivalent on `Server`',
      swift: 'no equivalent on `Server`',
    },
  },
  'socket-name': {
    label: 'The socket name this server addresses',
    symbols: {
      py: 'libtmux.Server.socket_name',
      ts: 'server.Server.socketName',
      rs: 'server.Server.socket_name',
    },
    absent: {
      go: '`Server.SocketPath` reports the resolved path instead',
      java: 'no equivalent on `Server`',
      csharp: 'no equivalent on `Server`',
      cxx: '`Server::at_socket_name` sets it rather than reading it',
      swift: '`Server.init(socketName:)` takes it rather than reporting it',
    },
  },
  'pane-dead': {
    label: 'Whether the pane’s program has exited',
    symbols: {
      py: 'libtmux.Pane.pane_dead',
      rs: 'pane.Pane.is_dead',
      go: 'tmux.Pane.Dead',
      cxx: 'libtmux::Pane::dead',
    },
    absent: {
      ts: 'no equivalent on `Pane`',
      java: 'no equivalent on `Pane`',
      csharp: 'no equivalent on `Pane`',
      swift: 'no equivalent on `Pane`',
    },
  },
  'pane-in-mode': {
    label: 'Whether the pane is in a mode',
    symbols: {
      py: 'libtmux.Pane.pane_in_mode',
      rs: 'pane.Pane.is_in_mode',
      go: 'tmux.Pane.InMode',
      cxx: 'libtmux::Pane::in_mode',
    },
    absent: {
      ts: 'no equivalent on `Pane`',
      java: '`Pane.mode` names the mode rather than reporting a flag',
      csharp: 'no equivalent on `Pane`',
      swift: 'no equivalent on `Pane`',
    },
  },
  'pane-path': {
    label: "The path a pane's program reported",
    symbols: {
      py: 'libtmux.Pane.pane_path',
      go: 'tmux.FormatValues.PanePath',
    },
    absent: {
      ts: 'no equivalent on `Pane`',
      rs: 'no equivalent on `Pane`',
      java: 'no equivalent on `Pane`',
      csharp: 'no equivalent on `Pane`',
      swift: 'no equivalent on `Pane`',
      cxx: 'no equivalent on `Pane`; `Pane::path` reads `pane_current_path`',
    },
  },
  'session-group': {
    label: 'The group a session belongs to',
    symbols: {
      py: 'libtmux.Session.session_group',
      go: 'tmux.FormatValues.SessionGroup',
      cxx: 'libtmux::Session::group',
    },
    absent: {
      ts: 'no equivalent on `Session`',
      rs: 'no equivalent on `Session`',
      java: 'no equivalent on `Session`',
      csharp: 'no equivalent on `Session`',
      swift: 'no equivalent on `Session`',
    },
  },
  'session-grouped': {
    label: 'Whether a session shares its windows with a group',
    symbols: {
      py: 'libtmux.Session.session_grouped',
      go: 'tmux.FormatValues.SessionGrouped',
      cxx: 'libtmux::Session::grouped',
    },
    absent: {
      ts: 'no equivalent on `Session`',
      rs: 'no equivalent on `Session`',
      java: 'no equivalent on `Session`',
      csharp: 'no equivalent on `Session`',
      swift: 'no equivalent on `Session`',
    },
  },
  'session-last-attached': {
    label: 'When a client last attached to a session',
    symbols: {
      py: 'libtmux.Session.session_last_attached',
      rs: 'session.Session.last_attached',
      go: 'tmux.FormatValues.SessionLastAttached',
    },
    absent: {
      ts: 'no equivalent on `Session`',
      java: 'no equivalent on `Session`',
      csharp: 'no equivalent on `Session`',
      cxx: 'no equivalent on `Session`',
      swift: 'no equivalent on `Session`',
    },
  },
  'window-activity': {
    label: 'When a window last showed activity',
    symbols: {
      py: 'libtmux.Window.window_activity',
      rs: 'window.Window.last_activity',
      go: 'tmux.FormatValues.WindowActivity',
    },
    absent: {
      cxx: 'no equivalent on `Window`; `Window::activity` reads `window_activity_flag`, a flag rather than a time',
      ts: 'no equivalent on `Window`',
      java: 'no equivalent on `Window`',
      csharp: 'no equivalent on `Window`',
      swift: 'no equivalent on `Window`',
    },
  },
  'window-linked': {
    label: 'Whether a window is linked into more than one session',
    symbols: {
      py: 'libtmux.Window.window_linked',
      rs: 'window.Window.is_linked',
      go: 'tmux.Window.Linked',
      java: 'io.github.libtmux.Window.Window.linked',
      cxx: 'libtmux::Window::linked_sessions',
    },
    notes: {
      cxx: 'It returns how many sessions hold the window, from `window_linked_sessions`; the window is linked when the count is above one.',
    },
    absent: {
      ts: 'no equivalent on `Window`',
      csharp: 'no equivalent on `Window`',
      swift: 'no equivalent on `Window`',
    },
  },
}

/**
 * Ruby and Lua joined after the original eight-port table was written.
 * Keep their reviewed bindings together: it makes the source audit legible,
 * and the completion loop below turns every unreviewed concept into an
 * explicit absence instead of a guessed name match.
 */
const RUBY_CONCEPTS: Record<string, string> = {
  'workspace-description': 'LibTmux::Workspace',
  'build-workspace': 'LibTmux::Workspace::Plan#apply',
  server: 'LibTmux::Server',
  session: 'LibTmux::Session',
  window: 'LibTmux::Window',
  pane: 'LibTmux::Pane',
  'capture-pane': 'LibTmux::Pane#capture',
  'send-keys': 'LibTmux::Pane#send_keys',
  'split-pane': 'LibTmux::Pane#split',
  'split-window': 'LibTmux::Window#split',
  'respawn-pane': 'LibTmux::Pane#respawn',
  'select-layout': 'LibTmux::Window#select_layout',
  'source-file': 'LibTmux::Server#source_file',
  'list-clients': 'LibTmux::Server#list_clients',
  'new-session': 'LibTmux::Server#new_session',
  'new-window': 'LibTmux::Session#new_window',
  'kill-server': 'LibTmux::Server#kill',
  'list-sessions': 'LibTmux::Server#list_sessions',
  'kill-session': 'LibTmux::Session#kill',
  'kill-window': 'LibTmux::Window#kill',
  'kill-pane': 'LibTmux::Pane#kill',
  'rename-session': 'LibTmux::Session#rename',
  'rename-window': 'LibTmux::Window#rename',
  'select-pane': 'LibTmux::Pane#select',
  'resize-pane': 'LibTmux::Pane#resize',
  'list-windows': 'LibTmux::Session#list_windows',
  'list-panes': 'LibTmux::Window#list_panes',
  'list-session-panes': 'LibTmux::Session#list_panes',
  'list-server-windows': 'LibTmux::Server#list_windows',
  'list-server-panes': 'LibTmux::Server#list_panes',
  'server-options': 'LibTmux::Server#options',
  'session-options': 'LibTmux::Session#options',
  'window-options': 'LibTmux::Window#options',
  'pane-options': 'LibTmux::Pane#options',
  'server-hooks': 'LibTmux::Server#hooks',
  'session-hooks': 'LibTmux::Session#hooks',
  'window-hooks': 'LibTmux::Window#hooks',
  'pane-hooks': 'LibTmux::Pane#hooks',
  'server-environment': 'LibTmux::Server#environment',
  'session-environment': 'LibTmux::Session#environment',
  'set-server-environment': 'LibTmux::Server#set_environment',
  'set-session-environment': 'LibTmux::Session#set_environment',
  'unset-server-environment': 'LibTmux::Server#unset_environment',
  'unset-session-environment': 'LibTmux::Session#unset_environment',
  'list-buffers': 'LibTmux::Server#list_buffers',
  'show-buffer': 'LibTmux::Server#read_buffer',
  'set-buffer': 'LibTmux::Server#write_buffer',
  'delete-buffer': 'LibTmux::Server#delete_buffer',
  'run-shell': 'LibTmux::Server#run',
  snapshot: 'LibTmux::Server#snapshot',
  'server-cmd': 'LibTmux::Server#run',
  'wait-for': 'LibTmux::Server#wait_for',
  'get-session': 'LibTmux::Server#session',
  'get-window': 'LibTmux::Server#window',
  'get-pane': 'LibTmux::Server#pane',
  'search-server-panes': 'LibTmux::Server#search_panes',
  'session-id': 'LibTmux::SessionSnapshot#id',
  'window-id': 'LibTmux::WindowSnapshot#id',
  'pane-id': 'LibTmux::PaneSnapshot#id',
  'session-name': 'LibTmux::SessionSnapshot#name',
  'window-name': 'LibTmux::WindowSnapshot#name',
  'window-index': 'LibTmux::WindowLinkSnapshot#index',
  'pane-index': 'LibTmux::PaneSnapshot#index',
  'window-height': 'LibTmux::WindowSnapshot#height',
  'window-width': 'LibTmux::WindowSnapshot#width',
  'pane-height': 'LibTmux::PaneSnapshot#height',
  'pane-width': 'LibTmux::PaneSnapshot#width',
  'pane-title': 'LibTmux::PaneSnapshot#title',
  'window-active': 'LibTmux::WindowLinkSnapshot#active?',
  'pane-active': 'LibTmux::PaneSnapshot#active?',
  'session-attached': 'LibTmux::SessionSnapshot#attached',
  'session-created': 'LibTmux::SessionSnapshot#created',
  'session-window-count': 'LibTmux::SessionSnapshot#window_count',
  'pane-current-command': 'LibTmux::PaneSnapshot#current_command',
  'pane-current-path': 'LibTmux::PaneSnapshot#current_path',
  'pane-window-id': 'LibTmux::PaneSnapshot#window_id',
  'pane-window': 'LibTmux::PaneSnapshot#window',
  'session-server': 'LibTmux::Session#server',
  'window-server': 'LibTmux::Window#server',
  'pane-server': 'LibTmux::Pane#server',
  'session-active-pane': 'LibTmux::WindowSnapshot#active_pane',
  'resize-window': 'LibTmux::Window#resize',
  'respawn-window': 'LibTmux::Window#respawn',
  'link-window': 'LibTmux::Session#link_window',
  'break-pane': 'LibTmux::Pane#break_out',
  'join-pane': 'LibTmux::Pane#join',
  'move-pane': 'LibTmux::Pane#move',
  'swap-pane': 'LibTmux::Pane#swap',
  'pipe-pane': 'LibTmux::Pane#pipe',
  'copy-mode': 'LibTmux::Pane#copy_mode',
}

const LUA_CONCEPTS: Record<string, string> = {
  server: 'libtmux.Server',
  session: 'libtmux.Session',
  window: 'libtmux.Window',
  pane: 'libtmux.Pane',
  'capture-pane': 'libtmux.Pane:capture',
  'send-keys': 'libtmux.Pane:send_keys',
  'split-pane': 'libtmux.Pane:split',
  'respawn-pane': 'libtmux.Pane:respawn',
  'clear-history': 'libtmux.Pane:clear_history',
  'set-pane-title': 'libtmux.Pane:set_title',
  'paste-buffer': 'libtmux.Pane:paste_buffer',
  'select-layout': 'libtmux.Window:layout',
  'unlink-window': 'libtmux.WindowLink:unlink',
  'new-session': 'libtmux.Server:new_session',
  'new-window': 'libtmux.Session:new_window',
  'kill-session': 'libtmux.Session:kill',
  'kill-window': 'libtmux.Window:kill',
  'kill-pane': 'libtmux.Pane:kill',
  'rename-session': 'libtmux.Session:rename',
  'rename-window': 'libtmux.Window:rename',
  'select-window': 'libtmux.WindowLink:select',
  'select-pane': 'libtmux.Pane:select',
  'resize-pane': 'libtmux.Pane:resize',
  'list-sessions': 'libtmux.Snapshot.sessions',
  'list-server-windows': 'libtmux.Snapshot.windows',
  'list-server-panes': 'libtmux.Snapshot.panes',
  'server-option': 'libtmux.Server:get_option',
  'session-option': 'libtmux.Session:get_option',
  'window-option': 'libtmux.Window:get_option',
  'pane-option': 'libtmux.Pane:get_option',
  'set-server-option': 'libtmux.Server:set_option',
  'set-session-option': 'libtmux.Session:set_option',
  'set-window-option': 'libtmux.Window:set_option',
  'set-pane-option': 'libtmux.Pane:set_option',
  'unset-server-option': 'libtmux.Server:unset_option',
  'unset-session-option': 'libtmux.Session:unset_option',
  'unset-window-option': 'libtmux.Window:unset_option',
  'unset-pane-option': 'libtmux.Pane:unset_option',
  'server-hooks': 'libtmux.Server:list_hooks',
  'session-hooks': 'libtmux.Session:list_hooks',
  'window-hooks': 'libtmux.Window:list_hooks',
  'pane-hooks': 'libtmux.Pane:list_hooks',
  'set-server-hook': 'libtmux.Server:set_hook',
  'set-session-hook': 'libtmux.Session:set_hook',
  'set-window-hook': 'libtmux.Window:set_hook',
  'set-pane-hook': 'libtmux.Pane:set_hook',
  'unset-server-hook': 'libtmux.Server:unset_hook',
  'unset-session-hook': 'libtmux.Session:unset_hook',
  'unset-window-hook': 'libtmux.Window:unset_hook',
  'unset-pane-hook': 'libtmux.Pane:unset_hook',
  'run-session-hook': 'libtmux.Session:run_hook',
  'run-window-hook': 'libtmux.Window:run_hook',
  'run-pane-hook': 'libtmux.Pane:run_hook',
  'server-environment': 'libtmux.Server:list_environment',
  'session-environment': 'libtmux.Session:list_environment',
  'set-server-environment': 'libtmux.Server:set_environment',
  'set-session-environment': 'libtmux.Session:set_environment',
  'unset-server-environment': 'libtmux.Server:unset_environment',
  'unset-session-environment': 'libtmux.Session:unset_environment',
  'remove-server-environment': 'libtmux.Server:remove_environment',
  'remove-session-environment': 'libtmux.Session:remove_environment',
  'show-buffer': 'libtmux.Server:show_buffer',
  'set-buffer': 'libtmux.Server:set_buffer',
  'delete-buffer': 'libtmux.Server:delete_buffer',
  snapshot: 'libtmux.Server:snapshot',
  'server-cmd': 'libtmux.Server:command',
  'search-sessions': 'libtmux.Server:query',
  'search-server-panes': 'libtmux.Server:query_panes',
  'session-id': 'libtmux.SnapshotSession.id',
  'window-id': 'libtmux.SnapshotWindow.id',
  'pane-id': 'libtmux.SnapshotPane.id',
  'session-name': 'libtmux.SnapshotSession.name',
  'window-name': 'libtmux.SnapshotWindow.name',
  'pane-index': 'libtmux.SnapshotPane.index',
  'window-height': 'libtmux.SnapshotWindow.height',
  'window-width': 'libtmux.SnapshotWindow.width',
  'pane-height': 'libtmux.SnapshotPane.height',
  'pane-width': 'libtmux.SnapshotPane.width',
  'pane-title': 'libtmux.SnapshotPane.title',
  'pane-active': 'libtmux.SnapshotPane.active',
  'session-attached': 'libtmux.SnapshotSession.attached',
  'session-created': 'libtmux.SnapshotSession.created',
  'session-path': 'libtmux.SnapshotSession.path',
  'session-window-count': 'libtmux.SnapshotSession.window_count',
  'window-pane-count': 'libtmux.SnapshotWindow.pane_count',
  'window-layout': 'libtmux.SnapshotWindow.layout',
  'pane-current-command': 'libtmux.SnapshotPane.current_command',
  'pane-current-path': 'libtmux.SnapshotPane.current_path',
  'pane-pid': 'libtmux.SnapshotPane.pid',
  'pane-tty': 'libtmux.SnapshotPane.tty',
  'pane-window-id': 'libtmux.SnapshotPane.window_id',
  'pane-window': 'libtmux.SnapshotPane.window',
  'resize-window': 'libtmux.Window:resize',
  'respawn-window': 'libtmux.Window:respawn',
  'link-window': 'libtmux.WindowLink:link',
  'move-window': 'libtmux.WindowLink:move',
  'swap-window': 'libtmux.WindowLink:swap',
  'break-pane': 'libtmux.Pane:break_out',
  'move-pane': 'libtmux.Pane:move_to',
  'swap-pane': 'libtmux.Pane:swap',
  'copy-mode': 'libtmux.Pane:copy_mode',
}

// These Cats Effect operations forward to the corresponding Java handle;
// their execution and ownership differ, while the tmux operation is shared.
const SCALA_EFFECT_CONCEPTS: Record<string, string> = {
  server: 'Server', session: 'Session', window: 'Window', pane: 'Pane',
  'capture-pane': 'Pane.capture', 'send-keys': 'Pane.sendKeys',
  'split-pane': 'Pane.split', 'split-window': 'Window.split',
  'new-session': 'Server.newSession', 'new-window': 'Session.newWindow',
  'kill-server': 'Server.killServer', 'list-sessions': 'Server.sessions',
  'list-windows': 'Session.windows', 'list-panes': 'Window.panes',
  'list-server-windows': 'Server.windows', 'list-server-panes': 'Server.panes',
  'list-clients': 'Server.clients', snapshot: 'Server.snapshot',
  'pane-window': 'Pane.window', 'window-session': 'Window.session',
  'session-server': 'Session.server', 'window-server': 'Window.server',
  'pane-server': 'Pane.server', 'client-server': 'Client.server',
  'client-session': 'Client.session',
}
for (const [id, symbol] of Object.entries(SCALA_EFFECT_CONCEPTS)) {
  const variants = CONCEPTS[id]!.variants ??= {}
  variants.scala = [...(variants.scala ?? []), `io.github.libtmux.scaladsl.catseffect.${symbol}`]
}
for (const [id, symbol] of Object.entries(RUBY_CONCEPTS)) CONCEPTS[id]!.symbols.ruby = symbol
for (const [id, symbol] of Object.entries(LUA_CONCEPTS)) CONCEPTS[id]!.symbols.lua = symbol

// The extracted PowerShell cmdlets and F# modules use the shared .NET handles.
// Julia separates endpoint descriptions, captured entities, and action references.
// Keep those distinctions with the mappings instead of inventing facade classes.
const HIERARCHY_CONCEPTS: Record<string, Record<string, { symbol: string; note: string; variants?: string[] }>> = {
  server: {
    powershell: { symbol: 'LibTmux\\New-TmuxServer', note: 'This cmdlet constructs a shared .NET `LibTmux.Server` handle without contacting tmux.' },
    julia: { symbol: 'LibTmux.Server', note: '`Server` describes an endpoint without contacting tmux. Read its hierarchy with `snapshot`.' },
    fsharp: { symbol: 'LibTmux.FSharp.Server', note: 'This F# module provides functions over the shared .NET `LibTmux.Server` type.' },
  },
  session: {
    powershell: { symbol: 'LibTmux\\Get-TmuxSession', note: 'This cmdlet reads and returns shared .NET `LibTmux.Session` objects. Child windows and panes require further acquisition.' },
    julia: { symbol: 'LibTmux.SessionSnapshot', variants: ['LibTmux.SessionRef'], note: '`SessionSnapshot` holds captured session data. Actions use its `SessionRef`, a typed identity bound to an observed daemon generation.' },
    fsharp: { symbol: 'LibTmux.FSharp.Session', note: 'This F# module builds deferred child queries from a shared .NET `LibTmux.Session` and its server association. `Query.list` acquires their results from tmux.' },
  },
  window: {
    powershell: { symbol: 'LibTmux\\Get-TmuxWindow', note: 'This cmdlet reads shared .NET `LibTmux.Window` placements. Use `-Server` for all sessions or `-Session` for one session.' },
    julia: { symbol: 'LibTmux.WindowSnapshot', variants: ['LibTmux.WindowRef'], note: '`WindowSnapshot` holds captured physical-window data. `WindowLink` records a placement in a session; actions use `WindowRef`.' },
    fsharp: { symbol: 'LibTmux.FSharp.Window', note: 'This F# module identifies shared .NET `LibTmux.Window` placements and builds deferred pane queries. `Query.list` acquires their results from tmux.' },
  },
  pane: {
    powershell: { symbol: 'LibTmux\\Get-TmuxPane', note: 'This cmdlet reads shared .NET `LibTmux.Pane` objects. Its `-Server`, `-Session`, and `-Window` parameter sets select the scope.' },
    julia: { symbol: 'LibTmux.PaneSnapshot', variants: ['LibTmux.PaneRef'], note: '`PaneSnapshot` holds captured pane data. Actions use its `PaneRef`; `PaneOccurrence` adds a window placement in a session.' },
    fsharp: { symbol: 'LibTmux.FSharp.Pane', note: 'This F# module reads captured fields and starts explicit operations on the shared .NET `LibTmux.Pane` type.' },
  },
  'list-sessions': {
    powershell: { symbol: 'LibTmux\\Get-TmuxSession', note: 'Acquires sessions through `-Server`, with optional exact `-Id` and `-Name` selectors.' },
    julia: { symbol: 'LibTmux.sessions', note: '`sessions` reads membership from a captured `Snapshot` without contacting tmux.' },
    fsharp: { symbol: 'LibTmux.FSharp.Server.sessions', note: 'Builds a deferred session query on `LibTmux.Server`. `Query.list` acquires the results; it does not traverse the handle’s captured membership.' },
  },
  'list-windows': {
    powershell: { symbol: 'LibTmux\\Get-TmuxWindow', note: 'Use the `-Session` parameter set to acquire placements in one session.' },
    julia: { symbol: 'LibTmux.windows', note: '`windows` with a captured `SessionSnapshot` reads distinct physical windows in that session. Use `windowlinks` for placements.' },
    fsharp: { symbol: 'LibTmux.FSharp.Session.windows', note: 'Builds a deferred window query from one `LibTmux.Session` and its server. `Query.list` acquires placements scoped to that session ID.' },
  },
  'list-panes': {
    powershell: { symbol: 'LibTmux\\Get-TmuxPane', note: 'Use the `-Window` parameter set to acquire panes in one window.' },
    julia: { symbol: 'LibTmux.panes', note: '`panes` with a captured `WindowSnapshot` reads panes in that window; missing coverage is an error.' },
    fsharp: { symbol: 'LibTmux.FSharp.Window.panes', note: 'Builds a deferred pane query from one `LibTmux.Window` and its server. `Query.list` acquires panes scoped to that window ID.' },
  },
  'list-session-panes': {
    powershell: { symbol: 'LibTmux\\Get-TmuxPane', note: 'Use the `-Session` parameter set to acquire panes across that session’s windows.' },
    fsharp: { symbol: 'LibTmux.FSharp.Session.panes', note: 'Builds a deferred pane query from one `LibTmux.Session` and its server. `Query.list` acquires panes across that session’s windows.' },
  },
  'list-server-windows': {
    powershell: { symbol: 'LibTmux\\Get-TmuxWindow', note: 'Use the `-Server` parameter set to acquire window placements across all sessions.' },
    julia: { symbol: 'LibTmux.windows', note: '`windows` with a `Snapshot` reads every captured physical window. Use `windowlinks` for session placements.' },
    fsharp: { symbol: 'LibTmux.FSharp.Server.windows', note: 'Builds a deferred query for placements across all sessions. `Query.list` acquires the results; a linked window appears once for each session placement.' },
  },
  'list-server-panes': {
    powershell: { symbol: 'LibTmux\\Get-TmuxPane', note: 'Use the `-Server` parameter set to acquire panes across the server.' },
    julia: { symbol: 'LibTmux.panes', note: '`panes` with a `Snapshot` reads every captured physical pane. Use `paneoccurrences` for session placements.' },
    fsharp: { symbol: 'LibTmux.FSharp.Server.panes', note: 'Builds a deferred pane query on the shared .NET `LibTmux.Server`. `Query.list` acquires panes across that server.' },
  },
  'list-clients': {
    powershell: { symbol: 'LibTmux\\Get-TmuxClient', note: 'Acquires attached clients through `-Server` and returns shared .NET `LibTmux.Client` objects.' },
    julia: { symbol: 'LibTmux.clients', note: '`clients` reads attached clients from a captured `Snapshot` without contacting tmux.' },
    fsharp: { symbol: 'LibTmux.FSharp.Server.clients', note: 'Builds a deferred client query on the shared .NET `LibTmux.Server`. `Query.list` acquires attached clients.' },
  },
  snapshot: {
    powershell: { symbol: 'LibTmux\\Get-TmuxSnapshot', note: 'Acquires a replacement `LibTmux.Server` to `-Depth` (panes by default). Acquisition is not atomic; retained handles do not refresh.' },
    julia: { symbol: 'LibTmux.snapshot', note: 'Acquires a new `Snapshot` over an observation interval. Topology checks do not make it a transaction; earlier snapshots do not refresh.' },
    fsharp: { symbol: 'LibTmux.FSharp.Server.capture', note: 'Acquires a replacement shared .NET `LibTmux.Server` to the requested depth. Acquisition is not atomic; retained handles do not refresh.' },
  },
}
for (const [id, ports] of Object.entries(HIERARCHY_CONCEPTS)) {
  const concept = CONCEPTS[id]!
  for (const [port, binding] of Object.entries(ports)) {
    concept.symbols[port] = binding.symbol
    ;(concept.notes ??= {})[port] = binding.note
    if (binding.variants) (concept.variants ??= {})[port] = binding.variants
  }
}
// Elixir observes tmux into immutable structs. The entity modules hold captured
// data; a captured graph is read through Snapshot and Selection, and one tmux
// command runs through Server.run, so no entity has methods of its own.
const ELIXIR_CONCEPTS: Record<string, { symbol: string; note?: string }> = {
  server: { symbol: 'LibTmux.Server', note: '`Server` describes an existing server by executable and socket. It neither connects nor reserves the server’s identity.' },
  session: { symbol: 'LibTmux.Session', note: '`Session` is an immutable observation. Fields not captured read as `:unloaded`.' },
  window: { symbol: 'LibTmux.Window', note: '`Window` is a physical window. `WindowLink` records its session index and active state.' },
  pane: { symbol: 'LibTmux.Pane', note: '`Pane` is an immutable physical pane observation. It does not send keys or capture text.' },
  snapshot: { symbol: 'LibTmux.Server.snapshot/2', note: 'Captures a new graph over an observation interval. A retained `Snapshot` never refreshes.' },
  'server-cmd': { symbol: 'LibTmux.Server.run/3', note: 'Runs one trusted `Command` without attaching a client and returns bounded output with exit evidence.' },
  'list-sessions': { symbol: 'LibTmux.Snapshot.sessions/1', note: 'Returns a `Selection` of captured sessions without contacting tmux.' },
  'list-server-windows': { symbol: 'LibTmux.Snapshot.windows/1', note: 'Returns a `Selection` of every captured physical window. `window_links/1` lists session placements.' },
  'list-server-panes': { symbol: 'LibTmux.Snapshot.panes/1', note: 'Returns a `Selection` of every captured physical pane without contacting tmux.' },
  'list-clients': { symbol: 'LibTmux.Snapshot.clients/1', note: 'Returns a `Selection` of captured attached clients without contacting tmux.' },
  'session-id': { symbol: 'LibTmux.Session.id' },
  'window-id': { symbol: 'LibTmux.Window.id' },
  'pane-id': { symbol: 'LibTmux.Pane.id' },
  'session-name': { symbol: 'LibTmux.Session.name' },
  'window-name': { symbol: 'LibTmux.Window.name' },
  'window-index': { symbol: 'LibTmux.WindowLink.index', note: 'The index belongs to the session placement, `WindowLink`, not to the physical window.' },
  'window-width': { symbol: 'LibTmux.Window.width' },
  'window-height': { symbol: 'LibTmux.Window.height' },
  'window-layout': { symbol: 'LibTmux.Window.layout' },
  'window-active': { symbol: 'LibTmux.WindowLink.active', note: 'The flag belongs to the session placement, `WindowLink`.' },
  'session-attached': { symbol: 'LibTmux.Session.attached' },
  'pane-index': { symbol: 'LibTmux.Pane.index' },
  'pane-width': { symbol: 'LibTmux.Pane.width' },
  'pane-height': { symbol: 'LibTmux.Pane.height' },
  'pane-active': { symbol: 'LibTmux.Pane.active' },
  'pane-title': { symbol: 'LibTmux.Pane.title' },
  'pane-pid': { symbol: 'LibTmux.Pane.pid' },
  'pane-current-command': { symbol: 'LibTmux.Pane.current_command' },
  'pane-window-id': { symbol: 'LibTmux.Pane.window_id' },
}
for (const [id, binding] of Object.entries(ELIXIR_CONCEPTS)) {
  const concept = CONCEPTS[id]
  if (!concept) throw new Error(`concepts: Elixir maps unknown concept ${id}`)
  concept.symbols.elixir = binding.symbol
  if (binding.note) (concept.notes ??= {}).elixir = binding.note
}
// Captured Perl entities resolve locally; Server owns every explicit operation.
const PERL_CONCEPTS: Record<string, { symbol: string; note?: string }> = {
  server: { symbol: 'LibTmux::Server', note: 'Construction records connection settings without tmux I/O. Optional LibTmux::Async::Server returns standard Future results for operations.' },
  session: { symbol: 'LibTmux::Session', note: 'A captured read-only entity; explicit Server operations accept its stable identity.' },
  window: { symbol: 'LibTmux::Window', note: 'Physical window identity. WindowLink owns each session/index placement.' },
  pane: { symbol: 'LibTmux::Pane', note: 'A physical pane retains its captured graph, without retaining transport.' },
  'workspace-description': { symbol: 'LibTmux::Workspace::new', note: 'Validates and copies a libtmux.workspace/v1 JSON-compatible configuration.' },
  'build-workspace': { symbol: 'LibTmux::Workspace::load', note: 'Loads through installed public core APIs; existing-target policy and known owned rollback effects are explicit.' },
  snapshot: { symbol: 'LibTmux::Server::snapshot', note: 'Strict acquisition observes an interval, not an atomic transaction; retained handles do not refresh.' },
  'server-cmd': { symbol: 'LibTmux::Server::cmd', note: 'Checked literal argument vector; no shell wrapper or implicit tmux command list.' },
  'list-sessions': { symbol: 'LibTmux::Snapshot::sessions', note: 'Reads captured membership locally, preserving order.' },
  'list-server-windows': { symbol: 'LibTmux::Snapshot::windows', note: 'One entry per physical identity. window_links retains all session placements.' },
  'list-server-panes': { symbol: 'LibTmux::Snapshot::panes', note: 'One entry per captured physical pane; raw listings preserve contextual rows separately.' },
  'list-clients': { symbol: 'LibTmux::Snapshot::clients', note: 'Local captured client membership; Server::clients explicitly acquires a new graph.' },
  'list-panes': { symbol: 'LibTmux::Window::panes', note: 'Reads this physical window’s captured panes without I/O.' },
  'pane-window': { symbol: 'LibTmux::Pane::window', note: 'Resolves the physical window from the retained graph, without selecting a session context.' },
  'window-session': { symbol: 'LibTmux::WindowLink::session', note: 'The session belongs to an explicit WindowLink placement; a physical Window has no arbitrary single session.' },
  'window-link-window': { symbol: 'LibTmux::WindowLink::window' },
  'client-session': { symbol: 'LibTmux::Client::session', note: 'Captured nullable relation; unloaded data remains an error.' },
  'active-pane': { symbol: 'LibTmux::Window::active_pane', note: 'Local captured relation. Unknown membership cannot prove that no pane is active.' },
  'get-session': { symbol: 'LibTmux::Snapshot::session_by_id', note: 'Captured stable-ID lookup returns an entity or undef. Use Selection::one for strict criteria/name lookup.' },
  'get-window': { symbol: 'LibTmux::Snapshot::window_by_id', note: 'Resolves physical identity without choosing an arbitrary session placement.' },
  'get-pane': { symbol: 'LibTmux::Snapshot::pane_by_id' },
  'search-server-panes': { symbol: 'LibTmux::Server::query_panes', note: 'Explicit acquisition supports validated criteria or an exclusive native_filter expression. Local Selection::where performs no I/O.' },
}
for (const [concept, method] of Object.entries({
  'capture-pane': 'capture_pane', 'send-keys': 'send_keys', 'split-pane': 'split_pane',
  'set-pane-title': 'set_title', 'select-layout': 'select_layout', 'unlink-window': 'unlink_window',
  'new-session': 'new_session', 'new-window': 'new_window', 'kill-server': 'kill_server',
  'kill-session': 'kill_session', 'kill-window': 'kill_window', 'kill-pane': 'kill_pane',
  'rename-session': 'rename_session', 'rename-window': 'rename_window', 'select-window': 'select_window',
  'select-pane': 'select_pane', 'resize-pane': 'resize_pane', 'link-window': 'link_window',
  'move-window': 'move_window', 'detach-client': 'detach_client', 'show-buffer': 'show_buffer',
  'set-buffer': 'set_buffer', 'delete-buffer': 'delete_buffer',
})) {
  PERL_CONCEPTS[concept] = { symbol: `LibTmux::Server::${method}`,
    note: ['select-window', 'move-window', 'unlink-window'].includes(concept)
      ? 'Requires an explicit WindowLink or session_id:index context; a physical window alone does not select a session placement.'
      : 'Explicit Server operation. Captured entities remain local observations; use a new snapshot to observe changes.' }
}
for (const [concept, owner, field] of [
  ['session-id', 'Session', 'id'], ['window-id', 'Window', 'id'], ['pane-id', 'Pane', 'id'],
  ['session-name', 'Session', 'name'], ['window-name', 'Window', 'name'],
  ['window-index', 'WindowLink', 'index'], ['window-active', 'WindowLink', 'active'],
  ['pane-index', 'Pane', 'index'], ['window-height', 'Window', 'height'], ['window-width', 'Window', 'width'],
  ['pane-height', 'Pane', 'height'], ['pane-width', 'Pane', 'width'], ['pane-title', 'Pane', 'title'],
  ['pane-active', 'Pane', 'active'], ['session-attached', 'Session', 'attached'], ['session-created', 'Session', 'created'],
  ['session-path', 'Session', 'path'], ['window-layout', 'Window', 'layout'],
  ['pane-current-command', 'Pane', 'current_command'], ['pane-current-path', 'Pane', 'current_path'],
  ['pane-pid', 'Pane', 'pid'], ['pane-dead', 'Pane', 'dead'],
]) {
  PERL_CONCEPTS[concept] = { symbol: `LibTmux::${owner}::${field}`, note: owner === 'WindowLink'
    ? 'Captured session-relative placement data; this is not a property of the physical window.'
    : concept === 'session-attached' ? 'Returns the captured attached-client count; zero means no attached client.'
      : 'Schema-validated captured data; reading performs no tmux I/O.' }
}
for (const scope of ['server', 'session', 'window', 'pane']) {
  for (const [verb, method] of [['', 'get_option'], ['set-', 'set_option'], ['unset-', 'unset_option']]) {
    PERL_CONCEPTS[`${verb}${scope}-option`] = { symbol: `LibTmux::Server::${method}`,
      note: `Pass scope => '${scope}' and the explicit target ID where applicable; inherited and global reads are deliberate options.` }
  }
}
PERL_CONCEPTS['set-global-option'] = { symbol: 'LibTmux::Server::set_option', note: "Pass scope => 'session', global => true to set a session default." }
for (const scope of ['server', 'session']) {
  const selection = scope === 'server' ? 'global => true' : 'an explicit session target ID'
  PERL_CONCEPTS[`${scope}-hooks`] = { symbol: 'LibTmux::Server::show_hooks', note: `Use ${selection}; raw bytes preserve sparse hook indexes and tmux quoting.` }
  PERL_CONCEPTS[`set-${scope}-hook`] = { symbol: 'LibTmux::Server::set_hook', note: `Use ${selection}; command is an explicit native tmux command string.` }
  for (const [concept, method] of [[`set-${scope}-environment`, 'set_environment'], [`unset-${scope}-environment`, 'unset_environment'], [`${scope}-get-environment`, 'get_environment']]) {
    PERL_CONCEPTS[concept] = { symbol: `LibTmux::Server::${method}`, note: scope === 'server'
      ? 'Omit session for the global environment. Missing or explicitly unset values remain failures.'
      : 'Pass an explicit session ID. Empty text and zero-like text remain values.' }
  }
}
for (const [id, binding] of Object.entries(PERL_CONCEPTS)) {
  const concept = CONCEPTS[id]
  if (!concept) throw new Error(`concepts: Perl maps unknown concept ${id}`)
  concept.symbols.perl = binding.symbol
  if (binding.note) (concept.notes ??= {}).perl = binding.note
  if (binding.symbol.startsWith('LibTmux::Server::') && !binding.symbol.endsWith('::attach_argv')) {
    (concept.variants ??= {}).perl = [binding.symbol.replace('LibTmux::Server::', 'LibTmux::Async::Server::')]
  }
}
const PERL_ABSENT: Record<string, string> = {
  'attach-session': 'attach_argv builds caller-owned terminal arguments without performing attachment; the caller owns process and TTY lifetime.',
  'chain-commands': 'batch executes ordered independent requests, not a tmux command list in one invocation; command chaining is deferred.',
  'freeze-workspace': 'The JSON workspace distribution validates, plans and loads configurations; live-session export is outside the selected scope.',
  'list-windows': 'Traverse Session::window_links and resolve each link’s window, preserving explicit session placement and multiplicity.',
  'list-session-panes': 'Traverse the session’s window links and physical windows; choose explicitly whether repeated linked panes should repeat.',
  'active-window': 'Select the active captured WindowLink, then resolve its physical window.',
  'linked-sessions': 'Window::links returns WindowLink records; resolve each link’s session explicitly.',
  'pane-session': 'A physical pane’s window can be linked into several sessions; choose an explicit WindowLink context.',
  'pane-window-id': 'Use pane->window->id; the public pane relationship returns the physical Window rather than a separate ID reader.',
  'pane-session-id': 'Physical panes have no arbitrary session context; obtain the session ID through an explicit WindowLink.',
  'window-session-id': 'Use link->session->id; physical Window identity is separate from session placement.',
  'session-window-count': 'Count Session::window_links membership; repeated links remain distinct occurrences.',
  'window-pane-count': 'Count the Window::panes selection or use native Perl array length.',
  'server-alive': 'Explicit snapshot acquisition returns observed data or a typed failure; operational failures are not converted to false.',
  'raise-if-dead': 'Explicit acquisition already propagates typed operational failures.',
  'server-version': 'Read the acquired snapshot metadata version; the core has no standalone live version getter.',
  'config-file': 'config_file is a constructor setting; there is no public configuration-file accessor.',
  'socket-path': 'socket_path is a constructor selector; acquired snapshots record observed server scope separately.',
  'socket-name': 'socket_name is a constructor selector; no inferred name is added to captured handles.',
  'session-server': 'Captured handles retain a graph store, not a live Server or transport.',
  'window-server': 'Captured handles retain a graph store, not a live Server or transport.',
  'pane-server': 'Captured handles retain a graph store, not a live Server or transport.',
  'client-server': 'Captured handles retain a graph store, not a live Server or transport.',
  'refresh-session': 'Acquire a new snapshot; retained captured entities never refresh in place.',
  'refresh-window': 'Acquire a new snapshot; retained captured entities never refresh in place.',
  'refresh-pane': 'Acquire a new snapshot; retained captured entities never refresh in place.',
}
for (const [id, concept] of Object.entries(CONCEPTS)) {
  if (!concept.symbols.perl) (concept.absent ??= {}).perl = PERL_ABSENT[id]
    ?? 'No dedicated equivalent in the selected Perl surface. Explicit Server::cmd remains available for native tmux commands.'
}

// Common Lisp keeps captured relationships on ordinary generic functions.
// FETCH-SNAPSHOT performs acquisition; SESSIONS, WINDOWS, PANES and CLIENTS
// only traverse the retained observation.
const LISP_CONCEPTS: Record<string, { symbol: string; note?: string }> = {
  server: { symbol: 'libtmux:client', note: '`client` is a connection scope with one external-operation lease. Closing it cancels owned work and leaves the tmux daemon alive; `daemon` owns a daemon the library started.' },
  session: { symbol: 'libtmux:session/type', note: '`session` is an immutable captured entity. The same name also has a relation accessor with a distinct public identity.' },
  window: { symbol: 'libtmux:window/type', note: '`window` is a physical captured window. `window-link` preserves each session placement.' },
  pane: { symbol: 'libtmux:pane', note: '`pane` is an immutable captured physical pane.' },
  snapshot: { symbol: 'libtmux:fetch-snapshot', note: '`fetch-snapshot` acquires a new interval observation. Retained snapshots never refresh in place.' },
  'list-sessions': { symbol: 'libtmux:sessions', note: '`sessions` returns a fresh vector from a captured snapshot without contacting tmux.' },
  'list-windows': { symbol: 'libtmux:windows', note: '`windows` traverses a captured session. Repeated links preserve their physical-window multiplicity.' },
  'list-panes': { symbol: 'libtmux:panes', note: '`panes` traverses a captured window without contacting tmux.' },
  'list-session-panes': { symbol: 'libtmux:panes', note: '`panes` traverses captured observations; applying it to a session returns panes reachable through its retained links.' },
  'list-server-windows': { symbol: 'libtmux:windows', note: '`windows` on a snapshot returns captured physical windows once each.' },
  'list-server-panes': { symbol: 'libtmux:panes', note: '`panes` on a snapshot returns captured physical panes once each.' },
  'list-clients': { symbol: 'libtmux:clients', note: '`clients` returns fresh attached-client observations from a retained snapshot.' },
}
for (const [id, binding] of Object.entries(LISP_CONCEPTS)) {
  const concept = CONCEPTS[id]
  if (!concept) throw new Error(`concepts: Common Lisp maps unknown concept ${id}`)
  concept.symbols.lisp = binding.symbol
  if (binding.note) (concept.notes ??= {}).lisp = binding.note
}
// Haskell's Server is an owned handle whose operations are functions of its
// module. Session, Window and Pane are the detached records of Snapshot, and
// each operation takes the generation-bound reference for one.
const HASKELL_CONCEPTS: Record<string, { symbol: string; note: string; variants: string[] }> = {
  server: {
    symbol: 'LibTmux.Server', variants: ['LibTmux.Server#t:Server'],
    note: '`LibTmux.Server` owns the `Server` handle. `withOwnedServer` starts and retires a private daemon; `withServer` borrows an existing endpoint and releases its own resources afterwards. `killServer` retires the admitted daemon generation explicitly. Operations such as `capture` and `renameSession` are functions of this module that take the handle.',
  },
  session: {
    symbol: 'LibTmux.Snapshot#t:Session', variants: ['LibTmux.Snapshot#t:SessionRef'],
    note: '`Session` is a detached physical session. `WindowLink` records each placement of a window in it, and operations take a generation-bound `SessionRef`.',
  },
  window: {
    symbol: 'LibTmux.Snapshot#t:Window', variants: ['LibTmux.Snapshot#t:WindowRef'],
    note: '`Window` is a detached physical window, independent of its session placements. `WindowLink` records each session, index and window binding, and operations take a generation-bound `WindowRef`.',
  },
  pane: {
    symbol: 'LibTmux.Snapshot#t:Pane', variants: ['LibTmux.Snapshot#t:PaneRef'],
    note: '`Pane` is a detached physical pane. `PaneOccurrence` keeps the window placement it was seen in, and operations take a generation-bound `PaneRef`.',
  },
}
for (const [scope, targets] of Object.entries({
  server: '`GlobalSessionOptions` for session events or `GlobalWindowOptions` for window and pane events',
  session: '`SessionOptionsAt`', window: '`WindowOptionsAt`', pane: '`PaneOptionsAt`',
})) {
  HASKELL_CONCEPTS[`set-${scope}-hook`] = {
    symbol: 'LibTmux.Server#v:setHook', variants: ['LibTmux.Server#v:setHookWith'],
    note: `Pass ${targets}. \`setHook\` writes one numbered entry of the hook and checks the event's scope first.`,
  }
  HASKELL_CONCEPTS[`unset-${scope}-hook`] = {
    symbol: 'LibTmux.Server#v:unsetHook', variants: ['LibTmux.Server#v:unsetHookWith'],
    note: `Pass ${targets}. \`unsetHook\` removes every entry of the event at that scope.`,
  }
  ;(CONCEPTS[`${scope}-hooks`]!.absent ??= {}).haskell = 'No call lists every hook; `readHook` reads one event at one scope.'
}
for (const scope of ['session', 'window', 'pane']) (CONCEPTS[`run-${scope}-hook`]!.absent ??= {}).haskell = 'No public call runs a hook.'
for (const scope of ['session', 'window']) (CONCEPTS[`set-${scope}-hooks`]!.absent ??= {}).haskell = 'No call writes a whole hook; `setHook` writes one numbered entry.'
for (const [id, binding] of Object.entries(HASKELL_CONCEPTS)) {
  const concept = CONCEPTS[id]
  if (!concept) throw new Error(`concepts: Haskell maps unknown concept ${id}`)
  concept.symbols.haskell = binding.symbol
  ;(concept.notes ??= {}).haskell = binding.note
  ;(concept.variants ??= {}).haskell = binding.variants
}
const ERLANG_CONCEPTS: Record<string, { symbol: string; note?: string }> = {
  server: { symbol: 'tmux_server', note: '`open/1` observes an existing daemon and starts an endpoint owner. Domain rows remain immutable values.' },
  session: { symbol: '#tmux_model:session{}' },
  window: { symbol: '#tmux_model:window{}', note: 'A physical window can have several session memberships. `window_link` holds the session-relative index and active flag.' },
  pane: { symbol: '#tmux_model:pane{}' },
  snapshot: { symbol: 'tmux_server:snapshot/1', note: 'Captures a new graph over an observation interval. Retained snapshots never refresh.' },
  'server-cmd': { symbol: 'tmux_server:command/3', note: 'Executes an explicit command value with bounded output and separate outcome and cleanup evidence.' },
  'list-sessions': { symbol: 'tmux_snapshot:sessions/1', note: 'Returns captured rows without tmux I/O.' },
  'list-server-windows': { symbol: 'tmux_snapshot:windows/1', note: 'Returns unique captured physical windows. `window_links/1` lists session memberships.' },
  'list-server-panes': { symbol: 'tmux_snapshot:panes/1', note: 'Returns unique captured physical panes without tmux I/O.' },
  'list-windows': { symbol: 'tmux_snapshot:related/3', note: 'Pass `windows`, a captured session and its snapshot for a local relationship read.' },
  'list-panes': { symbol: 'tmux_snapshot:related/3', note: 'Pass `panes`, a captured physical window and its snapshot for a local relationship read.' },
  'capture-pane': { symbol: 'tmux_pane:capture/2' },
  'send-keys': { symbol: 'tmux_pane:send_keys/2' },
  'split-pane': { symbol: 'tmux_pane:split/2' },
  'respawn-pane': { symbol: 'tmux_pane:respawn/2' },
  'resize-pane': { symbol: 'tmux_pane:resize/2' },
  'kill-pane': { symbol: 'tmux_pane:kill/1' },
  'break-pane': { symbol: 'tmux_pane:break/4' },
  'join-pane': { symbol: 'tmux_pane:join/3' },
  'move-pane': { symbol: 'tmux_pane:move/3' },
  'swap-pane': { symbol: 'tmux_pane:swap/3' },
  'pipe-pane': { symbol: 'tmux_pane:pipe/3' },
  'new-session': { symbol: 'tmux_session:create/2' },
  'kill-session': { symbol: 'tmux_session:kill/1' },
  'rename-session': { symbol: 'tmux_session:rename/2' },
  'new-window': { symbol: 'tmux_window:create/2' },
  'kill-window': { symbol: 'tmux_window:kill/1', note: 'Removes the physical window and its memberships.' },
  'rename-window': { symbol: 'tmux_window:rename/2' },
  'select-layout': { symbol: 'tmux_window:select_layout/2' },
  'respawn-window': { symbol: 'tmux_window:respawn/2' },
  'link-window': { symbol: 'tmux_window_link:link/3' },
  'unlink-window': { symbol: 'tmux_window_link:unlink/2', note: 'Acts on one session-relative membership.' },
  'move-window': { symbol: 'tmux_window_link:move/3' },
  'swap-window': { symbol: 'tmux_window_link:swap/3' },
  'select-window': { symbol: 'tmux_window_link:select/1', note: 'Selects a captured membership in its session.' },
  'get-session': { symbol: 'tmux_session:get/2' },
  'get-window': { symbol: 'tmux_window:get/2' },
  'get-pane': { symbol: 'tmux_pane:get/2' },
  'list-buffers': { symbol: 'tmux_buffer:list/1' },
  'show-buffer': { symbol: 'tmux_buffer:show/2' },
  'load-buffer': { symbol: 'tmux_buffer:load/3' },
  'delete-buffer': { symbol: 'tmux_buffer:delete/2' },
  'paste-buffer': { symbol: 'tmux_buffer:paste/3' },
  'list-keys': { symbol: 'tmux_key:listing/1' },
  'bind-key': { symbol: 'tmux_key:bind/3' },
  'unbind-key': { symbol: 'tmux_key:unbind/2' },
  'start-server': { symbol: 'tmux_server:start_owned/1', note: 'Starts a private daemon and returns an ownership token.' },
  'kill-server': { symbol: 'tmux_server:stop_owned/1', note: 'Requires the ownership token for a library-owned daemon. Closing a borrowed endpoint preserves its daemon.' },
  'server-version': { symbol: 'tmux_server:version/1' },
  'source-file': { symbol: 'tmux_command:source_file/2', note: 'Builds a trusted command value. Execute it explicitly with `tmux_server:command/3`.' },
  'wait-for': { symbol: 'tmux_command:wait_for/2', note: 'Builds a command value; construction performs no I/O.' },
}
for (const [id, binding] of Object.entries(ERLANG_CONCEPTS)) {
  const concept = CONCEPTS[id]
  if (!concept) throw new Error(`concepts: Erlang maps unknown concept ${id}`)
  concept.symbols.erlang = binding.symbol
  if (binding.note) (concept.notes ??= {}).erlang = binding.note
}
CONCEPTS['list-session-panes']!.absent!.julia = 'Traverse `windows(session)` and `panes(window)` in the captured snapshot. `panes(snapshot)` has server-wide scope.'

const OCAML_CONCEPTS: Record<string, { symbol: string; note?: string; variants?: string[] }> = {
  server: { symbol: 'Libtmux_unix.Client', variants: ['Libtmux_eio.Client'], note: 'A client is a live, generation-bound server connection. Endpoint describes a socket without connecting; closing a client releases its resources.' },
  session: { symbol: 'Libtmux.Session.t' },
  window: { symbol: 'Libtmux.Window.t', note: 'A global window can have several session placements. Window_link holds the session, index and current flag.' },
  pane: { symbol: 'Libtmux.Pane.t' },
  'workspace-description': { symbol: 'Libtmux_workspace.Config.t' },
  'build-workspace': { symbol: 'Libtmux_unix.Workspace.await', variants: ['Libtmux_eio.Workspace.await'], note: 'Apply a validated Plan through submit, then await its retained execution receipt. Inspect preserves partial and late outcomes.' },
  snapshot: { symbol: 'Libtmux_unix.Client.capture', variants: ['Libtmux_eio.Client.capture'], note: 'Acquires a complete immutable graph over an interval. Earlier observations remain readable without refreshing.' },
  'list-sessions': { symbol: 'Libtmux.Snapshot.sessions', note: 'Reads an immutable array of already captured sessions without I/O.' },
  'list-windows': { symbol: 'Libtmux.Session.windows', note: 'Reads distinct captured global windows in this session. window_links preserves individual indexed placements.' },
  'list-panes': { symbol: 'Libtmux.Window.panes', note: 'Reads captured panes in one global window without I/O.' },
  'list-server-windows': { symbol: 'Libtmux.Snapshot.windows', note: 'Reads captured global windows; use window_links for indexed session placements.' },
  'list-server-panes': { symbol: 'Libtmux.Snapshot.panes' },
  'list-clients': { symbol: 'Libtmux.Snapshot.clients', note: 'Reads captured attached-client observations, separate from transport Client.t handles.' },
  'pane-window': { symbol: 'Libtmux.Pane.window' },
  'window-session': { symbol: 'Libtmux.Window_link.session', note: 'The session belongs to a placement. A global Window has no single containing session.' },
  'window-link-window': { symbol: 'Libtmux.Window_link.window' },
  'client-session': { symbol: 'Libtmux.Client_observation.session', note: 'Returns the captured session when the attached client had one.' },
  'get-session': { symbol: 'Libtmux.Snapshot.find_session', note: 'Exact opaque-ID lookup in an existing snapshot, without I/O or tmux target expansion.' },
  'get-window': { symbol: 'Libtmux.Snapshot.find_window', note: 'Exact opaque-ID lookup in an existing snapshot, without I/O.' },
  'get-pane': { symbol: 'Libtmux.Snapshot.find_pane', note: 'Exact opaque-ID lookup in an existing snapshot, without I/O.' },
  'window-index': { symbol: 'Libtmux.Window_link.index' },
  'window-active': { symbol: 'Libtmux.Window_link.is_current' },
}
for (const [concept, operation] of Object.entries({
  'capture-pane': 'capture_text', 'send-keys': 'send_keys', 'split-pane': 'split_pane',
  'respawn-pane': 'respawn_pane', 'clear-history': 'clear_history', 'set-pane-title': 'set_pane_title',
  'select-layout': 'select_layout', 'rotate-panes': 'rotate_panes', 'unlink-window': 'unlink_window_at',
  'new-session': 'create_session', 'new-window': 'create_window', 'kill-session': 'kill_session',
  'kill-window': 'kill_window', 'kill-pane': 'kill_pane', 'rename-session': 'rename_session',
  'rename-window': 'rename_window', 'select-window': 'select_window_at', 'select-pane': 'select_pane',
  'resize-pane': 'resize_pane', 'resize-window': 'resize_window', 'link-window': 'link_window',
  'move-window': 'move_window_at', 'break-pane': 'break_pane', 'move-pane': 'move_pane',
  'join-pane': 'move_pane', 'swap-pane': 'swap_panes', 'detach-client': 'request_detach_client_at',
  'refresh-client': 'refresh_client_at', 'switch-client': 'switch_client_at',
  'wait-for': 'wait_for', 'server-version': 'version',
})) OCAML_CONCEPTS[concept] = { symbol: `Libtmux_unix.Client.${operation}`, variants: [`Libtmux_eio.Client.${operation}`] }
for (const [prefix, owner, members] of [
  ['session', 'Session', ['id', 'name', 'attached']],
  ['window', 'Window', ['id', 'name', 'height', 'width', 'layout']],
  ['pane', 'Pane', ['id', 'index', 'height', 'width', 'title', 'active', 'current_command', 'current_path', 'pid', 'dead']],
] as const) for (const member of members) OCAML_CONCEPTS[`${prefix}-${member.replaceAll('_', '-')}`] = { symbol: `Libtmux.${owner}.${member}` }
for (const scope of ['server', 'session', 'window', 'pane']) {
  for (const [suffix, operation] of Object.entries({ options: 'capture_options', option: 'read_option', hooks: 'capture_hooks' })) {
    OCAML_CONCEPTS[`${scope}-${suffix}`] = { symbol: `Libtmux_unix.Client.${operation}`, variants: [`Libtmux_eio.Client.${operation}`], note: 'Pass the corresponding explicit Options scope; captured tables preserve their source and inheritance policy.' }
  }
  for (const [prefix, operation] of Object.entries({ 'set-': 'set_option', 'unset-': 'unset_option' })) OCAML_CONCEPTS[`${prefix}${scope}-option`] = { symbol: `Libtmux_unix.Client.${operation}`, variants: [`Libtmux_eio.Client.${operation}`] }
  for (const [prefix, operation] of Object.entries({ 'set-': 'set_hook', 'unset-': 'remove_hook' })) OCAML_CONCEPTS[`${prefix}${scope}-hook`] = { symbol: `Libtmux_unix.Client.${operation}`, variants: [`Libtmux_eio.Client.${operation}`] }
}
for (const scope of ['session', 'window', 'pane']) OCAML_CONCEPTS[`run-${scope}-hook`] = {
  symbol: 'Libtmux_unix.Client.run_hook', variants: ['Libtmux_eio.Client.run_hook'] }
for (const scope of ['server', 'session']) {
  OCAML_CONCEPTS[`${scope}-environment`] = { symbol: 'Libtmux_unix.Client.capture_environment', variants: ['Libtmux_eio.Client.capture_environment'], note: 'Pass Environment.Global for server values or Environment.Session with a bound session target. Acquisition is explicit.' }
  for (const [prefix, operation] of Object.entries({ 'set-': 'set_environment', 'unset-': 'unset_environment', 'remove-': 'remove_environment' })) OCAML_CONCEPTS[`${prefix}${scope}-environment`] = { symbol: `Libtmux_unix.Client.${operation}`, variants: [`Libtmux_eio.Client.${operation}`] }
}
for (const [id, binding] of Object.entries(OCAML_CONCEPTS)) {
  const concept = CONCEPTS[id]
  if (!concept) throw new Error(`concepts: OCaml maps unknown concept ${id}`)
  concept.symbols.ocaml = binding.symbol
  if (binding.note) (concept.notes ??= {}).ocaml = binding.note
  if (binding.variants) (concept.variants ??= {}).ocaml = binding.variants
}
for (const [id, reason] of Object.entries({
  'freeze-workspace': 'The workspace packages validate and apply descriptions; they do not export a live session as configuration.',
  'list-session-panes': 'Traverse Session.windows and Window.panes in the captured graph. Snapshot.panes has server-wide scope.',
  'pane-session': 'A pane belongs to a global window that can have several session placements. Traverse Window.links and Window_link.session.',
  'kill-server': 'Client.close releases transport resources. The public client API does not terminate a borrowed tmux daemon.',
  'server-from-env': 'Endpoint selection is explicit. Construct a named socket or socket path; the library does not infer an ambient server.',
})) (CONCEPTS[id]!.absent ??= {}).ocaml = reason
const CLOJURE_CONCEPTS: Record<string, { symbol: string; note?: string }> = {
  server: { symbol: 'libtmux.core/open!', note: 'Opens a closeable Java server client for an explicit endpoint. Acquisitions return persistent maps with explicit Java references for effects.' },
  session: { symbol: 'libtmux.core/sessions!', note: 'Acquires a vector of captured session maps. The session value is a map, not a wrapper class.' },
  window: { symbol: 'libtmux.data/windows', note: 'Traverses captured window-placement maps without I/O; the window value is a map with an explicit Java reference for effects.' },
  pane: { symbol: 'libtmux.data/panes', note: 'Traverses captured pane maps without I/O. Use keyword lookup for scalar observations and the preserved :tmux/ref for effects.' },
  'capture-pane': { symbol: 'libtmux.core/capture!' },
  'send-keys': { symbol: 'libtmux.core/send-keys!' },
  'split-pane': { symbol: 'libtmux.core/split-pane!' },
  'new-session': { symbol: 'libtmux.core/new-session!' },
  'new-window': { symbol: 'libtmux.core/new-window!' },
  'kill-server': { symbol: 'libtmux.core/kill-server!' },
  'list-sessions': { symbol: 'libtmux.core/sessions!', note: 'Acquires a new captured graph and returns its session maps; acquisition failure throws.' },
  'list-windows': { symbol: 'libtmux.data/windows', note: 'Traverses one capture locally. It does not issue a list-windows command.' },
  'list-panes': { symbol: 'libtmux.data/panes', note: 'Traverses one capture locally. It does not issue a list-panes command.' },
  'list-server-windows': { symbol: 'libtmux.core/windows!', note: 'Acquires a new graph and returns its window placements without deduplicating linked windows.' },
  'list-server-panes': { symbol: 'libtmux.core/panes!', note: 'Acquires a new graph and returns its pane occurrences.' },
  'list-clients': { symbol: 'libtmux.core/clients!' },
  snapshot: { symbol: 'libtmux.core/snapshot!', note: 'Acquires a captured graph of persistent values. Retained values do not refresh after mutation or close.' },
}
for (const [id, binding] of Object.entries(CLOJURE_CONCEPTS)) {
  const concept = CONCEPTS[id]
  if (!concept) throw new Error(`concepts: Clojure maps unknown concept ${id}`)
  concept.symbols.clojure = binding.symbol
  if (binding.note) (concept.notes ??= {}).clojure = binding.note
}
const RAKU_SEARCH_NOTE = 'Explicit acquisition returns a local, replayable selection; the pushdown policy decides which predicates tmux evaluates and which run locally.'
const RAKU_CONCEPTS: Record<string, { symbol: string; note?: string; variants?: string[] }> = {
  server: { symbol: 'LibTmux::Server' },
  session: { symbol: 'LibTmux::Model::Session' },
  window: { symbol: 'LibTmux::Model::Window', note: 'A physical window may have multiple WindowLink placements, including distinct indexes in one session.' },
  pane: { symbol: 'LibTmux::Model::Pane' },
  snapshot: { symbol: 'LibTmux::Server.snapshot', variants: ['LibTmux::Server.snapshot-async'], note: 'Explicit I/O captures an observation interval. Existing views and relationships remain local.' },
  'list-sessions': { symbol: 'LibTmux::Model::Snapshot.sessions' },
  'list-server-windows': { symbol: 'LibTmux::Model::Snapshot.windows', note: 'Physical windows occur once; window-links preserves placements.' },
  'list-server-panes': { symbol: 'LibTmux::Model::Snapshot.panes' },
  'list-clients': { symbol: 'LibTmux::Model::Snapshot.clients' },
  'list-windows': { symbol: 'LibTmux::Model::Session.window-links', note: 'Returns captured WindowLink placements. Follow each window relationship for the physical window.' },
  'list-panes': { symbol: 'LibTmux::Model::Window.panes' },
  'pane-window': { symbol: 'LibTmux::Model::Pane.window' },
  'window-session': { symbol: 'LibTmux::Model::WindowLink.session', note: 'The session belongs to a link, not to the physical Window.' },
  'window-link-window': { symbol: 'LibTmux::Model::WindowLink.window' },
  'client-session': { symbol: 'LibTmux::Model::Client.session' },
  'active-pane': { symbol: 'LibTmux::Model::Window.active-pane' },
  'active-window': { symbol: 'LibTmux::Model::Session.current-link', note: 'Returns the captured active WindowLink; its window relationship selects the physical window.' },
  'new-session': { symbol: 'LibTmux::Server.new-session' },
  'start-server': { symbol: 'LibTmux::Server.start', note: 'Starts an owned private daemon; close stops only an owned incarnation.' },
  'kill-server': { symbol: 'LibTmux::Server.kill-server', note: 'Explicitly terminates the observed daemon. Owned callers still close to join cleanup.' },
  'server-from-env': { symbol: 'LibTmux::Server.from-env', note: 'Explicitly imports TMUX environment data, verifies the daemon PID and binds that incarnation.' },
  'has-session': { symbol: 'LibTmux::Server.has-session', note: 'Checks one exact ID or name; acquisition and identity failures still throw.' },
  'run-shell': { symbol: 'LibTmux::Server.run-shell', variants: ['LibTmux::Server.run-shell-async'], note: 'Background acknowledgement does not establish job completion.' },
  'if-shell': { symbol: 'LibTmux::Server.if-shell', note: 'Branches use bounded Invocation values; the condition explicitly selects shell or FORMAT semantics.' },
  'source-file': { symbol: 'LibTmux::Server.source-file', note: 'Sources a literal pathname; parse-only validates without executing commands.' },
  'wait-for': { symbol: 'LibTmux::Server.wait-for', variants: ['LibTmux::Server.wait-for-async'], note: 'Waits, signals, locks or unlocks a named channel within the Server deadline.' },
  'server-cmd': { symbol: 'LibTmux::Server.command', variants: ['LibTmux::Server.command-async'] },
  'attach-session': { symbol: 'LibTmux::Server.attach', variants: ['LibTmux::Server.attach-async', 'LibTmux::Server.open-control', 'LibTmux::Server.open-control-async'], note: 'Returns a separately owned attachment with an explicit lifecycle.' },
  'server-version': { symbol: 'LibTmux::Server.capabilities', variants: ['LibTmux::Server.capabilities-async'], note: 'Client and observed daemon versions are distinct capability inputs.' },
  'chain-commands': { symbol: 'LibTmux::Server.run-batch', variants: ['LibTmux::Server.run-batch-async'], note: 'Returns per-operation evidence and partial results; this is not a transaction.' },
  // `query` takes the entity as an argument and `query-panes` and its siblings call it, so it realises each search.
  'search-sessions': { symbol: 'LibTmux::Server.query-sessions', variants: ['LibTmux::Server.query', 'LibTmux::Server.query-async'], note: RAKU_SEARCH_NOTE },
  'search-server-windows': { symbol: 'LibTmux::Server.query-windows', variants: ['LibTmux::Server.query', 'LibTmux::Server.query-async'], note: RAKU_SEARCH_NOTE },
  'search-server-panes': { symbol: 'LibTmux::Server.query-panes', variants: ['LibTmux::Server.query', 'LibTmux::Server.query-async'], note: RAKU_SEARCH_NOTE },
  'global-options': { symbol: 'LibTmux::Server.options', note: 'Pass :scope<session> or :scope<window> for the defaults new sessions and windows inherit.' },
}
for (const [owner, bindings] of Object.entries({
  SessionRef: { 'new-window': 'new-window', 'kill-session': 'kill', 'rename-session': 'rename', 'session-cmd': 'command',
    'refresh-session': 'inspect', 'next-window': 'next-window', 'previous-window': 'previous-window', 'last-window': 'last-window',
    'detach-session-clients': 'detach-clients', 'lock-session': 'lock' },
  WindowRef: { 'kill-window': 'kill', 'rename-window': 'rename', 'window-cmd': 'command', 'refresh-window': 'inspect',
    'select-layout': 'select-layout', 'next-layout': 'next-layout', 'previous-layout': 'previous-layout', 'resize-window': 'resize',
    'respawn-window': 'respawn', 'link-window': 'link', 'rotate-panes': 'rotate', 'last-pane': 'last-pane' },
  WindowLinkRef: { 'unlink-window': 'unlink', 'move-window': 'move', 'swap-window': 'swap', 'select-window': 'select' },
  PaneRef: { 'capture-pane': 'capture', 'send-keys': 'send-keys', 'split-pane': 'split', 'respawn-pane': 'respawn',
    'resize-pane': 'resize', 'kill-pane': 'kill', 'break-pane': 'break', 'join-pane': 'join', 'move-pane': 'move', 'swap-pane': 'swap',
    'pipe-pane': 'pipe', 'select-pane': 'select', 'clear-history': 'clear-history', 'set-pane-title': 'set-title',
    'copy-mode': 'copy-mode', 'clock-mode': 'clock-mode', 'send-prefix': 'send-prefix', 'reset-pane': 'reset',
    'pane-cmd': 'command', 'refresh-pane': 'inspect' },
  ClientRef: { 'detach-client': 'detach', 'refresh-client': 'refresh', 'switch-client': 'switch', 'lock-client': 'lock',
    'suspend-client': 'suspend', 'display-menu': 'menu-async', 'display-popup': 'popup-async', 'command-prompt': 'prompt-async',
    'confirm-before': 'confirm-async', 'prompt-history': 'prompt-history', 'clear-prompt-history': 'clear-prompt-history',
    'find-window': 'find-window' },
})) for (const [concept, method] of Object.entries(bindings)) RAKU_CONCEPTS[concept] = { symbol: `LibTmux::Model::${owner}.${method}` }
for (const [prefix, owner, fields] of [
  ['session', 'Session', ['id', 'name', 'created', 'path', 'group', 'grouped']],
  ['window', 'Window', ['id', 'name', 'height', 'width', 'layout', 'linked']],
  ['pane', 'Pane', ['id', 'index', 'height', 'width', 'title', 'active', 'current-command', 'current-path', 'pid', 'tty', 'dead', 'in-mode', 'window-id']],
  ['window', 'WindowLink', ['index', 'active', 'session-id']],
] as const) for (const field of fields) RAKU_CONCEPTS[`${prefix}-${field}`] = { symbol: `LibTmux::Model::${owner}.${field}` }
for (const scope of ['server', 'session', 'window', 'pane']) {
  for (const [suffix, method] of Object.entries({ options: 'entries', option: 'get' })) RAKU_CONCEPTS[`${scope}-${suffix}`] = {
    symbol: `LibTmux::Configuration::Options.${method}`, note: 'Use the corresponding server or reference options facade; acquisition is explicit.' }
  for (const method of ['set', 'unset']) RAKU_CONCEPTS[`${method}-${scope}-option`] = { symbol: `LibTmux::Configuration::Options.${method}` }
  RAKU_CONCEPTS[`${scope}-hooks`] = { symbol: 'LibTmux::Configuration::Hooks.list', note: 'Use the explicitly scoped hooks facade.' }
  for (const method of ['set', 'unset']) RAKU_CONCEPTS[`${method}-${scope}-hook`] = { symbol: `LibTmux::Configuration::Hooks.${method}` }
}
for (const scope of ['session', 'window', 'pane']) RAKU_CONCEPTS[`run-${scope}-hook`] = { symbol: 'LibTmux::Configuration::Hooks.run' }
for (const scope of ['server', 'session']) {
  RAKU_CONCEPTS[`${scope}-environment`] = { symbol: 'LibTmux::Configuration::Environment.list', note: 'Use the corresponding server or session environment facade.' }
  RAKU_CONCEPTS[`${scope}-get-environment`] = { symbol: 'LibTmux::Configuration::Environment.get' }
  for (const method of ['set', 'unset', 'remove']) RAKU_CONCEPTS[`${method}-${scope}-environment`] = { symbol: `LibTmux::Configuration::Environment.${method}` }
}
for (const [concept, method] of Object.entries({ 'list-buffers': 'list', 'show-buffer': 'get', 'set-buffer': 'put', 'delete-buffer': 'delete', 'paste-buffer': 'paste' })) {
  RAKU_CONCEPTS[concept] = { symbol: `LibTmux::Configuration::Buffers.${method}`, note: 'Buffer content is byte data; file I/O remains a separate caller operation.' }
}
for (const [concept, method] of Object.entries({ 'list-keys': 'list', 'bind-key': 'bind', 'unbind-key': 'unbind' })) RAKU_CONCEPTS[concept] = { symbol: `LibTmux::Configuration::KeyBindings.${method}` }
// Other ports map their Server accessor for each of these to the same concept; in Raku it returns the facade that realises it.
// `key-bindings` stays unmapped: no port maps a Server accessor to `list-keys`, and that concept ranks as a listing.
for (const [concept, accessor] of Object.entries({ 'server-options': 'options', 'server-hooks': 'hooks', 'server-environment': 'environment', 'list-buffers': 'buffers' })) {
  (RAKU_CONCEPTS[concept]!.variants ??= []).push(`LibTmux::Server.${accessor}`)
}
for (const [id, binding] of Object.entries(RAKU_CONCEPTS)) {
  const concept = CONCEPTS[id]
  if (!concept) throw new Error(`concepts: Raku maps unknown concept ${id}`)
  concept.symbols.raku = binding.symbol
  if (binding.note) (concept.notes ??= {}).raku = binding.note
  if (binding.variants) (concept.variants ??= {}).raku = binding.variants
}
for (const [id, reason] of Object.entries({
  'workspace-description': 'Workspace functionality is outside the Raku core library scope.',
  'build-workspace': 'Workspace functionality is outside the Raku core library scope.',
  'freeze-workspace': 'Workspace functionality is outside the Raku core library scope.',
  'pane-session': 'A pane belongs to a physical window, which can have several session links. Traverse window.links and each link.session.',
  'pane-session-id': 'A physical pane has no single session identity; inspect its window links.',
  'session-from-env': 'Session targeting is explicit and incarnation-bound.',
  'load-buffer': 'Read file bytes with native Raku I/O and pass them to Buffers.put.',
  'save-buffer': 'Acquire bytes with Buffers.get and write them with native Raku I/O.',
})) (CONCEPTS[id]!.absent ??= {}).raku = reason

registerLeanConcepts(CONCEPTS)
registerPhpConcepts(CONCEPTS)

for (const concept of Object.values(CONCEPTS)) {
  concept.absent ??= {}
  if (!concept.symbols.raku) concept.absent.raku ??= 'No direct Raku mapping is recorded for this operation; consult the native API reference.'
  if (!concept.symbols.powershell) concept.absent.powershell ??= 'No source-verified PowerShell equivalent is recorded for this operation.'
  if (!concept.symbols.julia) concept.absent.julia ??= 'No source-verified Julia equivalent is recorded for this operation.'
  if (!concept.symbols.elixir) concept.absent.elixir ??= 'No source-verified Elixir equivalent is recorded for this operation.'
  if (!concept.symbols.haskell) concept.absent.haskell ??= 'No public Haskell equivalent is implemented; the current modules expose scalar values and version parsing.'
  if (!concept.symbols.erlang) concept.absent.erlang ??= 'No source-verified Erlang equivalent is recorded for this operation.'
  if (!concept.symbols.ruby) concept.absent.ruby ??= 'No source-verified Ruby equivalent is recorded for this operation.'
  if (!concept.symbols.lua) concept.absent.lua ??= 'No source-verified Lua equivalent is recorded for this operation.'
  if (!concept.symbols.kotlin) concept.absent.kotlin ??= 'No source-verified Kotlin equivalent is recorded for this operation.'
  if (!concept.symbols.scala) concept.absent.scala ??= 'No source-verified Scala equivalent is recorded for this operation.'
  if (!concept.symbols.fsharp) concept.absent.fsharp ??= 'No source-verified F# equivalent is recorded for this operation.'
  if (!concept.symbols.ocaml) concept.absent.ocaml ??= 'No direct public OCaml equivalent is recorded for this operation.'
  if (!concept.symbols.clojure) concept.absent.clojure ??= 'No source-verified Clojure equivalent is recorded for this operation.'
  if (!concept.symbols.lisp) concept.absent.lisp ??= 'No source-verified Common Lisp equivalent is recorded for this operation.'
}

for (const [concept, variants] of Object.entries({
  server: ['libtmux_blocking.Server'],
  'new-session': ['libtmux_blocking.Server.new_session'],
  'capture-pane': ['libtmux_blocking.Server.capture'],
  'select-window': ['libtmux_tokio.WindowLink.select'],
  'unlink-window': ['libtmux_tokio.WindowLink.unlink'],
  'move-window': ['libtmux_tokio.WindowLink.move_to'],
  'swap-window': ['libtmux_tokio.WindowLink.swap_with'],
})) (CONCEPTS[concept]!.variants ??= {}).rs = variants

/** A Rust client id as the model spells it now: `libtmux_tokio.Server` is `libtmux.tokio.Server`. */
export const rustClientId = (id: string) => id.replace(/^libtmux_(blocking|tokio)\./, 'libtmux.$1.')
/** A Rust declaration id without the crate the model now names, as the bindings written before it spell it: `pane.Pane.window`. */
export const rustSourceId = (id: string) => rustClientId(id).replace(/^(?:libtmux_core|libtmux\.tokio|tmux_workspace)\./, '')

/** Resolve the binding that exists in this source, retaining pre-split release identities. */
export function conceptTarget(concept: Concept, port: string, symbols: readonly ApiSymbol[]): string | undefined {
  const targets = [concept.symbols[port], ...(port === 'rs' ? concept.variants?.rs ?? [] : [])].filter(Boolean)
  for (const target of targets) {
    const exact = symbols.find((symbol) => (symbol.publicId ?? symbol.id) === target)
    if (exact) return exact.publicId ?? exact.id
    if (port !== 'rs') continue
    const clientPath = symbols.find((symbol) => rustClientId(symbol.publicId ?? symbol.id) === rustClientId(target))
    if (clientPath) return clientPath.publicId ?? clientPath.id
    const matches = symbols.filter((symbol) => symbol.id !== rustSourceId(symbol.id) &&
      rustSourceId(symbol.id) === target.replace(/^src\./, ''))
    if (matches.length === 1) return matches[0].publicId ?? matches[0].id
  }
  return undefined
}

/** Every concept naming this symbol, including concepts sharing an overload group. */
export function conceptsFor(port: string, publicId: string, sourceId?: string): Concept[] {
  const canonical = (id: string) => port === 'rs' ? rustClientId(id) : id
  const ids = new Set([canonical(publicId), ...(port === 'rs' && sourceId ? [rustSourceId(sourceId)] : [])])
  return Object.values(CONCEPTS).filter((c) => ids.has(canonical(c.symbols[port] ?? '')) ||
    c.variants?.[port]?.some((id) => ids.has(canonical(id))))
}
