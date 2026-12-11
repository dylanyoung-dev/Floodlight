import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'fs'
import { dirname } from 'path'
import { gunzipSync, gzipSync } from 'zlib'

// A local copy of the files a read needs, by git blob id. A blob id names exact contents, so an entry
// never goes stale: a new commit only asks git for the files that changed, and the rest come from here.
// Kept in memory while the app runs, and on disk (gzipped JSON) so the first read after a restart is
// incremental too.

export type FileCache = Map<string, string> // blob id → text

const memory = new Map<string, FileCache>() // by file path

export function loadCache(file: string): FileCache {
  const hit = memory.get(file)
  if (hit) return hit
  let cache: FileCache = new Map()
  try {
    cache = new Map(Object.entries(JSON.parse(gunzipSync(readFileSync(file)).toString('utf8')) as Record<string, string>))
  } catch {
    /* none yet, or unreadable: start empty */
  }
  memory.set(file, cache)
  return cache
}

// Keep only the blobs the latest commit uses; write it out when the read added or dropped any.
export function saveCache(file: string, cache: FileCache, keep: Set<string>, added: number): void {
  let dropped = 0
  for (const id of cache.keys()) if (!keep.has(id)) (cache.delete(id), dropped++)
  memory.set(file, cache)
  if (!added && !dropped) return
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file + '.tmp', gzipSync(JSON.stringify(Object.fromEntries(cache)), { level: 1 }))
  renameSync(file + '.tmp', file)
}

export const forgetCache = (file: string): void => void memory.delete(file)
