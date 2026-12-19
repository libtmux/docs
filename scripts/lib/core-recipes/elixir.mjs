import { execFileSync } from 'node:child_process'
import { chmodSync, mkdirSync, realpathSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { checkoutOf, instrumentLines, quickstartSource, withoutMarks } from './common.mjs'

export { withoutMarks }

/** Record return values for the three creations the quickstart does not bind. */
const ELIXIR_HELPER = `defmodule DocsMark do
  @traced [{LibTmux.Server, :new_session!, 3}, {LibTmux.Pane, :split!, 3}, {LibTmux.Session, :new_window!, 4}]

  def begin_scope(socket) do
    Process.put(:docs_socket, socket)
    watch()
  end

  def mark(step, value) do
    {_, status} = System.cmd(System.fetch_env!("LIBTMUX_DOCS_MARK"), [step, JSON.encode!(value)])

    if status != 0 do
      raise "recording #{step} failed with exit #{status}"
    end
  end

  def returned(name) do
    tracee = self()
    delivered = :erlang.trace_delivered(tracee)
    receive do
      {:trace_delivered, ^tracee, ^delivered} -> :ok
    after
      3_000 -> raise "trace delivery timed out for #{inspect(name)}"
    end

    send(:docs_mark_tracer, {:get, self(), name})
    receive do
      {:docs_mark, {:ok, value}} -> value
      {:docs_mark, :error} -> raise "no return recorded for #{inspect(name)}"
    after
      3_000 -> raise "return lookup timed out for #{inspect(name)}"
    end
  end

  defp watch do
    if Process.whereis(:docs_mark_tracer) == nil do
      tracer = spawn(fn -> loop(%{}) end)
      Process.register(tracer, :docs_mark_tracer)
      :erlang.trace(self(), true, [:call, {:tracer, tracer}])

      for {module, function, arity} <- @traced do
        Code.ensure_loaded!(module)
        :erlang.trace_pattern({module, function, arity}, [{:_, [], [{:return_trace}]}], [:local])
      end
    end
  end

  defp loop(state) do
    receive do
      {:trace, _, :return_from, {module, function, _}, value} ->
        loop(Map.put(state, {module, function}, value))

      {:get, from, name} ->
        send(from, {:docs_mark, Map.fetch(state, name)})
        loop(state)

      _ ->
        loop(state)
    end
  end
end
`

/** Insert a mark after each step's statement; the mark ends in the trailer the displayed copy is stripped by. */
export function instrumentElixir(source, steps) {
  return instrumentLines(source, steps, (step) => `DocsMark.mark(${JSON.stringify(step.id)}, ${step.value}) # docs:mark`, '#')
}

const shellArg = (value) => "'" + value.replaceAll("'", "'\"'\"'") + "'"
const elixirString = (value) => JSON.stringify(value).replaceAll('#{', '\\#{')
const counts = '%{sessions: map_size(snapshot.sessions), windows: map_size(snapshot.windows), panes: map_size(snapshot.panes)}'
const created = (module, method) => `Map.take(DocsMark.returned({LibTmux.${module}, :${method}!}), [:id])`

export const RECIPES = {
  'typed-graph': {
    capability: 'typed-graph',
    file: 'quickstart.exs',
    stepMap: 'hand-written',
    paneCommands: ['cat'],
    inPlaceFirst: ['-D'],
    source: (root) => quickstartSource(root, 'elixir', 'quickstart.exs'),
    checkout: (port, env, expand) => checkoutOf(port, env, expand),
    socket: { pattern: 'libtmux-[0-9a-f]{16}', fixed: 'libtmux-0123456789abcdef' },
    helpers: [{ file: 'docs_mark.exs', source: ELIXIR_HELPER }],
    steps: [
      { id: 'create', label: 'Server.new_session!', anchor: 'Server.new_session!(', type: 'map', value: created('Server', 'new_session') },
      { id: 'layout', label: 'Server.snapshot!', anchor: 'Server.snapshot!(server)', occurrence: 1, type: 'Snapshot', value: counts },
      { id: 'session', label: 'Selection.one!', anchor: 'Snapshot.sessions() |> Selection.one!()', type: 'Session', value: '%{id: session.id, name: session.name}' },
      { id: 'pane', label: 'Selection.one!', anchor: 'Snapshot.panes() |> Selection.one!()', type: 'Pane', value: '%{id: pane.id}' },
      { id: 'session-ref', label: 'Ref.from_observation', anchor: 'Ref.from_observation(session)', type: 'Ref', value: '%{id: session_ref.id}' },
      { id: 'pane-ref', label: 'Ref.from_observation', anchor: 'Ref.from_observation(pane)', type: 'Ref', value: '%{id: pane_ref.id}' },
      { id: 'split', label: 'Pane.split!', anchor: 'Pane.split!(', type: 'map', value: created('Pane', 'split') },
      { id: 'new-window', label: 'Session.new_window!', anchor: 'Session.new_window!(', type: 'map', value: created('Session', 'new_window') },
      { id: 'snapshot', label: 'Server.snapshot!', anchor: 'Server.snapshot!(server)', occurrence: 2, type: 'Snapshot', value: counts },
      { id: 'windows', label: 'Selection.size', anchor: 'Snapshot.windows() |> Selection.size()', type: 'integer', value: 'windows' },
      { id: 'panes', label: 'Selection.size', anchor: 'Snapshot.panes() |> Selection.size()', type: 'integer', value: 'panes' },
      { id: 'retire', label: 'Server.with_owned', anchor: 'Server.with_owned(', marker: 'end)', scopeExit: true, stopsServer: true, type: 'socket removed', value: 'not File.exists?(Process.get(:docs_socket))' },
    ],
    probe: ({ commands }) => commands.length > 0 && commands.every((command) => command[0] === 'list-commands' && command.some((word) => word.includes('#{pid}'))),
    instrument(source, steps) {
      const lines = source.split('\n')
      const position = (anchor) => lines.findIndex((line) => line.includes(anchor)) + 1
      const marked = instrumentElixir(source, steps.map((step) => {
        if (step.scopeExit) return { ...step, after: position(step.marker), indent: 0 }
        return step
      })).split('\n')
      const opening = marked.findIndex((line) => line.includes('Server.with_owned('))
      marked.splice(opening + 1, 0, '  DocsMark.begin_scope(server.socket) # docs:mark')
      return marked.join('\n')
    },
    command: (dir) => [join(dir, 'program')],
    toolchain: () => ({ elixir: /Elixir (\S+)/.exec(execFileSync('elixir', ['--version'], { encoding: 'utf8' }))?.[1] ?? 'unknown', otp: execFileSync('erl', ['-noshell', '-eval', 'io:format("~s", [erlang:system_info(otp_release)]), halt().'], { encoding: 'utf8' }) }),
    /** Write the displayed and the marked copy, each installing the checkout itself where the program names the registry, and build it once. */
    build({ sandbox, checkout, code, marked, helpers }) {
      const dependency = '{:libtmux, "~> 0.2.2"}'
      const installDir = join(sandbox, 'install')
      const realTmux = execFileSync('sh', ['-c', 'command -v tmux'], { encoding: 'utf8' }).trim()
      mkdirSync(join(sandbox, 'tmp'), { recursive: true })
      mkdirSync(installDir, { recursive: true })
      for (const [dir, source] of [['exact', code], ['marked', marked]]) {
        mkdirSync(join(sandbox, dir, 'bin'), { recursive: true })
        if (!source.includes(dependency)) throw new Error(`the program no longer installs ${dependency}`)
        writeFileSync(join(sandbox, dir, this.file), source.replace(dependency, `{:libtmux, path: ${elixirString(checkout)}}`))
        // An owned server and its commands get a minimal environment, so the shim's settings are written into the tmux
        // the program finds, and the foreground daemon keeps the process the native helper started.
        writeFileSync(join(sandbox, dir, 'bin/tmux'), `#!/bin/sh\nif [ "$1" = -D ]; then exec ${shellArg(realTmux)} "$@"; fi\nexport LIBTMUX_DOCS_TRACE=${shellArg(join(sandbox, `${dir}.trace`))} LIBTMUX_DOCS_REAL_TMUX=${shellArg(realTmux)} LIBTMUX_DOCS_SANDBOX=${shellArg(realpathSync(sandbox))} LIBTMUX_DOCS_PANE_COMMANDS=${shellArg(this.paneCommands.join(','))} LIBTMUX_DOCS_PORT=elixir LIBTMUX_DOCS_WINDOW_NAMES=libtmux_io,tmux NODE_COMPILE_CACHE=${shellArg(join(sandbox, 'node-cache'))}\nexec /bin/sh ${shellArg(join(sandbox, 'bin/tmux'))} "$@"\n`)
        chmodSync(join(sandbox, dir, 'bin/tmux'), 0o755)
        const preload = dir === 'marked' ? ` -r ${shellArg(join(sandbox, dir, 'docs_mark.exs'))}` : ''
        writeFileSync(join(sandbox, dir, 'program'), `#!/bin/sh\nPATH=${shellArg(join(sandbox, dir, 'bin'))}:$PATH\nTMPDIR=${shellArg(join(sandbox, 'tmp'))}\nMIX_INSTALL_DIR=${shellArg(installDir)}\nMIX_ENV=prod\nHEX_OFFLINE=1\nMIX_HOME=${shellArg(join(installDir, 'home'))}\nLIBTMUX_DOCS_WINDOW_NAMES=libtmux_io,tmux\nexport PATH TMPDIR MIX_INSTALL_DIR MIX_ENV HEX_OFFLINE MIX_HOME LIBTMUX_DOCS_WINDOW_NAMES\nexec elixir${preload} ${shellArg(join(sandbox, dir, this.file))}\n`)
        chmodSync(join(sandbox, dir, 'program'), 0o755)
      }
      for (const helper of helpers) writeFileSync(join(sandbox, 'marked', helper.file), helper.source)
      // Compile the checkout now, so neither timed run does.
      writeFileSync(join(sandbox, 'warm.exs'), `Mix.install([{:libtmux, path: ${elixirString(checkout)}}])\n`)
      execFileSync('elixir', [join(sandbox, 'warm.exs')], { stdio: ['ignore', 'inherit', 'inherit'], env: { ...process.env, MIX_INSTALL_DIR: installDir, MIX_ENV: 'prod', HEX_OFFLINE: '1', MIX_HOME: join(installDir, 'home'), MIX_ARCHIVES: join(installDir, 'home/archives') } })
    },
  },
}
