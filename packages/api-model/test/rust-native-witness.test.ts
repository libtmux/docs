import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const python = (code: string) => JSON.parse(execFileSync('python3', ['-B', '-c', `
import importlib.util, json
spec = importlib.util.spec_from_file_location('sandbox', 'scripts/example_tmux_sandbox.py')
sandbox = importlib.util.module_from_spec(spec)
spec.loader.exec_module(sandbox)
${code}
`], { cwd: root, encoding: 'utf8' }))

describe('native capture witness', () => {
  it('requires opt-in to record the private default socket from the CLI', () => {
    expect(python(`
import os, pathlib, subprocess, sys, tempfile
with tempfile.TemporaryDirectory() as temporary:
    root = pathlib.Path(temporary)
    binary = root / 'tmux'
    binary.write_text('#!/bin/sh\\nexit 0\\n')
    binary.chmod(0o700)
    env = dict(os.environ, LIBTMUX_TEST_TMUX=str(binary))
    for mode, flags in [('strict', []), ('default', ['--allow-default-socket'])]:
        out = root / mode
        run = subprocess.run([sys.executable, sandbox.__file__, '--output-dir', str(out),
                              *flags, '--', 'tmux', 'list-sessions'], env=env, capture_output=True)
        assert (out / 'result.json').exists(), run.stderr
        result = json.loads((out / 'result.json').read_bytes())
        if mode == 'strict':
            assert run.returncode == 1 and result['status'] == 125, result
            assert result['cleanup']['selectionRefused'], result
        else:
            assert run.returncode == 0 and result['passed'], result
            [endpoint] = result['cleanup']['endpoints']
            path = pathlib.Path(endpoint['socket'])
            assert path.name == 'default' and not path.parent.parent.exists(), endpoint
    print(json.dumps(True))`)).toBe(true)
  })

  it('selects the test executable before PATH and treats blank overrides as unset', () => {
    expect(python(`
import os, pathlib, subprocess, sys, tempfile
with tempfile.TemporaryDirectory(prefix='capture-executable-test-') as temporary:
    root = pathlib.Path(temporary)
    for name in ['tmux', 'selected-tmux']:
        binary = root / name
        binary.write_text('#!' + sys.executable + '\\nprint(' + repr(name) + ')\\n')
        binary.chmod(0o700)
    for index, (override, expected) in enumerate([
        (str(root / 'selected-tmux'), 'selected-tmux'), ('', 'tmux'), (' \\t\\n', 'tmux')
    ]):
        output = root / str(index)
        output.mkdir()
        recorder = sandbox.ExampleTmuxSandbox(output, dict(os.environ,
            PATH=str(root) + os.pathsep + os.environ['PATH'], LIBTMUX_TEST_TMUX=override))
        try:
            actual = subprocess.check_output(['tmux', '-V'], env=recorder.env, text=True).strip()
            assert actual == expected, (override, actual, expected)
        finally:
            recorder.finish(False)
    print(json.dumps(True))`)).toBe(true)
  })

  it('removes inherited socket selectors from the program and native tmux child', () => {
    expect(python(`
import os, pathlib, subprocess, sys, tempfile
selectors = ['TMUX', 'TMUX_PANE', 'LIBTMUX_SOCKET', 'LIBTMUX_SOCKET_PATH',
             'LIBTMUX_SOCKET_NAME', 'TMUX_SOCKET']
with tempfile.TemporaryDirectory(prefix='capture-environment-test-') as temporary:
    root = pathlib.Path(temporary)
    binary = root / 'tmux'
    inspect = 'import json, os\\nprint(json.dumps({key: os.environ[key] for key in ' + repr(selectors) + ' if key in os.environ}))\\n'
    binary.write_text('#!' + sys.executable + '\\n' + inspect)
    binary.chmod(0o700)
    env = dict(os.environ, PATH=str(root) + os.pathsep + os.environ['PATH'])
    env.update({key: 'inherited-selector' for key in selectors})
    recorder = sandbox.ExampleTmuxSandbox(root, env)
    try:
        program = subprocess.check_output([sys.executable, '-c', inspect], env=recorder.env)
        assert json.loads(program) == {}, program
        child_env = dict(recorder.env, **{key: 'child-selector' for key in selectors})
        child = subprocess.check_output(['tmux', '-V'], env=child_env)
        assert json.loads(child) == {}, child
    finally:
        recorder.finish(False)
    print(json.dumps(True))`)).toBe(true)
  })

  it('runs copied API programs without inherited selectors and reports the selected executable', () => {
    expect(python(`
import hashlib, os, pathlib, shlex, subprocess, sys, tempfile
selectors = ['TMUX', 'TMUX_PANE', 'LIBTMUX_SOCKET', 'LIBTMUX_SOCKET_PATH',
             'LIBTMUX_SOCKET_NAME', 'TMUX_SOCKET']
with tempfile.TemporaryDirectory(prefix='capture-api-environment-test-') as temporary:
    root = pathlib.Path(temporary)
    for name in ['tmux', 'selected-tmux']:
        binary = root / name
        binary.write_text('#!' + sys.executable + '\\nprint(' + repr(name) + ')\\n')
        binary.chmod(0o700)
    source = 'import json, os, subprocess\\nprint(json.dumps({key: os.environ[key] for key in ' + repr(selectors) + ' if key in os.environ}))\\nprint(subprocess.check_output(["tmux", "-V"], text=True).strip())\\n'
    command = shlex.quote(sys.executable) + ' main.py'
    revision = 'a' * 40
    example = dict(port='py', page='ports/py/reference/server', symbol='server.Server',
                   sourceRevision=revision, files=[dict(name='main.py', block=0,
                   sha256=hashlib.sha256(source.encode()).hexdigest())],
                   consoleBlocks=[1], shellRecipe=[command], expectedOutputs=[['{}', 'selected-tmux']])
    manifest = root / 'examples.json'
    manifest.write_text(json.dumps(dict(examples=[example])))
    model = root / 'model.json'
    blocks = [dict(lang='python', code=source), dict(lang='console', code='$ ' + command + '\\n')]
    model.write_text(json.dumps(dict(symbols=[dict(id='server.Server',
        source=dict(revision=revision), doc=dict(examples=blocks))])))
    output = root / 'record'
    env = dict(os.environ, PATH=str(root) + os.pathsep + os.environ['PATH'],
               LIBTMUX_TEST_TMUX=str(root / 'selected-tmux'))
    env.update({key: 'inherited-selector' for key in selectors})
    result = subprocess.run([sys.executable, 'scripts/check-example-prose.py',
        '--example', 'api', '--port', 'py', '--page', 'reference/server',
        '--verification-manifest', str(manifest), '--api-model', str(model),
        '--output-dir', str(output)], env=env, capture_output=True)
    assert result.returncode == 0, (result.stdout, result.stderr)
    record = json.loads((output / 'result.json').read_text())
    assert record['passed'] and record['tmuxVersion'] == 'selected-tmux', record
    print(json.dumps(True))`)).toBe(true)
  })

  it('routes default and named sockets into a fresh marked 0700 directory', () => {
    expect(python(`
import os, pathlib, stat, subprocess, sys, tempfile
with tempfile.TemporaryDirectory(prefix='capture-directory-test-') as temporary:
    root = pathlib.Path(temporary)
    binary = root / 'tmux'
    binary.write_text('#!' + sys.executable + '\\n')
    binary.chmod(0o700)
    directories = set()
    for index, (args, name) in enumerate([
        (['-N', 'list-sessions'], 'default'),
        (['-L', 'named', '-N', 'list-sessions'], 'named'),
        (['-Ljoined', '-N', 'list-sessions'], 'joined')
    ]):
        output = root / str(index)
        output.mkdir()
        recorder = sandbox.ExampleTmuxSandbox(output, dict(os.environ,
            PATH=str(root) + os.pathsep + os.environ['PATH'],
            TMUX_TMPDIR='/must-not-use', LIBTMUX_TEST_SANDBOX='/must-not-use'))
        try:
            assert stat.S_IMODE(recorder.directory.stat().st_mode) == 0o700
            assert recorder.env.get('LIBTMUX_TEST_SANDBOX') == recorder.env['TMUX_TMPDIR'] == str(recorder.directory)
            directories.add(str(recorder.directory))
            subprocess.run(['tmux', *args], env=recorder.env, check=True)
            entry = json.loads(recorder.trace.read_text())
            assert entry['socket'] == str(recorder.directory / ('tmux-' + str(os.getuid())) / name)
            assert entry['directoryRouted'] is True
        finally:
            report = recorder.finish(True)
        assert report['passed'] and not recorder.directory.exists(), report
    assert len(directories) == 3
    print(json.dumps(True))`)).toBe(true)
  })

  it('rejects missing, blank, mismatched and non-private directory markers before dispatch', () => {
    expect(python(`
import os, pathlib, subprocess, sys, tempfile
with tempfile.TemporaryDirectory(prefix='capture-marker-test-') as temporary:
    root = pathlib.Path(temporary)
    invoked = root / 'invoked'
    binary = root / 'tmux'
    binary.write_text('#!' + sys.executable + '\\nfrom pathlib import Path\\nPath(' + repr(str(invoked)) + ').touch()\\n')
    binary.chmod(0o700)
    for index, case in enumerate(['missing', 'empty', 'whitespace', 'mismatch', 'mode']):
        output = root / str(index)
        output.mkdir()
        recorder = sandbox.ExampleTmuxSandbox(output, dict(os.environ,
            PATH=str(root) + os.pathsep + os.environ['PATH']))
        env = dict(recorder.env)
        if case == 'missing': env.pop('LIBTMUX_TEST_SANDBOX', None)
        elif case == 'empty': env['LIBTMUX_TEST_SANDBOX'] = ''
        elif case == 'whitespace': env['LIBTMUX_TEST_SANDBOX'] = ' \\t'
        elif case == 'mismatch': env['LIBTMUX_TEST_SANDBOX'] = str(root)
        else: recorder.directory.chmod(0o755)
        try:
            result = subprocess.run(['tmux', '-L', 'owned', 'new-session', '-d'],
                                    env=env, capture_output=True)
            assert result.returncode == 125 and not invoked.exists(), (case, result.returncode)
        finally:
            recorder.directory.chmod(0o700)
            recorder.finish(False)
    print(json.dumps(True))`)).toBe(true)
  })

  it('allows an explicit private socket without a directory marker', () => {
    expect(python(`
import os, pathlib, subprocess, sys, tempfile
with tempfile.TemporaryDirectory(prefix='capture-explicit-path-test-') as temporary:
    root = pathlib.Path(temporary)
    binary = root / 'tmux'
    binary.write_text('#!' + sys.executable + '\\n')
    binary.chmod(0o700)
    recorder = sandbox.ExampleTmuxSandbox(root, dict(os.environ,
        PATH=str(root) + os.pathsep + os.environ['PATH']))
    recorder.env.pop('LIBTMUX_TEST_SANDBOX', None)
    subprocess.run(['tmux', '-S', str(root / 'private.sock'), 'list-sessions'],
                   env=recorder.env, check=True)
    report = recorder.finish(True)
    assert report['passed'] and not recorder.directory.exists(), report
    print(json.dumps(True))`)).toBe(true)
  })

  it('refuses directory-routed teardown after the marker is removed', () => {
    expect(python(`
import os, pathlib, socket, subprocess, sys, tempfile
with tempfile.TemporaryDirectory(prefix='capture-teardown-marker-test-') as temporary:
    root = pathlib.Path(temporary)
    invoked = root / 'invoked'
    binary = root / 'tmux'
    binary.write_text('#!' + sys.executable + '\\nfrom pathlib import Path\\nPath(' + repr(str(invoked)) + ').touch()\\n')
    binary.chmod(0o700)
    recorder = sandbox.ExampleTmuxSandbox(root, dict(os.environ,
        PATH=str(root) + os.pathsep + os.environ['PATH']))
    parent = recorder.directory / ('tmux-' + str(os.getuid()))
    parent.mkdir(mode=0o700)
    path = parent / 'default'
    recorder.trace.write_text(json.dumps(dict(socket=str(path), existed=False,
                                             directoryRouted=True)) + '\\n')
    try:
        with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as listener:
            listener.bind(str(path))
            listener.listen(1024)
            recorder.env.pop('LIBTMUX_TEST_SANDBOX', None)
            try:
                recorder.finish(False)
            except ValueError:
                assert not invoked.exists()
            else:
                raise AssertionError('unmarked directory-routed teardown was accepted')
    finally:
        recorder.env['LIBTMUX_TEST_SANDBOX'] = str(recorder.directory)
        recorder.finish(False)
    print(json.dumps(True))`)).toBe(true)
  })

  it('refuses an unqualified daemon command and retains the refusal if the caller ignores it', () => {
    expect(python(`
import os, pathlib, subprocess, sys, tempfile
with tempfile.TemporaryDirectory(prefix='capture-socket-test-') as temporary:
    output = pathlib.Path(temporary)
    binary = output / 'tmux'
    binary.write_text('#!' + sys.executable + '\\nimport sys\\nprint("tmux stand-in")\\n')
    binary.chmod(0o700)
    recorder = sandbox.ExampleTmuxSandbox(output, dict(os.environ, PATH=str(output) + os.pathsep + os.environ['PATH']), explicit_socket=True)
    allowed = subprocess.run(['tmux', '-V'], env=recorder.env, capture_output=True)
    refused = subprocess.run(['tmux', 'display-message', '-p', 'unqualified'], env=recorder.env, capture_output=True)
    report = recorder.finish(True)
    assert allowed.returncode == 0 and refused.returncode == 125
    assert report['selectionRefused'] and not report['passed']
    print(json.dumps(True))`)).toBe(true)
  })

  it('binds raw program bytes to the final native capture and its pane generation', () => {
    expect(python(`
data = b'native\\xffline\\n'
entry = dict(socket='/private/socket', pane='%7', statuses=[0] * 5,
             generationBeforeHex=b'123 456 %7\\n'.hex(), generationAfterHex=b'123 456 %7\\n'.hex(),
             beforeHex=data.hex(), afterHex=data.hex(), libraryStdoutHex=data.hex())
print(json.dumps(sandbox.native_capture_witness(data, [entry])))`)).toEqual({
      socket: '/private/socket', pane: '%7', generation: { pid: 123, started: 456 },
      beforeHex: Buffer.from('native\xffline\n', 'latin1').toString('hex'),
      afterHex: Buffer.from('native\xffline\n', 'latin1').toString('hex'),
    })
  })

  it('refuses missing, interrupted, changed, partial and mismatched final evidence', () => {
    expect(python(`
data = b'native\\n'
entry = dict(socket='/private/socket', pane='%7', statuses=[0] * 5,
             generationBeforeHex=b'123 456 %7\\n'.hex(), generationAfterHex=b'123 456 %7\\n'.hex(),
             beforeHex=data.hex(), afterHex=data.hex(), libraryStdoutHex=data.hex())
changes = [dict(statuses=[0, 0, 1, 0, 0]), dict(statuses=[0, 0, None, 0, 0]),
           dict(afterHex=b'changed\\n'.hex()), dict(libraryStdoutHex=b'other\\n'.hex()),
           dict(generationAfterHex=b'124 456 %7\\n'.hex()),
           dict(guardGenerationHex=b'124 456 %7\\n'.hex()),
           dict(guardGenerationHex=b'123 460 %7\\n'.hex()),
           dict(generationAfterHex=b'123 456 %7'.hex()), dict(pane='%8')]
for candidates in [[], *[[entry, dict(entry, **change)] for change in changes]]:
    try:
        sandbox.native_capture_witness(data, candidates)
    except ValueError:
        continue
    raise AssertionError(candidates)
print(json.dumps(len(changes) + 1))`)).toBe(10)
  })

  it('checks the daemon generation of a conditional pane capture', () => {
    expect(python(`
import os, pathlib, subprocess, sys, tempfile
with tempfile.TemporaryDirectory(prefix='guarded-capture-') as temporary:
    root = pathlib.Path(temporary)
    binary = root / 'tmux'
    binary.write_text('#!' + sys.executable + '\\nimport sys\\n'
                      'print("123 456 %7" if "display-message" in sys.argv else "screen")\\n')
    binary.chmod(0o700)
    env = dict(os.environ, LIBTMUX_TEST_TMUX=str(binary))
    matches = '#{&&:#{==:#{pid},123},#{==:#{start_time},456}}'
    read = 'if-shell -F -t %7 "#{pane_id}" "" "}" ; capture-pane -p -t %7'
    direct = ['capture-pane', '-p', '-t', '%7']
    earlier = ['if-shell', '-F', '-t', '%7', '#{pane_id}', '', '}', ';']
    assert sandbox.capture_target([*earlier, *direct]) == ('%7', None)
    assert sandbox.capture_target(['display-message', '-p', *direct]) is None
    condition = ['if-shell', '-F', matches]
    assert sandbox.capture_target([*condition, 'display-message -p screen', read]) is None
    assert sandbox.capture_target([*condition, 'display-message -p "' + read + '"', '']) is None
    wrong = read.replace('capture-pane -p -t %7', 'capture-pane -p -t %8')
    assert sandbox.capture_target([*condition, wrong, '']) is None
    output = root / 'record'
    args = ['-S', str(root / 'unused.sock'), '-N', *condition, read, 'run-shell -C refused']
    result = subprocess.run([sys.executable, sandbox.__file__, '--output-dir', str(output),
                             '--require-capture', '--', 'tmux', *args], env=env, capture_output=True)
    record = json.loads((output / 'result.json').read_bytes())
    assert result.returncode == 0 and record['passed'] and result.stdout == b'screen\\n', record
    trace = json.loads((output / 'tmux-commands.jsonl').read_text())
    assert trace['args'] == args
    capture = json.loads((output / 'native-captures.jsonl').read_text())
    assert bytes.fromhex(capture['guardGenerationHex']) == b'123 456 %7\\n'
    print(json.dumps(True))`)).toBe(true)
  })

  it('records an unmodified command through the standalone stdlib entrypoint', () => {
    expect(python(`
import os, pathlib, subprocess, sys, tempfile
with tempfile.TemporaryDirectory(prefix='capture-recorder-test-') as temporary:
    root = pathlib.Path(temporary)
    binary = root / 'tmux'
    binary.write_text('#!' + sys.executable + '\\nimport sys\\n'
                      'if "display-message" in sys.argv: print("123 456 %7")\\n'
                      'elif "capture-pane" in sys.argv: sys.stdout.buffer.write(bytes.fromhex("6e6174697665ff6c696e650a"))\\n')
    binary.chmod(0o700)
    program = root / 'program.py'
    program.write_text('import subprocess, sys\\n'
                       'sys.stdout.buffer.write(subprocess.check_output(["tmux", "-N", "-S", '
                       + repr(str(root / 'absent.sock')) + ', "capture-pane", "-p", "-t", "%7", "-e"]))\\n')
    output = root / 'record'
    result = subprocess.run([sys.executable, 'scripts/example_tmux_sandbox.py',
                             '--output-dir', str(output), '--require-capture', '--',
                             sys.executable, str(program)],
                            env=dict(os.environ, PATH=str(root) + os.pathsep + os.environ['PATH']),
                            capture_output=True, check=True)
    record = json.loads((output / 'result.json').read_text())
    assert record['passed'] and record['native']['pane'] == '%7'
    assert result.stdout == (output / 'stdout.bin').read_bytes() == bytes.fromhex(record['stdoutHex'])
    trace = json.loads((output / 'tmux-commands.jsonl').read_text().splitlines()[0])
    assert trace['args'][-1] == '-e'
    print(json.dumps(record['stdoutHex']))`)).toBe('6e6174697665ff6c696e650a')
  })

  it('keeps JSON app stdio separate from the optional pane capture record', () => {
    expect(python(`
import os, pathlib, subprocess, sys, tempfile
with tempfile.TemporaryDirectory(prefix='capture-app-test-') as temporary:
    root = pathlib.Path(temporary)
    binary = root / 'tmux'
    binary.write_text('#!' + sys.executable + '\\nimport sys\\n'
                      'if "display-message" in sys.argv: print("123 456 %7")\\n'
                      'elif "capture-pane" in sys.argv: print("native")\\n')
    binary.chmod(0o700)
    program = root / 'program.py'
    program.write_text('import json, subprocess\\n'
                       'data = subprocess.check_output(["tmux", "-S", '
                       + repr(str(root / 'absent.sock')) + ', "capture-pane", "-p", "-t", "%7"])\\n'
                       'print(json.dumps(dict(output=data.decode())))\\n')
    output = root / 'record'
    result = subprocess.run([sys.executable, 'scripts/example_tmux_sandbox.py',
                             '--output-dir', str(output), '--record-captures', '--',
                             sys.executable, str(program)],
                            env=dict(os.environ, PATH=str(root) + os.pathsep + os.environ['PATH']),
                            capture_output=True, check=True)
    record = json.loads((output / 'result.json').read_text())
    assert record['passed'] and record['native'] is None and record['profile'] == 'stdio'
    captures = [json.loads(line) for line in (output / 'native-captures.jsonl').read_text().splitlines()]
    screen = json.loads(result.stdout)['output'].encode()
    witness = sandbox.native_capture_witness(screen, captures)
    print(json.dumps(witness['beforeHex']))`)).toBe(Buffer.from('native\n').toString('hex'))
  })
})
