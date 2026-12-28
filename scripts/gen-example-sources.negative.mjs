#!/usr/bin/env node
/** Exercise revision binding and deliberately damaged example caches. */
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, renameSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import * as generator from './gen-example-sources.mjs'
import { capabilityFiles } from '../site/src/lib/core-capabilities.ts'

const { cachedExample } = generator

const scratch = mkdtempSync(join(tmpdir(), 'libtmux-example-cache-'))
const git = (...args) => execFileSync('git', ['-C', scratch, ...args], { encoding: 'utf8', stdio: 'pipe' }).trim()
try {
  git('init', '--quiet')
  writeFileSync(join(scratch, 'example.go'), '// committed example\n')
  git('add', 'example.go')
  git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '--quiet', '-m', 'Example')
  const revision = git('rev-parse', 'HEAD')
  const request = { repository: 'fixture/example', revision, file: 'example.go', checkout: scratch }
  const initial = cachedExample(request)
  assert.equal(initial.content, '// committed example\n')
  writeFileSync(join(scratch, 'example.go'), '// uncommitted replacement\n')
  assert.deepEqual(cachedExample(request), initial)
  git('add', 'example.go')
  git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '--quiet', '-m', 'Later revision')
  assert.deepEqual(cachedExample(request), initial)
  console.log('ok   examples ignore a dirty working tree and a later HEAD')

  const offline = { ...request, checkout: join(scratch, 'absent'), current: initial }
  assert.deepEqual(cachedExample(offline), initial)
  assert.throws(() => cachedExample({ ...offline, current: { ...initial, content: 'damaged' } }), /no verified cache/)
  assert.throws(() => cachedExample({ ...offline, revision: git('rev-parse', 'HEAD') }), /no verified cache/)
  assert.throws(() => cachedExample({ ...offline, repository: 'another/repo' }), /no verified cache/)
  assert.throws(() => cachedExample({ ...offline, current: undefined }), /no verified cache/)
  assert.throws(() => cachedExample({ ...request, file: 'missing.go' }))
  console.log('ok   missing files, wrong revisions, wrong repositories and damaged bytes fail')

  const [older, newer] = ['a'.repeat(40), 'b'.repeat(40)]
  const cachedAt = (revision) => ({ revision })
  assert.equal(generator.publishedRevision(['run.py', 'run.sh'], newer, { 'run.py': cachedAt(older), 'run.sh': cachedAt(newer) }), newer)
  assert.equal(generator.publishedRevision(['run.py', 'run.sh'], newer, { 'run.sh': cachedAt(older) }), older)
  assert.equal(generator.publishedRevision(['run.py'], newer, {}), newer)
  console.log('ok   an example a published port lacks keeps the revision it was read at')

  // Published data can come from a commit that a contributor's checkout has not fetched.
  const unfetched = '1'.repeat(40)
  const published = { ...initial, revision: unfetched }
  assert.deepEqual(cachedExample({ ...request, revision: unfetched, current: published }), published)
  assert.throws(() => cachedExample({ ...request, revision: unfetched, current: initial }), /no verified cache/)
  assert.deepEqual(generator.cachedAlternative({ ...request, files: ['absent.go', 'example.go'], revision: unfetched, current: { 'example.go': published } }),
    { file: 'example.go', cached: published })
  console.log('ok   a checkout without the revision is no checkout, so only a verified cache is used')

  // A port with no configured checkout has an empty path. joined with `.git` it names the
  // current directory's repository, which is another project's and holds neither commit.
  const decoy = join(scratch, 'decoy')
  mkdirSync(decoy)
  execFileSync('git', ['-C', decoy, 'init', '--quiet'])
  writeFileSync(join(decoy, 'other.txt'), 'unrelated\n')
  execFileSync('git', ['-C', decoy, 'add', 'other.txt'])
  execFileSync('git', ['-C', decoy, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '--quiet', '-m', 'Unrelated'])
  const before = process.cwd()
  process.chdir(decoy)
  try {
    assert.deepEqual(cachedExample({ ...offline, checkout: '' }), initial)
    assert.throws(() => cachedExample({ ...offline, checkout: '', current: undefined }), /no verified cache/)
  } finally {
    process.chdir(before)
  }
  console.log('ok   an empty checkout path is absent, whatever repository the current directory holds')

  // A file a port moved: the entry names both paths and the revision holds one.
  const commit = (message) => {
    git('add', '--all')
    git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '--quiet', '-m', message)
    return git('rev-parse', 'HEAD')
  }
  const moved = ['runner/run.py', 'run.sh']
  const choose = (revision, current = {}, checkout = scratch) =>
    generator.cachedAlternative({ repository: 'fixture/example', revision, files: moved, checkout, current })
  const neither = git('rev-parse', 'HEAD')
  writeFileSync(join(scratch, 'run.sh'), '#!/bin/sh\n# old layout\n')
  const oldOnly = commit('Old layout')
  mkdirSync(join(scratch, 'runner'))
  renameSync(join(scratch, 'run.sh'), join(scratch, 'runner/run.py'))
  const newOnly = commit('New layout')
  writeFileSync(join(scratch, 'run.sh'), '#!/bin/sh\n# old layout again\n')
  const both = commit('Both layouts')

  assert.equal(choose(oldOnly).file, 'run.sh')
  assert.equal(choose(oldOnly).cached.content, '#!/bin/sh\n# old layout\n')
  assert.equal(choose(newOnly).file, 'runner/run.py')
  assert.equal(choose(newOnly).cached.content, '#!/bin/sh\n# old layout\n')
  assert.equal(choose(both).file, 'runner/run.py', 'the first alternative the revision holds wins')
  console.log('ok   an alternative the revision holds is read, whichever layout it is')

  assert.throws(() => choose(neither), /fixture\/example: none of runner\/run\.py, run\.sh exists at [a-f0-9]{40}/)
  assert.throws(() => choose('0'.repeat(40)), /0{40}/)
  assert.throws(() => generator.cachedAlternative({ repository: 'fixture/example', revision: neither, files: ['run.sh'], checkout: scratch, current: {} }), /run\.sh/)
  console.log('ok   no alternative at the revision fails, naming each path tried')

  const offlineMoved = (revision, current) => choose(revision, current, join(scratch, 'absent'))
  const cachedOld = choose(oldOnly).cached
  assert.equal(offlineMoved(oldOnly, { 'run.sh': cachedOld }).file, 'run.sh')
  assert.throws(() => offlineMoved(oldOnly, {}), /fixture\/example: none of runner\/run\.py, run\.sh is cached for [a-f0-9]{40}/)
  assert.throws(() => offlineMoved(newOnly, { 'run.sh': cachedOld }), /none of runner\/run\.py, run\.sh is cached/)
  console.log('ok   without a checkout, only an alternative cached for the revision is used')

  // A port's CI writes its matrix with a script, so the proof that a job runs an example is what that script writes.
  const workflow = '.github/workflows/ci.yml'
  const ci = { workflow, job: 'test', command: 'check', matrix: { output: 'cells', cell: { on: 'push' } }, events: ['push'] }
  const env = `        env:\n          EVENT: \${{ github.event_name }}\n          SCOPE: \${{ inputs.scope }}\n`
  const planner = (body, step = env) => {
    writeFileSync(join(scratch, 'plan.sh'), body)
    mkdirSync(join(scratch, '.github/workflows'), { recursive: true })
    writeFileSync(join(scratch, workflow), `on:\n  push:\n  pull_request:\njobs:\n  plan:\n    outputs:\n      cells: \${{ steps.plan.outputs.cells }}\n    steps:\n      - id: plan\n${step}        run: sh plan.sh\n  test:\n    needs: plan\n    strategy:\n      matrix: \${{ fromJSON(needs.plan.outputs.cells) }}\n    steps:\n      - run: check\n`)
    return commit('Plan')
  }
  /** The proofs a build at `revision` ends with when it starts with `held`. */
  const proofs = (revision, { held = {}, claims = [ci], checkout = scratch, owner = 'go' } = {}) =>
    generator.plannedMatrices(claims.map((claim) => ({ owner, ci: claim })), held, () => ({ repository: `libtmux/libtmux-${owner}`, revision, checkout }))
  const proof = (revision, rows) => ({ revision, workflow, inputs: {}, events: { push: rows } })
  const other = { lua: { revision: 'other' } }

  const first = planner(`echo 'cells={"include":[]}' >> "$GITHUB_OUTPUT"
[ "$PWD" = "$GITHUB_WORKSPACE" ] && echo "plan" >> "$GITHUB_STEP_SUMMARY"
names=$(env | cut -d= -f1 | grep -v -x -e PWD -e OLDPWD -e SHLVL -e _ | sort | paste -sd,)
github="$CI $GITHUB_ACTIONS $GITHUB_EVENT_NAME $GITHUB_REPOSITORY $GITHUB_REF $GITHUB_REF_TYPE $GITHUB_REF_NAME $GITHUB_SHA"
echo "cells={\\"include\\":[{\\"on\\":\\"$EVENT\\",\\"scope\\":\\"$SCOPE\\",\\"github\\":\\"$github\\",\\"names\\":\\"$names\\"}]}" >> "$GITHUB_OUTPUT"
echo "log=1" >> "$GITHUB_OUTPUT"
`)
  process.env.GITHUB_TOKEN = process.env.AWS_SECRET_ACCESS_KEY = 'secret'
  const rows = [{
    on: 'push', scope: '', github: `true true push libtmux/libtmux-go refs/heads/master branch master ${first}`,
    names: 'CI,EVENT,GITHUB_ACTIONS,GITHUB_EVENT_NAME,GITHUB_EVENT_PATH,GITHUB_OUTPUT,GITHUB_REF,GITHUB_REF_NAME,GITHUB_REF_TYPE,GITHUB_REPOSITORY,GITHUB_SHA,GITHUB_STEP_SUMMARY,GITHUB_WORKSPACE,HOME,PATH,SCOPE',
  }]
  try {
    assert.deepEqual(proofs(first, { held: other, claims: [ci, { ...ci, command: 'other' }] }), { ...other, go: proof(first, rows) })
  } finally {
    delete process.env.GITHUB_TOKEN
    delete process.env.AWS_SECRET_ACCESS_KEY
  }
  const elixir = proofs(first, { owner: 'elixir' }).elixir.events.push[0].github
  assert.equal(elixir, `true true push libtmux/libtmux-elixir refs/heads/main branch main ${first}`, 'a port names its own default branch')
  assert.throws(() => proofs(planner('cat "$GITHUB_EVENT_PATH"\n')), /ci\.yml at [0-9a-f]{40}/, 'what was pushed is not known here')
  assert.deepEqual(proofs(planner(`echo 'cells=[{"name":"all"}]' >> "$GITHUB_OUTPUT"\n`)).go.events.push, [{ name: 'all' }], 'an axis is a plain list')
  console.log('ok   the planning step runs as on a push, and none of the build\'s own variables reach it')

  writeFileSync(join(scratch, 'plan.sh'), 'exit 0\n')
  const held = { go: proof(first, rows) }
  assert.deepEqual(proofs(first), {}, 'an edited checkout plans something else')
  const silent = commit('A plan that writes nothing')
  assert.deepEqual(proofs(first, { held: { go: proof(silent, rows) } }), { go: proof(silent, rows) }, 'a later commit plans something else')
  assert.deepEqual(proofs(first, { checkout: join(scratch, 'absent') }), {})
  assert.deepEqual(proofs(silent, { held: { go: proof(silent, rows) } }), { go: proof(silent, rows) }, 'a plan held for the revision is not made again')
  for (const stale of [held, { go: { ...proof(silent, rows), workflow: 'other.yml' } }, { go: { ...proof(silent, rows), events: { pull_request: rows } } }]) {
    assert.throws(() => proofs(silent, { held: stale }), /ci\.yml at [0-9a-f]{40}: .*wrote no cells/)
  }
  assert.throws(() => proofs(planner('exit 3\n')), /ci\.yml at [0-9a-f]{40}: .*sh plan\.sh/)
  assert.throws(() => proofs(planner('echo \'cells={"include":[],"exclude":[]}\' >> "$GITHUB_OUTPUT"\n')), /ci\.yml at [0-9a-f]{40}: .*cells in a form/)
  assert.throws(() => proofs(planner('exit 0\n', '        env:\n          SCOPE: ${{ vars.SCOPE }}\n')), /ci\.yml at [0-9a-f]{40}: .*reads \$\{\{ vars\.SCOPE \}\}/)
  assert.throws(() => proofs(silent, { claims: [ci, { ...ci, matrix: { ...ci.matrix, output: 'more' } }] }), /go: its examples run in the matrices of two plans/)
  console.log('ok   a plan comes only from an unedited checkout of the revision, and one that fails or cannot be read stops the build')

  const rust = JSON.parse(readFileSync(new URL('../site/src/data/core-capabilities.json', import.meta.url), 'utf8')).rs
  const oldRust = 'crates/libtmux/examples'
  const nativeRust = 'crates/libtmux-tokio/examples'
  mkdirSync(join(scratch, oldRust), { recursive: true })
  for (const file of ['api_creation.rs', 'api_input.rs']) writeFileSync(join(scratch, oldRust, file), `// ${file}\n`)
  const released = commit('Released Rust examples')
  mkdirSync(join(scratch, 'crates/libtmux-tokio'), { recursive: true })
  renameSync(join(scratch, oldRust), join(scratch, nativeRust))
  const native = commit('Native Rust drivers')
  for (const [revision, directory] of [[released, oldRust], [native, nativeRust]]) {
    for (const entry of Object.values(rust)) {
      for (const files of capabilityFiles(entry).slice(0, 2)) {
        const resolved = generator.cachedAlternative({ repository: 'fixture/example', revision, files, checkout: scratch, current: {} })
        assert.equal(resolved.file, `${directory}/${resolved.file.split('/').at(-1)}`)
        assert.equal(resolved.cached.content, `// ${resolved.file.split('/').at(-1)}\n`)
      }
    }
  }
  console.log('ok   Rust showcase programs and their checks resolve at released and native revisions')
} finally {
  rmSync(scratch, { recursive: true, force: true })
}
