#!/usr/bin/env node
// Mark every file the bucket already holds byte for byte, so the `aws s3 sync`
// calls in publish-root.sh skip it.
//
// Sync uploads a file when its size differs or its mtime is newer than the
// object's. Every build writes every file afresh, so without this each deploy
// re-uploaded the whole site: over 43,000 objects and fifteen minutes, nearly
// all of them unchanged. Here a file whose MD5 and size match the
// object's ETag and size gets an mtime of the epoch, which sync reads as older
// and skips; anything else is dated now and uploaded. Its build time would not
// do: another build may have published since.
// Deletion is untouched: `--delete` still removes what the build dropped.
//
// An ETag is the content MD5 only for a single-part upload without SSE-KMS.
// Any other ETag matches no MD5, so that object is re-uploaded, never skipped.
//
// An asset under `_astro/` is always sent: its date tells expire-assets.sh when
// a build last had it.
//
// The one thing sync would then miss is a header change on unchanged content.
// An object written before --policy-since is always re-uploaded, so a change
// to the headers publish-root.sh sets moves that date with it
// (deploy-workflow.test.ts fails until it does).

import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync, readdirSync, statSync, utimesSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)

function fail(message) {
  throw new Error(`skip-unchanged: ${message}`)
}

function parseArgs(argv) {
  const options = { dir: undefined, bucket: undefined, prefix: '', policySince: undefined }
  for (let i = 0; i < argv.length; i += 1) {
    const argument = argv[i]
    if (argument === '--dir') options.dir = argv[++i]
    else if (argument === '--bucket') options.bucket = argv[++i]
    else if (argument === '--prefix') options.prefix = argv[++i]
    else if (argument === '--policy-since') options.policySince = argv[++i]
    else fail(`unrecognised argument ${argument}`)
  }
  if (!options.dir || !options.bucket || !options.policySince) {
    fail('usage: --dir DIRECTORY --bucket BUCKET [--prefix PREFIX/] --policy-since DATE')
  }
  if (options.prefix && !options.prefix.endsWith('/')) fail(`prefix ${options.prefix} must end in /`)
  if (Number.isNaN(Date.parse(options.policySince))) fail(`policy-since ${options.policySince} is not a date`)
  return options
}

/**
 * The local paths, relative to the published directory, that the bucket
 * already holds unchanged and under the current header policy.
 *
 * @param {{ path: string, size: number, md5: string }[]} files
 * @param {{ Key: string, ETag: string, Size: number, LastModified: string }[]} objects
 * @param {string} prefix
 * @param {string} policySince
 */
export function unchanged(files, objects, prefix, policySince) {
  const since = Date.parse(policySince)
  const remote = new Map()
  for (const object of objects) remote.set(object.Key, object)
  return files.filter(({ path, size, md5 }) => {
    const object = remote.get(`${prefix}${path}`)
    return object !== undefined
      && !/(?:^|\/)_astro\//.test(path)
      && object.Size === size
      && object.ETag.replaceAll('"', '') === md5
      && Date.parse(object.LastModified) >= since
  }).map(({ path }) => path)
}

function localFiles(directory) {
  return readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => {
      const absolute = join(entry.parentPath, entry.name)
      const bytes = readFileSync(absolute)
      return {
        path: absolute.slice(directory.length + 1),
        size: bytes.length,
        md5: createHash('md5').update(bytes).digest('hex'),
      }
    })
}

/**
 * The listings that cover `directory` in the bucket: its own files, then each
 * top folder whole. A folder the build does not hold belongs to someone else.
 * One port's tree is listed at once: that is quicker than starting a process
 * for each of its folders.
 *
 * @param {string} directory
 * @param {string} prefix
 * @param {number} [count] how many files the directory holds
 * @returns {{ prefix: string, delimiter: '/' | null }[]}
 */
export function collectPrefixQueries(directory, prefix, count = Infinity) {
  if (prefix && count <= 20_000) return [{ prefix, delimiter: null }]
  const entries = readdirSync(directory, { withFileTypes: true })
  const folders = entries.filter((entry) => entry.isDirectory()).map(({ name }) => name).sort()
  return [
    ...(entries.some((entry) => entry.isFile()) ? [{ prefix, delimiter: /** @type {const} */ ('/') }] : []),
    ...folders.map((name) => ({ prefix: `${prefix}${name}/`, delimiter: null })),
  ]
}

async function listPrefix(bucket, { prefix, delimiter }) {
  const args = [
    's3api', 'list-objects-v2', '--bucket', bucket, '--prefix', prefix,
    ...(delimiter ? ['--delimiter', delimiter] : []),
    '--query', 'Contents[].{Key: Key, ETag: ETag, Size: Size, LastModified: LastModified}',
    '--output', 'json',
  ]
  const { stdout } = await execFileAsync('aws', args, { encoding: 'utf8', maxBuffer: 1 << 30 })
  // An empty prefix lists as `null`, not `[]`.
  return JSON.parse(stdout || 'null') ?? []
}

/**
 * Fetch remote object metadata across prefix queries without overflowing call stacks on large buckets.
 *
 * @param {string} bucket
 * @param {string} prefix
 * @param {string} directory
 * @param {number} [count]
 * @param {(bucket: string, query: { prefix: string, delimiter: '/' | null }) => Promise<unknown[]>} [list]
 */
export async function remoteObjects(bucket, prefix, directory, count, list = listPrefix) {
  const queries = collectPrefixQueries(directory, prefix, count)
  const objects = []
  const concurrency = 8
  for (let index = 0; index < queries.length; index += concurrency) {
    const batch = queries.slice(index, index + concurrency)
    const results = await Promise.all(batch.map((query) => list(bucket, query)))
    for (const chunk of results) {
      for (const item of chunk) objects.push(item)
    }
  }
  return objects
}

/** Date the unchanged files so that sync skips them, and the others so that it sends them. */
export function mark(directory, files, skipped) {
  const skip = new Set(skipped), now = new Date()
  for (const { path } of files) {
    const time = skip.has(path) ? 0 : now
    utimesSync(join(directory, path), time, time)
  }
}

async function main() {
  const options = parseArgs(process.argv.slice(2))
  const directory = resolve(options.dir)
  if (!statSync(directory).isDirectory()) fail(`${options.dir} is not a directory`)
  const files = localFiles(directory)
  const remote = await remoteObjects(options.bucket, options.prefix, directory, files.length)
  const skipped = unchanged(files, remote, options.prefix, options.policySince)
  mark(directory, files, skipped)
  process.stderr.write(`skip-unchanged: ${skipped.length} of ${files.length} file(s) unchanged, ${files.length - skipped.length} to upload\n`)
}

if (import.meta.url === `file://${process.argv[1]}`) main()
