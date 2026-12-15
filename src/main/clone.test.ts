import { describe, expect, it } from 'vitest'
import { execFileSync } from 'child_process'
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { copyDirFor, fetchCommit, fileAt, latestCommit, listFiles } from './repos'

const git = (cwd: string, ...a: string[]): string => execFileSync('git', a, { cwd, encoding: 'utf8' }).trim()
const commit = (dir: string, file: string, text: string): string => {
  writeFileSync(join(dir, file), text)
  git(dir, 'add', '.')
  git(dir, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', file)
  return git(dir, 'rev-parse', 'HEAD')
}

describe('a repo mapped from its URL alone', () => {
  it('keeps one copy per repo URL', () => {
    expect(copyDirFor('https://github.com/acme/shop.git', '/c')).toBe(copyDirFor('https://github.com/acme/shop', '/c'))
    expect(copyDirFor('https://github.com/acme/shop', '/c')).not.toBe(copyDirFor('https://github.com/acme/billing', '/c'))
  })
  it("finds the default branch's latest commit, fetches only that commit, and reads files at it", async () => {
    const root = mkdtempSync(join(tmpdir(), 'fl-pin-'))
    const src = join(root, 'src')
    mkdirSync(src)
    git(src, 'init', '-q', '-b', 'trunk')
    commit(src, 'a.ts', 'export const a = 1')
    mkdirSync(join(src, 'web'))
    const tip = commit(join(src), 'web/page.tsx', 'export default 1')
    const url = `file://${src.replace(/\\/g, '/')}`
    expect(await latestCommit(url)).toEqual({ branch: 'trunk', sha: tip })
    const dir = copyDirFor(url, join(root, 'copies'))
    await fetchCommit(url, tip, 'trunk', dir)
    expect(git(dir, 'rev-parse', 'HEAD')).toBe(tip)
    expect(git(dir, 'rev-list', '--count', 'HEAD')).toBe('1') // that commit only
    expect(existsSync(join(dir, 'web', 'page.tsx'))).toBe(true)
    expect((await listFiles(dir, tip)).map((f) => f.path)).toEqual(['a.ts', 'web/page.tsx'])
    expect(await fileAt(dir, tip, 'a.ts')).toBe('export const a = 1')
    expect(await fileAt(dir, tip, 'nope.ts')).toBeNull()
    await fetchCommit(url, tip, 'trunk', dir) // already there: nothing to do
  })
  it("still connects when a file can't be written to this disk, and reads it from git", async () => {
    const root = mkdtempSync(join(tmpdir(), 'fl-pin-'))
    const src = join(root, 'src')
    mkdirSync(src)
    git(src, 'init', '-q', '-b', 'main')
    commit(src, 'a.ts', 'export const a = 1')
    // A name Windows refuses (':'), put into a commit straight from git's objects.
    const blob = execFileSync('git', ['hash-object', '-w', '--stdin'], { cwd: src, input: 'odd', encoding: 'utf8' }).trim()
    const base = git(src, 'ls-tree', 'HEAD')
    const tree = execFileSync('git', ['mktree'], { cwd: src, input: `${base}\n100644 blob ${blob}\tx:y.ts\n`, encoding: 'utf8' }).trim()
    const tip = git(src, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit-tree', tree, '-p', 'HEAD', '-m', 'odd')
    git(src, 'update-ref', 'refs/heads/main', tip)
    const url = `file://${src.replace(/\\/g, '/')}`
    const dir = copyDirFor(url, join(root, 'copies'))
    await fetchCommit(url, tip, 'main', dir)
    expect(git(dir, 'rev-parse', 'HEAD')).toBe(tip)
    expect((await listFiles(dir, tip)).map((f) => f.path)).toEqual(['a.ts', 'x:y.ts'])
    expect(await fileAt(dir, tip, 'x:y.ts')).toBe('odd')
    await fetchCommit(url, tip, 'main', dir)
  })
  it("says so in plain words when git can't reach it", async () => {
    await expect(latestCommit('file:///C:/nowhere/at/all')).rejects.toThrow(/Git on this machine can't reach .* never asks for one/)
  })
})

describe('a fetch git cannot make', () => {
  it('says so plainly and leaves no copy folder behind', async () => {
    const { fetchCommit } = await import('./repos')
    const { mkdtempSync, existsSync } = await import('fs')
    const { tmpdir } = await import('os')
    const { join } = await import('path')
    const dir = join(mkdtempSync(join(tmpdir(), 'fl-')), 'copy')
    await expect(fetchCommit('file:///nowhere/at/all', 'a'.repeat(40), undefined, dir)).rejects.toThrow(/can't reach/)
    expect(existsSync(dir)).toBe(false)
  })
})
