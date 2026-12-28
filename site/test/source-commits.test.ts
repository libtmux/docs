import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { citeLastChanges, sourceHistory } from '../../scripts/source-commits.mjs'

const root = mkdtempSync(join(tmpdir(), 'libtmux-source-commits-'))
const checkout = join(root, 'checkout')
const git = (...args: string[]) => execFileSync('git', ['-C', checkout, '-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { encoding: 'utf8' }).trim()
const put = (base: string, files: Record<string, string>) => {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(base, path)), { recursive: true })
    writeFileSync(join(base, path), text)
  }
}
const commit = (message: string, files: Record<string, string>) => {
  put(checkout, files)
  git('add', '-A')
  git('commit', '-q', '-m', message)
  return git('rev-parse', 'HEAD')
}
const site = (files: Record<string, string>) => {
  const tree = mkdtempSync(join(root, 'tree-'))
  put(tree, files)
  return { tree, read: (path: string) => readFileSync(join(tree, path), 'utf8') }
}
const blob = (sha: string, path: string) => `https://github.com/o/r/blob/${sha}/${path}`

let first: string, second: string, merge: string, head: string

beforeAll(() => {
  mkdirSync(checkout)
  git('init', '-q', '-b', 'main')
  first = commit('first', { 'src/a.go': 'a\n', 'src/b.go': 'b\n', 'docs/été.md': 'x\n' })
  second = commit('second', { 'src/a.go': 'a2\n' })
  git('checkout', '-q', '-b', 'topic', first)
  commit('on a branch', { 'src/b.go': 'b2\n' })
  git('checkout', '-q', 'main')
  git('merge', '-q', '--no-ff', '-m', 'merge', 'topic')
  merge = git('rev-parse', 'HEAD')
  head = commit('workflow only', { '.github/workflows/docs.yml': 'on: push\n' })
})
afterAll(() => rmSync(root, { recursive: true, force: true }))

describe('source commits', () => {
  it('names the last commit on the branch that changed a file or folder', () => {
    const history = sourceHistory(checkout)
    expect(history.head).toBe(head)
    expect(history.changed(head, 'src/a.go')).toBe(second)
    // The branch's own line reaches b's change at the merge; both of the merge's parents lack one of the two files.
    expect(history.changed(head, 'src/b.go')).toBe(merge)
    expect(history.changed(head, 'src')).toBe(merge)
    expect(history.changed(second, 'src/b.go')).toBe(first)
    expect(history.changed(head, 'src/gone.go')).toBeUndefined()
    expect(history.changed('f'.repeat(40), 'src/a.go')).toBeUndefined()
    for (const path of ['src/a.go', 'src/b.go']) {
      expect(git('rev-parse', `${history.changed(head, path)}:${path}`)).toBe(git('rev-parse', `${head}:${path}`))
    }
  })

  it('moves every citation of a file to that commit', () => {
    const { tree, read } = site({
      'page.html': `<a href="${blob(head, 'src/a.go')}#L3-L9">a</a> <a href="https://github.com/o/r/raw/${head}/src/b.go">raw</a>`
        + `<p data-x="{&quot;path&quot;:&quot;src/a.go&quot;,&quot;ref&quot;:&quot;${head}&quot;}">`,
      'page.md': `[a](${blob(head, 'src/a.go')}), [é](${blob(head, 'docs/%C3%A9t%C3%A9.md')}) and ${blob(head, 'src/b.go')}.\n`,
      'tool.json': JSON.stringify({ source: { repo: 'o/r', revision: head, extractedRevision: head, file: 'src/a.go' } }, null, 2),
      'targets.json': `[{"source":{"repo":"o/r","path":"src/a.go","ref":"${head}"}},{"source":{"repo":"o/r","path":"src/b.go","ref":"${head}"}}]`,
    })
    citeLastChanges(tree, checkout)
    expect(read('page.html')).toBe(`<a href="${blob(second, 'src/a.go')}#L3-L9">a</a> <a href="https://github.com/o/r/raw/${merge}/src/b.go">raw</a>`
      + `<p data-x="{&quot;path&quot;:&quot;src/a.go&quot;,&quot;ref&quot;:&quot;${second}&quot;}">`)
    expect(read('page.md')).toBe(`[a](${blob(second, 'src/a.go')}), [é](${blob(first, 'docs/%C3%A9t%C3%A9.md')}) and ${blob(merge, 'src/b.go')}.\n`)
    expect(JSON.parse(read('tool.json')).source).toEqual({ repo: 'o/r', revision: second, extractedRevision: second, file: 'src/a.go' })
    expect(JSON.parse(read('targets.json')).map((entry: { source: { ref: string } }) => entry.source.ref)).toEqual([second, merge])
  })

  it('names the newest cited change where no file is named', () => {
    const { tree, read } = site({
      'reference/index.html': `<code>o/r@${head.slice(0, 12)}</code> <a href="https://github.com/o/r/tree/${head}">tree</a>`,
      'reference/sources/src/a.go/index.html': `<code>o/r@${head.slice(0, 12)}</code> <a href="${blob(head, 'src/a.go')}">`,
      'reference/sources/src/a.go.md': `\`o/r@${head.slice(0, 12)}\`\n`,
      'docs.json': JSON.stringify({ revision: head }),
      'b.md': blob(head, 'src/b.go'),
    })
    citeLastChanges(tree, checkout)
    expect(read('reference/index.html')).toBe(`<code>o/r@${merge.slice(0, 12)}</code> <a href="https://github.com/o/r/tree/${merge}">tree</a>`)
    expect(read('reference/sources/src/a.go/index.html')).toBe(`<code>o/r@${second.slice(0, 12)}</code> <a href="${blob(second, 'src/a.go')}">`)
    expect(read('reference/sources/src/a.go.md')).toBe(`\`o/r@${second.slice(0, 12)}\`\n`)
    expect(JSON.parse(read('docs.json'))).toEqual({ revision: merge })
  })

  it('installs the port with every change to it, cited or not', () => {
    const history = sourceHistory(checkout)
    expect([head, merge, second].map(history.port)).toEqual([merge, merge, second])
    // The page cites a, which last changed before b did. An install command must bring both.
    const { tree, read } = site({ 'install.md': `rev = "${head}"\n`, 'a.md': blob(head, 'src/a.go') })
    citeLastChanges(tree, checkout)
    expect(read('install.md')).toBe(`rev = "${merge}"\n`)
    expect(read('a.md')).toBe(blob(second, 'src/a.go'))
  })

  it('builds the same tree after a commit that changes nothing it cites', () => {
    const page = (sha: string) => ({ 'a.html': `<a href="${blob(sha, 'src/a.go')}"> o/r@${sha.slice(0, 12)}` })
    const [before, after] = [site(page(merge)), site(page(head))]
    citeLastChanges(after.tree, checkout)
    git('checkout', '-q', '--detach', merge)
    try { citeLastChanges(before.tree, checkout) } finally { git('checkout', '-q', 'main') }
    expect(after.read('a.html')).toBe(before.read('a.html'))
  })

  it('leaves other commits and other bytes alone', () => {
    const other = 'e'.repeat(40)
    const text = `${blob(other, 'src/a.go')} sha256:${head}${'0'.repeat(24)} o/r@${first.slice(0, 12)} \u00e9\r\n`
    const { tree, read } = site({ 'a.html': text, 'a.png': `${blob(head, 'src/a.go')}` })
    citeLastChanges(tree, checkout)
    expect(read('a.html')).toBe(text)
    expect(read('a.png')).toBe(blob(head, 'src/a.go'))
  })

  it('keeps the commit when the checkout has no history to ask', () => {
    const shallow = join(root, 'shallow')
    execFileSync('git', ['clone', '-q', '--depth', '1', `file://${checkout}`, shallow])
    const { tree, read } = site({ 'a.html': `${blob(head, 'src/a.go')} o/r@${head.slice(0, 12)}` })
    citeLastChanges(tree, shallow)
    expect(read('a.html')).toBe(`${blob(head, 'src/a.go')} o/r@${head.slice(0, 12)}`)
  })

  it('runs on the finished pages, before the search bundle and the record of their digests', () => {
    const build = readFileSync(new URL('../../scripts/build-site.sh', import.meta.url), 'utf8')
    const last = build.slice(build.lastIndexOf('\nif [ -f "$scratch/build-inputs.json" ]; then'))
    const order = ['source-commits.mjs"', 'port-docs.mjs" pack', 'search-bundle.mjs"', 'publication-provenance.mjs" record'].map((part) => last.indexOf(part))
    expect(order[0]).toBeGreaterThan(-1)
    expect(order).toEqual([...order].sort((a, b) => a - b))
  })
})
