#!/usr/bin/env node
/**
 * The ports' documentation as this repository's tests know it.
 *
 * A port publishes its documentation when it likes, and tests name commits, members and recordings in it. So the tests
 * read one saved copy: a commit on this repository's `test-data` branch, which test-data.json names.
 *
 *   test-data.mjs                 Put the saved copy where the site reads the ports' documentation.
 *   test-data.mjs save MESSAGE    Save what is there now as the next copy, and name it in test-data.json.
 *
 * To move the tests to what the ports publish today: fetch-published.mjs DIR, port-docs.mjs lay --bundles DIR, save, and
 * push the commit it prints to `test-data`.
 *
 * `newer` in test-data.json lists what the concept map names that the saved copy lacks. The copy keeps C# at 0.1.2,
 * because PowerShell's reference draws its .NET types from the release its module pins. A new copy starts without a list.
 */
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { ROOT, laidFiles } from './port-docs.mjs'

const NAMED = 'scripts/test-data.json'
const REPOSITORY = 'https://github.com/libtmux/docs.git'
const run = (root, args, options = {}) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], ...options }).trim()

const holds = (root, commit) => {
  try { run(root, ['cat-file', '-e', `${commit}^{commit}`]); return true } catch { return false }
}
const named = (root) => {
  try { return JSON.parse(readFileSync(join(root, NAMED), 'utf8')).commit } catch (error) { if (error.code === 'ENOENT') return undefined; throw error }
}
/** Run git with an index of its own, so nothing the user has staged is touched. */
function apart(use) {
  const directory = mkdtempSync(join(tmpdir(), 'libtmux-test-data-'))
  try { return use({ env: { ...process.env, GIT_INDEX_FILE: join(directory, 'index') } }) } finally { rmSync(directory, { recursive: true, force: true }) }
}

/** The commit of the saved copy, fetched when this clone lacks it. */
function copy(root) {
  const commit = named(root)
  if (!commit) throw new Error(`${NAMED} names no commit`)
  if (!holds(root, commit)) run(root, ['fetch', '--quiet', '--no-tags', REPOSITORY, commit])
  return commit
}

export function load({ root = ROOT } = {}) {
  const commit = copy(root)
  for (const path of laidFiles(root)) rmSync(join(root, path))
  apart((own) => { run(root, ['read-tree', commit], own); run(root, ['checkout-index', '--all', '--force'], own) })
  return commit
}

export function save({ root = ROOT, message }) {
  if (!message) throw new Error('say what changed in this copy')
  const parent = named(root) && copy(root)
  const tree = apart((own) => {
    run(root, ['add', '--force', '--pathspec-from-file=-', '--pathspec-file-nul'], { ...own, input: laidFiles(root).join('\0') })
    return run(root, ['write-tree'], own)
  })
  const commit = run(root, ['commit-tree', tree, ...(parent ? ['-p', parent] : []), '-F', '-'], { input: message })
  writeFileSync(join(root, NAMED), `${JSON.stringify({ commit }, null, 2)}\n`)
  return commit
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [command, message] = process.argv.slice(2)
  if (command === 'save') console.log(`git push origin ${save({ message })}:refs/heads/test-data`)
  else if (command) throw new Error('Usage: test-data.mjs [save MESSAGE]')
  else console.log(`the ports' documentation is the copy at ${load()}`)
}
