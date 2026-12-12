import { app, safeStorage } from 'electron'
import { existsSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { hostname } from 'os'
import { join } from 'path'
import type { Settings, WorkspaceRef } from '../shared/types'

// This device's settings: %APPDATA%\floodlight\settings.json. Personal: which workspace files this device
// knows, where each repo is cloned here, preferences. Never shared; nothing here goes in a workspace file.
const file = (): string => join(app.getPath('userData'), 'settings.json')
const keyFile = (): string => join(app.getPath('userData'), 'api-key.bin')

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
  return {
    activeProject: (raw.activeProject as string) ?? null,
    runTarget: raw.runTarget === 'uat' ? 'uat' : 'local',
    mcp: { enabled: mcp?.enabled !== false },
    workspaces: Array.isArray(raw.workspaces) ? (raw.workspaces as WorkspaceRef[]) : [],
    clones: (raw.clones as Record<string, string>) ?? {},
    environment: typeof raw.environment === 'string' ? raw.environment : 'default',
    device: typeof raw.device === 'string' && raw.device ? raw.device : hostname(),
    apiKey: existsSync(keyFile()),
    theme: raw.theme === 'light' || raw.theme === 'system' ? raw.theme : 'dark'
  }
}

export function saveSettings(update: Partial<Settings>): Settings {
  const { apiKey: _k, ...next } = { ...getSettings(), ...update }
  writeFileSync(file(), JSON.stringify(next, null, 2) + '\n')
  return getSettings()
}

// The API key, for a built-in agent later: encrypted with the OS's key store, never sent to the window.
export function setApiKey(key: string | null): void {
  if (!key) return void rmSync(keyFile(), { force: true })
  if (!safeStorage.isEncryptionAvailable()) throw new Error("This device can't store the key encrypted.")
  writeFileSync(keyFile(), safeStorage.encryptString(key))
}
export function getApiKey(): string | null {
  try {
    return safeStorage.decryptString(readFileSync(keyFile()))
  } catch {
    return null
  }
}

// The repo 0.1.x kept in settings (before projects), for moving it over once.
export const oldRepoPath = (): string | undefined => (typeof readRaw().repoPath === 'string' ? (readRaw().repoPath as string) : undefined)
