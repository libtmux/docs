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
    source = 'import json, os\\nprint(json.dumps({key: os.environ[key] for key in ' + repr(selectors) + ' if key in os.environ}))\\n'
    command = shlex.quote(sys.executable) + ' main.py'
    revision = 'a' * 40
    example = dict(port='py', page='ports/py/reference/server', symbol='server.Server',
                   sourceRevision=revision, files=[dict(name='main.py', block=0,
                   sha256=hashlib.sha256(source.encode()).hexdigest())],
                   consoleBlocks=[1], shellRecipe=[command], expectedOutputs=[['{}']])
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
           dict(generationAfterHex=b'123 456 %7'.hex()), dict(pane='%8')]
for candidates in [[], *[[entry, dict(entry, **change)] for change in changes]]:
    try:
        sandbox.native_capture_witness(data, candidates)
    except ValueError:
        continue
    raise AssertionError(candidates)
print(json.dumps(len(changes) + 1))`)).toBe(8)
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
