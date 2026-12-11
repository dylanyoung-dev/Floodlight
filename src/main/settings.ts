import { app } from 'electron'
import { existsSync, readFileSync, writeFileSync } from 'fs'
import { join } from 'path'
import type { Settings } from '../shared/types'

// General settings, the same for every project: %APPDATA%\floodlight\settings.json.
// Each project's own configuration lives in projects\<id>\config.json (projects.ts).
const DEFAULTS: Settings = { activeProject: null, runTarget: 'local', mcp: { enabled: true } }
const file = (): string => join(app.getPath('userData'), 'settings.json')

function readRaw(): Record<string, unknown> {
  try {
    if (existsSync(file())) return JSON.parse(readFileSync(file(), 'utf8'))
  } catch {
    /* a broken file falls back to the defaults */
  }
  return {}
}

export function getSettings(): Settings {
  const raw = readRaw()
  const mcp = raw.mcp as { enabled?: boolean } | undefined
  return { activeProject: (raw.activeProject as string) ?? null, runTarget: raw.runTarget === 'uat' ? 'uat' : DEFAULTS.runTarget, mcp: { enabled: mcp?.enabled !== false } }
}

export function saveSettings(update: Partial<Settings>): Settings {
  const next = { ...getSettings(), ...update }
  writeFileSync(file(), JSON.stringify(next, null, 2) + '\n')
  return next
}

// The repo 0.1.x kept in settings (before projects), for moving it over once.
export const oldRepoPath = (): string | undefined => (typeof readRaw().repoPath === 'string' ? (readRaw().repoPath as string) : undefined)
