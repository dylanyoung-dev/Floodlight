import { app } from 'electron'
import { existsSync, readFileSync, writeFileSync } from 'fs'
import { join } from 'path'
import type { Settings } from '../shared/types'

// Settings live in %APPDATA%\floodlight\settings.json. Nothing secret is stored here.
const DEFAULTS: Settings = { repoPath: null, runTarget: 'local' }
const file = (): string => join(app.getPath('userData'), 'settings.json')

export function getSettings(): Settings {
  try {
    if (existsSync(file())) return { ...DEFAULTS, ...JSON.parse(readFileSync(file(), 'utf8')) }
  } catch {
    /* a broken file falls back to the defaults */
  }
  return { ...DEFAULTS }
}

export function saveSettings(update: Partial<Settings>): Settings {
  const next = { ...getSettings(), ...update }
  writeFileSync(file(), JSON.stringify(next, null, 2))
  return next
}
