import { app } from 'electron'
import { createHash } from 'crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs'
import { join, resolve } from 'path'
import type { RepoConfig, Snapshot } from '../shared/types'

// Everything Floodlight keeps about a repo lives in %APPDATA%\floodlight\repos\<id>\, where <id> comes
// from the repo's path. Nothing is written into the repo itself.
//   repo.json            the path, for finding your way around the folder
//   config.json          the setup (RepoConfig)
//   snapshot.json        the latest read
//   snapshot.prev.json   the read before it, for drift

export const repoId = (repoPath: string): string => createHash('sha1').update(resolve(repoPath).toLowerCase()).digest('hex').slice(0, 12)

function dir(repoPath: string): string {
  const d = join(app.getPath('userData'), 'repos', repoId(repoPath))
  if (!existsSync(d)) {
    mkdirSync(d, { recursive: true })
    writeFileSync(join(d, 'repo.json'), JSON.stringify({ path: repoPath }, null, 2))
  }
  return d
}

function read<T>(repoPath: string, name: string): T | null {
  try {
    const f = join(dir(repoPath), name)
    return existsSync(f) ? (JSON.parse(readFileSync(f, 'utf8')) as T) : null
  } catch {
    return null
  }
}
const write = (repoPath: string, name: string, value: unknown): void => writeFileSync(join(dir(repoPath), name), JSON.stringify(value, null, 2))

export const getConfig = (repoPath: string): RepoConfig | null => read<RepoConfig>(repoPath, 'config.json')
export const saveConfig = (repoPath: string, config: RepoConfig): void => write(repoPath, 'config.json', { ...config, savedAt: Date.now() })

export const latestSnapshot = (repoPath: string): Snapshot | null => read<Snapshot>(repoPath, 'snapshot.json')
export const previousSnapshot = (repoPath: string): Snapshot | null => read<Snapshot>(repoPath, 'snapshot.prev.json')
export function saveSnapshot(repoPath: string, next: Snapshot): Snapshot | null {
  const prev = latestSnapshot(repoPath)
  if (prev) write(repoPath, 'snapshot.prev.json', prev)
  write(repoPath, 'snapshot.json', next)
  return prev
}
