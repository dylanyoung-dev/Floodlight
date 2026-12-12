import { execFile } from 'child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { dirname, join } from 'path'
import type { RepoRef } from '../shared/types'
import { githubRepo, normalizeStructure, repoKey, STRUCTURE_FILE, type Structure } from '../shared/workspace'

// Source control for the structure levels: a watched repo's structure file read at a commit (through this
// device's clone, or GitHub's API when there's none), its history, a pull request that changes it, and a
// cache of structures by repo and commit, so moving through history doesn't read git each time.

const ENV = { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never', GIT_ASKPASS: '', SSH_ASKPASS: '' }
function exec(cmd: string, args: string[], cwd?: string, timeout = 60_000, input?: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = execFile(cmd, args, { cwd, env: ENV, timeout, windowsHide: true, maxBuffer: 64 * 1024 * 1024 }, (err, stdout, stderr) =>
      err ? reject(new Error((String(stderr) || err.message).trim().split('\n').pop())) : resolve(String(stdout))
    )
    if (input !== undefined) child.stdin?.end(input)
  })
}
const git = (cwd: string, args: string[], timeout?: number): Promise<string> => exec('git', ['-c', 'credential.interactive=never', ...args], cwd, timeout)
const gh = (args: string[], timeout?: number): Promise<string> => exec('gh', args, undefined, timeout)

const fileOf = (r: RepoRef): string => r.file || STRUCTURE_FILE
const cloned = (r: RepoRef): boolean => !!r.path && existsSync(join(r.path, '.git'))

// The branch to follow: the repo's setting, else its default branch.
export async function branchOf(r: RepoRef): Promise<string> {
  if (r.git.branch) return r.git.branch
  const url = r.url ?? r.git.remote ?? ''
  try {
    const out = cloned(r) ? await git(r.path, ['ls-remote', '--symref', url, 'HEAD']) : await exec('git', ['ls-remote', '--symref', url, 'HEAD'])
    const m = /ref: refs\/heads\/(\S+)\s+HEAD/.exec(out)
    if (m) return m[1]
  } catch {
    /* fall through */
  }
  return 'main'
}

// The tip of the branch: fetched into the clone (only FETCH_HEAD changes), or asked of GitHub.
export async function tipOf(r: RepoRef, branch: string): Promise<string> {
  const url = r.url ?? r.git.remote ?? ''
  if (cloned(r)) {
    try {
      await git(r.path, ['fetch', '--no-tags', '--quiet', url, `refs/heads/${branch}`], 180_000)
      return (await git(r.path, ['rev-parse', 'FETCH_HEAD'])).trim()
    } catch {
      return (await git(r.path, ['rev-parse', `refs/heads/${branch}`])).trim()
    }
  }
  const gr = githubRepo(url)
  if (!gr) throw new Error(`${r.name} isn't cloned on this device, and isn't on GitHub.`)
  return (await gh(['api', `repos/${gr}/commits/${encodeURIComponent(branch)}`, '--jq', '.sha'])).trim()
}

// ---- the cache, by repo and commit ----
let cacheRoot = ''
export const setCacheRoot = (dir: string): void => void (cacheRoot = dir)
const cacheFile = (url: string, sha: string): string => join(cacheRoot, 'structure', repoKey(url).replace(/[^\w.-]+/g, '_'), `${sha}.json`)
export function cachedStructure(url: string, sha: string): Structure | null | undefined {
  try {
    const raw = JSON.parse(readFileSync(cacheFile(url, sha), 'utf8'))
    return raw === null ? null : normalizeStructure(raw)
  } catch {
    return undefined // not cached
  }
}
export function cacheStructure(url: string, sha: string, s: Structure | null): void {
  if (!cacheRoot) return
  const f = cacheFile(url, sha)
  mkdirSync(dirname(f), { recursive: true })
  writeFileSync(f, JSON.stringify(s))
}

// A watched repo's structure file at a commit (null: the file isn't there yet).
export async function structureAt(r: RepoRef, sha: string): Promise<Structure | null> {
  const url = r.url ?? r.git.remote ?? ''
  const hit = cachedStructure(url, sha)
  if (hit !== undefined) return hit
  let text: string | null = null
  if (cloned(r)) text = await git(r.path, ['show', `${sha}:${fileOf(r)}`]).catch(() => null)
  else {
    const gr = githubRepo(url)
    if (!gr) throw new Error(`${r.name} isn't cloned on this device, and isn't on GitHub.`)
    text = await gh(['api', `repos/${gr}/contents/${fileOf(r)}?ref=${sha}`, '-H', 'Accept: application/vnd.github.raw']).catch(() => null)
  }
  let s: Structure | null = null
  if (text) {
    try {
      s = normalizeStructure(JSON.parse(text))
    } catch (err) {
      throw new Error(`${fileOf(r)} in ${r.name} at ${sha.slice(0, 7)} isn't valid JSON: ${(err as Error).message}`)
    }
  }
  cacheStructure(url, sha, s)
  return s
}

export interface FileCommit {
  sha: string
  at: number
  author: string
  subject: string
}
// The commits that changed the structure file, newest first.
export async function structureHistory(r: RepoRef, tip: string, max = 50): Promise<FileCommit[]> {
  if (cloned(r)) {
    const out = await git(r.path, ['log', `-${max}`, '--format=%H%x09%ct%x09%an%x09%s', tip, '--', fileOf(r)]).catch(() => '')
    return out
      .split('\n')
      .filter(Boolean)
      .map((l) => {
        const [sha, at, author, ...s] = l.split('\t')
        return { sha, at: Number(at) * 1000, author, subject: s.join('\t') }
      })
  }
  const gr = githubRepo(r.url ?? r.git.remote ?? '')
  if (!gr) return []
  const out = await gh(['api', `repos/${gr}/commits?path=${encodeURIComponent(fileOf(r))}&sha=${tip}&per_page=${max}`, '--jq', '.[] | [.sha, .commit.author.date, .commit.author.name, (.commit.message|split("\\n")[0])] | @tsv']).catch(() => '')
  return out
    .split('\n')
    .filter(Boolean)
    .map((l) => {
      const [sha, at, author, subject] = l.split('\t')
      return { sha, at: Date.parse(at), author, subject }
    })
}

// Opens a pull request that writes the structure file, from a branch made off the followed branch in a
// throwaway worktree: the clone's checkout, branches and uncommitted work aren't touched.
export async function openStructurePr(r: RepoRef, s: Structure, title: string, body: string): Promise<string> {
  if (!cloned(r)) throw new Error(`${r.name} isn't cloned on this device: set where it is in Settings, then try again.`)
  const url = r.url ?? r.git.remote ?? ''
  const gr = githubRepo(url)
  if (!gr) throw new Error(`${r.name} isn't on GitHub, so Floodlight can't open a pull request for it.`)
  const base = await branchOf(r)
  const tip = await tipOf(r, base)
  const name = `floodlight/structure-${new Date().toISOString().replace(/\D/g, '').slice(0, 14)}`
  const dir = mkdtempSync(join(tmpdir(), 'floodlight-pr-'))
  try {
    await git(r.path, ['worktree', 'add', '--detach', dir, tip])
    const f = join(dir, fileOf(r))
    mkdirSync(dirname(f), { recursive: true })
    writeFileSync(f, JSON.stringify(s, null, 2) + '\n')
    await git(dir, ['checkout', '-b', name])
    await git(dir, ['add', fileOf(r)])
    await git(dir, ['-c', 'user.useConfigOnly=true', 'commit', '-m', title])
    await git(dir, ['push', url, `HEAD:refs/heads/${name}`], 180_000)
    const out = await gh(['pr', 'create', '--repo', gr, '--head', name, '--base', base, '--title', title, '--body', body])
    return out.trim().split('\n').pop() ?? ''
  } finally {
    await git(r.path, ['worktree', 'remove', '--force', dir]).catch(() => rmSync(dir, { recursive: true, force: true }))
  }
}
