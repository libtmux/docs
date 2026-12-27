#!/usr/bin/env node
/**
 * Declare which folders of the site are published by other builds.
 *
 * Writes `shell-paths.json` beside the assembly. `publish-root.sh` refuses to
 * sync any of them, so a port's tree is never touched by this repository.
 *
 * A full assembly renders those trees too, for search and the link check. The
 * artifact drops them here.
 *
 * Inputs resolve against the working directory — the assembly in `_site/`, and
 * the port module — so a test can run it against a fixture.
 */
import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const { PORTS } = await import(pathToFileURL(resolve('site/src/lib/ports.ts')).href)
const tmux = JSON.parse(readFileSync('site/src/data/tmux/versions.json', 'utf8'))
const paths = {
  schema: 1,
  ports: PORTS.map(({ slug }) => slug),
  tmux: ['_astro', 'latest', ...tmux.versions.map(({ version }) => version)],
}
if (process.env.LIBTMUX_DOCS_PART !== 'tmux') {
  for (const path of [...paths.ports, ...paths.tmux.map((name) => `tmux/${name}`)]) rmSync(`_site/${path}`, { recursive: true, force: true })
}
writeFileSync('shell-paths.json', `${JSON.stringify(paths)}\n`)
