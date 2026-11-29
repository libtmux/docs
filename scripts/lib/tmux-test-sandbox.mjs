import { execFileSync } from 'node:child_process'
import { chmodSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const recorder = fileURLToPath(new URL('../example_tmux_sandbox.py', import.meta.url))
const load = 'import os, runpy, sys; namespace = runpy.run_path(sys.argv[1]); '
const create = `${load}
import json
from pathlib import Path
sandbox = namespace['ExampleTmuxSandbox'](Path(sys.argv[2]), dict(os.environ), directory_prefix=sys.argv[3])
keys = ['PATH', 'TMUX_TMPDIR', 'LIBTMUX_TEST_SANDBOX', 'TMUX_BIN', 'LIBTMUX_TMUX', 'LIBTMUX_NATIVE_TMUX', 'LIBTMUX_TEST_TMUX']
print(json.dumps(dict(directory=str(sandbox.directory), python=sys.executable,
    environment={key: sandbox.env[key] for key in keys}, selectors=namespace['SOCKET_SELECTORS'])))
`

/** Reuse the native example recorder's executable, quarantine and directory guard. */
export function createTmuxTestSandbox(prefix) {
  const output = mkdtempSync(join(tmpdir(), `${prefix}recorder-`))
  chmodSync(output, 0o700)
  let info
  try {
    info = JSON.parse(execFileSync('python3', ['-c', create, recorder, output, prefix], { encoding: 'utf8' }))
  } catch (error) {
    rmSync(output, { recursive: true, force: true })
    throw error
  }
  const env = { ...Object.fromEntries(info.selectors.map((key) => [key, undefined])), ...info.environment }
  const validate = (environment = env) => execFileSync(info.python,
    ['-c', `${load}namespace['require_sandbox_directory'](os.environ)`, recorder],
    { env: { ...process.env, ...environment }, stdio: ['ignore', 'pipe', 'pipe'] })
  return {
    directory: info.directory,
    env,
    validate,
    run(args, environment = env) {
      validate(environment)
      return execFileSync(info.environment.TMUX_BIN, args,
        { env: { ...process.env, ...environment }, stdio: 'inherit' })
    },
    remove() {
      rmSync(info.directory, { recursive: true, force: true })
      rmSync(output, { recursive: true, force: true })
    },
  }
}
