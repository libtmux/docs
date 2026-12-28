import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { load, save } from '../../scripts/test-data.mjs'

const page = 'site/src/content/docs/ports/go/index.mdx'
const model = 'site/src/data/api/go.json'
const table = 'site/src/data/core-home.json'

describe('the fixed port documentation that tests read', () => {
  let root: string
  const git = (...args: string[]) => execFileSync('git', ['-C', root, '-c', 'user.name=test', '-c', 'user.email=test@example.org', ...args], { encoding: 'utf8' }).trim()
  const write = (path: string, content: string) => {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), content)
  }
  const read = (path: string) => readFileSync(join(root, path), 'utf8')

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'test-data-'))
    git('init', '--quiet')
    git('config', 'user.name', 'test')
    git('config', 'user.email', 'test@example.org')
    write('.gitignore', 'site/src/content/docs/ports/\nsite/src/data/api/\nsite/src/data/core-home.json\n')
    write('site/src/data/ports.json', '{"go":"libtmux/libtmux-go"}')
    write('scripts/README.md', 'where test-data.json goes')
    git('add', '-A')
    git('commit', '--quiet', '-m', 'renderer')
    write(page, 'saved page')
    write(model, '{"revision":"saved"}')
    write(table, '{"go":"saved"}')
  })
  afterEach(() => rmSync(root, { recursive: true, force: true }))

  it('comes back as it was saved, with nothing left of what a port published since', () => {
    save({ root, message: 'first copy' })
    write(page, 'published page')
    write('site/src/content/docs/ports/go/new.mdx', 'a page added since')
    write(table, '{"go":"published"}')
    rmSync(join(root, model))
    load({ root })
    expect([read(page), read(model), read(table)]).toEqual(['saved page', '{"revision":"saved"}', '{"go":"saved"}'])
    expect(existsSync(join(root, 'site/src/content/docs/ports/go/new.mdx'))).toBe(false)
  })

  it('is saved on a branch of its own, which holds the ports\' files and no others', () => {
    write('site/src/data/notes.txt', 'not a port file')
    const first = save({ root, message: 'first copy' })
    expect(git('ls-tree', '-r', '--name-only', first).split('\n').sort()).toEqual([page, model, table].sort())
    expect(git('rev-list', '--count', first)).toBe('1')
    write(page, 'next page')
    const second = save({ root, message: 'second copy' })
    expect(git('rev-parse', `${second}^`)).toBe(first)
    expect(JSON.parse(read('scripts/test-data.json')).commit).toBe(second)
  })

  it('touches neither the files of this repository nor what is staged', () => {
    write('README.md', 'staged')
    git('add', 'README.md')
    save({ root, message: 'first copy' })
    load({ root })
    expect(git('diff', '--cached', '--name-only')).toBe('README.md')
    expect(read('site/src/data/ports.json')).toBe('{"go":"libtmux/libtmux-go"}')
  })
})
