import { app, safeStorage } from 'electron'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { join } from 'path'

// Connections to outside services (Sentry now; AWS, Cloudflare later), on this device only: each one's
// settings and token in one file, encrypted with the OS's key store. Never in a workspace file, and the
// token is never sent to the window: the window only learns whether it's connected, and to what.

export type ConnectionId = string

const dir = (): string => join(app.getPath('userData'), 'connections')
const file = (id: ConnectionId): string => join(dir(), `${id}.bin`)

export function setConnection(id: ConnectionId, value: Record<string, string> | null): void {
  if (!value) return void rmSync(file(id), { force: true })
  if (!safeStorage.isEncryptionAvailable()) throw new Error("This device can't store the token encrypted.")
  mkdirSync(dir(), { recursive: true })
  writeFileSync(file(id), safeStorage.encryptString(JSON.stringify(value)))
}

export function getConnection(id: ConnectionId): Record<string, string> | null {
  if (!existsSync(file(id))) return null
  try {
    return JSON.parse(safeStorage.decryptString(readFileSync(file(id))))
  } catch {
    return null
  }
}

// ---- checking one before it's kept, and saying what it reaches ----
import { EXTENSIONS, type ConnectionSpec, type ConnectionStatus } from '../shared/extensions'
import { listProjects } from './sentry'

const specOf = (id: string): ConnectionSpec | undefined => EXTENSIONS.find((e) => e.connection?.id === id)?.connection

// Each connection's check: throws in words when it can't reach the service with these values.
const CHECKS: Record<string, (v: Record<string, string>) => Promise<string>> = {
  sentry: async (v) => {
    const projects = await listProjects({ url: v.url || 'https://sentry.io', org: v.org, token: v.token })
    return `${v.org} · ${projects.length} project${projects.length === 1 ? '' : 's'}`
  }
}

export function connectionStatus(id: string): ConnectionStatus {
  const v = getConnection(id)
  const spec = specOf(id)
  if (!v || !spec) return { connected: false }
  const shown = Object.fromEntries(spec.fields.filter((f) => !f.secret && v[f.key]).map((f) => [f.key, v[f.key]]))
  return { connected: true, values: shown, ...(v._summary ? { summary: v._summary } : {}) }
}

export async function connect(id: string, given: Record<string, string>): Promise<ConnectionStatus | { error: string }> {
  const spec = specOf(id)
  if (!spec) return { error: `Nothing to connect called "${id}".` }
  const values: Record<string, string> = {}
  for (const f of spec.fields) {
    const v = (given[f.key] ?? '').trim() || f.default || ''
    if (!v && !f.optional) return { error: `Give the ${f.label.toLowerCase()}.` }
    if (v) values[f.key] = v
  }
  try {
    const summary = CHECKS[id] ? await CHECKS[id](values) : undefined
    setConnection(id, { ...values, ...(summary ? { _summary: summary } : {}) })
    return connectionStatus(id)
  } catch (err) {
    return { error: (err as Error).message }
  }
}
