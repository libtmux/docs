#!/usr/bin/env node
/**
 * Warn when a port's recorded MCP session no longer holds against the snapshot its own docs build regenerated
 * (record 0092).
 *
 * `build-site.sh` runs this after `gen-mcp-protocol.mjs --source-bound` has described the server at the port's head.
 * The page plays the recording only while `recordingHolds` passes against that snapshot; otherwise it falls back to
 * "Requests only", and nothing else says so. This prints a GitHub Actions `::warning` that names the port and the
 * failing condition, and always exits 0: the publish goes ahead.
 *
 * With no port (a shell build leaves `LIBTMUX_DOCS_PORT` empty), no recording or no snapshot, it prints nothing.
 *
 * Usage: node scripts/check-mcp-recording.mjs [--port go] [--snapshot path.json] [--transcript path.json]
 */
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { EXAMPLES } from '../site/src/lib/mcp-examples.ts'
import { recordingProblem } from '../site/src/lib/mcp-recording.ts'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const option = (name) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : undefined)
const port = option('--port') ?? process.env.LIBTMUX_DOCS_PORT
const snapshotPath = option('--snapshot') ?? join(root, 'site/src/data/mcp-protocol', `${port}.json`)
const transcriptPath = option('--transcript') ?? join(root, 'site/src/data/mcp-transcripts', `${port}.json`)

/** A workflow command's message: `%`, carriage returns and newlines would end or corrupt the annotation. */
const escape = (text) => text.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A')

if (port && EXAMPLES[port] && existsSync(snapshotPath) && existsSync(transcriptPath)) try {
  const snapshot = JSON.parse(readFileSync(snapshotPath, 'utf8'))
  const transcript = JSON.parse(readFileSync(transcriptPath, 'utf8'))
  const advertised = new Map(snapshot.protocol.tools.map((tool) => [tool.name, tool]))
  const problem = recordingProblem(transcript, EXAMPLES[port].steps, advertised)
  if (problem) {
    console.log(`::warning title=${escape(`${port} MCP recording is stale`)}::${escape(
      `${port}: the recorded MCP session no longer holds against the server at ${String(snapshot.revision).slice(0, 9)} (${problem.condition}: ${problem.detail}). ` +
      `The page shows requests only until the recording is re-made with \`node scripts/gen-mcp-transcript.mjs --port ${port}\`.`)}`)
  } else {
    console.log(`${port}: the recorded MCP session holds against the regenerated snapshot`)
  }
} catch (error) {
  // The check never stops a publish: a file it cannot read is reported and the build goes on.
  console.log(`::warning title=${escape(`${port} MCP recording was not checked`)}::${escape(String(error instanceof Error ? error.message : error))}`)
}
