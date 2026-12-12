import { execFileSync } from 'child_process'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { dirname, join } from 'path'
import { describe, expect, it } from 'vitest'
import type { ProjectConfig } from '../shared/types'
import { commitSource, scanProject } from './scan'
import { ensureCommit, findTarget } from './watch'

const git = (cwd: string, ...args: string[]): string =>
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8' }).trim()

function write(repo: string, files: Record<string, string>): void {
  for (const [p, body] of Object.entries(files)) {
    mkdirSync(dirname(join(repo, p)), { recursive: true })
    writeFileSync(join(repo, p), body)
  }
}

function repoWith(files: Record<string, string>): string {
  const repo = mkdtempSync(join(tmpdir(), 'fl-git-'))
  git(repo, 'init', '-q', '-b', 'main')
  write(repo, files)
  git(repo, 'add', '-A')
  git(repo, 'commit', '-q', '-m', 'one')
  return repo
}

const project = (path: string, remote?: string, branch = 'main'): ProjectConfig => ({
  version: 2,
  id: 'p-test',
  name: 'Test',
  repos: [{ id: 'main', name: 'test', path, git: { remote, branch } }],
  sections: [{ id: 'web', name: 'Web', layer: 'public', enabled: true, source: 'user', paths: ['apps/web'] }],
  kindRules: [],
  edges: [],
  createdAt: 0
})

describe('reading a branch', () => {
  it('reads the commit, not the working copy', async () => {
    const repo = repoWith({ 'apps/web/a.test.ts': "it('a', () => {})\nit('b', () => {})" })
    const sha = git(repo, 'rev-parse', 'HEAD')
    // Uncommitted: an edit and a new file. Neither should count.
    write(repo, { 'apps/web/a.test.ts': "it('a', () => {})", 'apps/web/b.test.ts': "it('c', () => {})" })
    const snap = scanProject(project(repo), await commitSource(repo, sha, 'main', 'local'))
    expect(snap.surfaces.find((s) => s.id === 'web')!.ext?.testing?.counts).toEqual({ unit: 2 })
    expect(snap).toMatchObject({ sha, commit: sha.slice(0, 7), branch: 'main', via: 'local' })
  })

  it('finds a new commit on the remote and fetches it without touching the checkout', async () => {
    const origin = repoWith({ 'apps/web/a.test.ts': "it('a', () => {})" })
    const local = mkdtempSync(join(tmpdir(), 'fl-clone-'))
    git(local, 'clone', '-q', origin, '.')
    const before = git(local, 'rev-parse', 'HEAD')

    // Someone pushes to main.
    write(origin, { 'apps/web/b.test.ts': "it('b', () => {})\nit('c', () => {})" })
    git(origin, 'add', '-A')
    git(origin, 'commit', '-q', '-m', 'two')
    const pushed = git(origin, 'rev-parse', 'HEAD')

    const p = project(local, origin)
    const target = await findTarget(p)
    expect(target).toEqual({ sha: pushed, branch: 'main', via: 'remote' })
    await ensureCommit(p, target)
    const snap = scanProject(p, await commitSource(local, target.sha, target.branch, target.via))
    expect(snap.surfaces.find((s) => s.id === 'web')!.ext?.testing?.counts).toEqual({ unit: 3 })

    // The clone's branch, its remote-tracking ref and its files are as they were.
    expect(git(local, 'rev-parse', 'HEAD')).toBe(before)
    expect(git(local, 'rev-parse', 'origin/main')).toBe(before)
    expect(git(local, 'status', '--porcelain')).toBe('')
    expect(() => readFileSync(join(local, 'apps/web/b.test.ts'))).toThrow()
  })

  it('follows the local branch when the remote cannot be reached', async () => {
    const repo = repoWith({ 'apps/web/a.test.ts': "it('a', () => {})" })
    const target = await findTarget(project(repo, join(tmpdir(), 'no-such-remote-' + Date.now())))
    expect(target.via).toBe('local')
    expect(target.sha).toBe(git(repo, 'rev-parse', 'HEAD'))
    expect(target.note).toMatch(/couldn't reach the remote/)
  })

  it('says so when the branch exists nowhere', async () => {
    const repo = repoWith({ 'apps/web/a.test.ts': "it('a', () => {})" })
    await expect(findTarget(project(repo, undefined, 'nope'))).rejects.toThrow(/no local nope branch/)
  })
})

describe('the local file cache', () => {
  it('reads only changed files from git on the next commit, with the same result as a fresh read', async () => {
    const repo = repoWith({ 'apps/web/a.test.ts': "it('a', () => {})", 'apps/web/a.ts': 'export const a = 1', 'apps/web/b.ts': 'export const b = 1' })
    const cache = new Map<string, string>()
    const first = await commitSource(repo, git(repo, 'rev-parse', 'HEAD'), 'main', 'local', cache)
    expect(first.added).toBe(3)

    write(repo, { 'apps/web/b.test.ts': "import { b } from './b'\nit('b', () => {})\nit('c', () => {})" })
    git(repo, 'add', '-A')
    git(repo, 'commit', '-q', '-m', 'two')
    const sha = git(repo, 'rev-parse', 'HEAD')
    const cached = await commitSource(repo, sha, 'main', 'local', cache)
    expect(cached.added).toBe(1) // only the new test file
    const fresh = await commitSource(repo, sha, 'main', 'local')
    const strip = (s: ReturnType<typeof scanProject>) => ({ ...s, takenAt: 0 })
    expect(strip(scanProject(project(repo), cached))).toEqual(strip(scanProject(project(repo), fresh)))
    expect(scanProject(project(repo), cached).surfaces.find((s) => s.id === 'web')!.ext?.testing?.coverage).toMatchObject({ files: 2, tested: 2 })
  })
})
