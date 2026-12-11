import { execFile } from 'child_process'
import type { ProjectConfig } from '../shared/types'

// Finds the commit to read for a project: the tip of its branch on the remote it links to, or of the
// local branch when there's no remote or it can't be reached. Only asks; never changes the checkout.

export interface Target {
  sha: string
  branch: string
  via: 'remote' | 'local'
  note?: string // why it fell back to the local branch
}

// Never prompt: a credential dialog or a terminal prompt would hang a background check.
const ENV = { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never', GIT_ASKPASS: '', SSH_ASKPASS: '' }

export function run(repo: string, args: string[], timeout = 30_000): Promise<string> {
  return new Promise((resolve, reject) =>
    execFile('git', ['-c', 'credential.interactive=never', ...args], { cwd: repo, env: ENV, timeout, windowsHide: true, maxBuffer: 16 * 1024 * 1024 }, (err, stdout, stderr) =>
      err ? reject(new Error((stderr || err.message).trim().split('\n').pop())) : resolve(stdout.trim())
    )
  )
}

export async function findTarget(config: ProjectConfig): Promise<Target> {
  const repo = config.repos[0]
  if (!repo) throw new Error('The project has no repo.')
  const branch = repo.git.branch?.trim() || (await run(repo.path, ['rev-parse', '--abbrev-ref', 'HEAD']).catch(() => ''))
  if (!branch || branch === 'HEAD') throw new Error('Set the branch to follow in Project configuration.')
  let note: string | undefined
  const remote = repo.git.remote?.trim()
  if (remote) {
    try {
      const line = await run(repo.path, ['ls-remote', remote, `refs/heads/${branch}`])
      const sha = line.split(/\s/)[0]
      if (sha) return { sha, branch, via: 'remote' }
      note = `${branch} isn't on the remote`
    } catch (err) {
      note = `couldn't reach the remote (${(err as Error).message})`
    }
  } else note = 'no remote set'
  try {
    const sha = await run(repo.path, ['rev-parse', '--verify', `refs/heads/${branch}^{commit}`])
    return { sha, branch, via: 'local', note }
  } catch {
    const why = note ?? 'no remote set'
    throw new Error(`${why[0].toUpperCase()}${why.slice(1)}, and there's no local ${branch} branch.`)
  }
}

// Makes sure the commit's objects are in the repo. Fetching by URL and branch only writes FETCH_HEAD:
// no branch, remote-tracking ref or file in the checkout changes.
export async function ensureCommit(config: ProjectConfig, target: Target): Promise<void> {
  const repo = config.repos[0]
  const has = await run(repo.path, ['cat-file', '-e', `${target.sha}^{commit}`]).then(
    () => true,
    () => false
  )
  if (has) return
  if (target.via !== 'remote' || !repo.git.remote) throw new Error(`Commit ${target.sha.slice(0, 7)} isn't in the repo.`)
  await run(repo.path, ['fetch', '--no-tags', '--quiet', repo.git.remote, `refs/heads/${target.branch}`], 180_000)
}
