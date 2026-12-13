import { EXTENSIONS } from '../shared/extensions'
import { app } from 'electron'
import { createHash, randomBytes } from 'crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'fs'
import { basename, join, resolve } from 'path'
import type { KindRule, LayerId, MapLayout, ProjectConfig, SectionConfig, Snapshot } from '../shared/types'
import { KINDS, LAYERS, emptyLayout } from '../shared/types'
import type { NodeSchema } from '../shared/schema'
import { migrate, repoKey } from '../shared/workspace'
import { Workspace } from './store'
import type { SavedFlow } from '../shared/flows'

// This device's own folder for each workspace: %APPDATA%\floodlight\projects\<workspace id>\
//   live\<environment>\snapshot.json      live data: the latest read (tests, coverage), rebuilt from structure and code
//   live\<environment>\snapshot.prev.json the read before it, for drift
//   files.cache.gz      the files the latest read used, by git blob id, so the next read is incremental
//   flows\<id>.json     a saved flow (personal: this device's own views)
//   pending\<repo>.json this device's changes to a watched repo's structure, not in the repo yet
// The map itself (structure and workspace) is in the workspace file (store.ts, shared/workspace.ts).
// Before workspaces, a project kept its configuration here too (config.json, layout.json, schemas\): those
// move into a workspace file once (moveIntoWorkspace), and are kept in before-workspace\.

const root = (): string => join(app.getPath('userData'), 'projects')
export const dir = (id: string): string => join(root(), id)
export const configPath = (id: string): string => join(dir(id), 'config.json')
export const cachePath = (id: string): string => join(dir(id), 'files.cache.gz') // see filecache.ts

function readJson<T>(file: string): T | null {
  try {
    return existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as T) : null
  } catch {
    return null
  }
}
function writeJson(file: string, value: unknown): void {
  mkdirSync(join(file, '..'), { recursive: true })
  writeFileSync(file, JSON.stringify(value, null, 2) + '\n')
}

// Before workspaces, a node's schema was kept here: schemas/<node>.json. Read once, to move it in.
function oldSchemas(id: string): Record<string, NodeSchema> {
  const d = join(dir(id), 'schemas')
  if (!existsSync(d)) return {}
  const out: Record<string, NodeSchema> = {}
  for (const f of readdirSync(d).filter((x) => x.endsWith('.json'))) {
    const s = readJson<NodeSchema>(join(d, f))
    if (s) out[f.slice(0, -5)] = s
  }
  return out
}

// Saved flows (shared/flows.ts), made by Claude over MCP: flows/<id>.json.
const flowDir = (id: string): string => join(dir(id), 'flows')
const flowFile = (id: string, flow: string): string => join(flowDir(id), `${flow.replace(/[^\w.-]/g, '_')}.json`)
export const getFlow = (id: string, flow: string): SavedFlow | null => readJson<SavedFlow>(flowFile(id, flow))
export function listFlows(id: string): SavedFlow[] {
  if (!existsSync(flowDir(id))) return []
  return readdirSync(flowDir(id))
    .filter((f) => f.endsWith('.json'))
    .flatMap((f) => readJson<SavedFlow>(join(flowDir(id), f)) ?? [])
    .sort((a, b) => a.title.localeCompare(b.title))
}
export function saveFlow(id: string, flow: SavedFlow): void {
  writeJson(flowFile(id, flow.id), flow)
}
export function favoriteFlow(id: string, flow: string, on: boolean): SavedFlow | null {
  const f = getFlow(id, flow)
  if (!f) return null
  const { favorite: _was, ...rest } = f
  const next: SavedFlow = on ? { ...rest, favorite: true } : rest
  saveFlow(id, next)
  return next
}
export function deleteFlow(id: string, flow: string): boolean {
  const f = flowFile(id, flow)
  if (!existsSync(f)) return false
  rmSync(f, { force: true })
  return true
}

export const newProjectId = (): string => `p-${randomBytes(4).toString('hex')}`

// Projects from before workspaces, still to move in.
export function oldProjects(): ProjectConfig[] {
  if (!existsSync(root())) return []
  return readdirSync(root(), { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .flatMap((e) => readJson<ProjectConfig>(configPath(e.name)) ?? [])
}
const getProject = (id: string): ProjectConfig | null => readJson<ProjectConfig>(configPath(id))
function saveProject(config: ProjectConfig): ProjectConfig {
  const saved = { ...config, savedAt: Date.now() }
  writeJson(configPath(config.id), saved)
  return saved
}
export const projectForPath = (path: string): ProjectConfig | undefined => oldProjects().find((p) => p.repos[0]?.path && samePath(p.repos[0].path, path))
export const samePath = (a: string, b: string): boolean => resolve(a).toLowerCase() === resolve(b).toLowerCase()

// Moves a project from before workspaces into a workspace file: its detected sections become the read
// only repo's snapshot, what was added by hand stays in the workspace, the layout and schemas go with
// them, and the last read stays as live data. The old files are kept in before-workspace\.
export function moveIntoWorkspace(id: string, file: string, name: string | undefined, device: string): { clones: Record<string, string> } {
  const config = getProject(id)
  if (!config) throw new Error(`No project ${id} to move.`)
  const layout = { ...emptyLayout(), ...readJson<MapLayout>(join(dir(id), 'layout.json')) }
  const last = readJson<Snapshot>(join(dir(id), 'snapshot.json'))
  const { body } = migrate({ config, layout, schemas: oldSchemas(id), commit: last?.sha })
  if (name) body.name = name
  if (existsSync(file)) {
    const there = Workspace.peek(file)
    if (there.id !== id) throw new Error(`${file} is already another workspace (${there.name}).`)
  } else Workspace.create(file, dir(id), id, body, device)
  const keep = join(dir(id), 'before-workspace')
  mkdirSync(keep, { recursive: true })
  for (const f of ['config.json', 'layout.json']) if (existsSync(join(dir(id), f))) renameSync(join(dir(id), f), join(keep, f))
  if (existsSync(join(dir(id), 'schemas'))) renameSync(join(dir(id), 'schemas'), join(keep, 'schemas'))
  for (const f of ['snapshot.json', 'snapshot.prev.json']) if (existsSync(join(dir(id), f))) renameSync(join(dir(id), f), join(liveDir(id, 'default'), f))
  const clones: Record<string, string> = {}
  for (const r of config.repos) if (r.path) clones[repoKey(r.git.remote?.trim() || `file:///${r.path.replace(/\\/g, '/')}`)] = r.path
  return { clones }
}

// Live data, by environment.
const liveDir = (id: string, env: string): string => {
  const d = join(dir(id), 'live', env.replace(/[^\w.-]/g, '_'))
  mkdirSync(d, { recursive: true })
  return d
}
export const latestSnapshot = (id: string, env: string): Snapshot | null => readJson<Snapshot>(join(liveDir(id, env), 'snapshot.json'))
export const previousSnapshot = (id: string, env: string): Snapshot | null => readJson<Snapshot>(join(liveDir(id, env), 'snapshot.prev.json'))
export function saveSnapshot(id: string, env: string, next: Snapshot): Snapshot | null {
  const prev = latestSnapshot(id, env)
  if (prev) writeJson(join(liveDir(id, env), 'snapshot.prev.json'), prev)
  writeJson(join(liveDir(id, env), 'snapshot.json'), next)
  return prev
}

// ---- checking JSON edited by hand ----
const LAYER_IDS = new Set<string>(LAYERS.map((l) => l.id))
const KIND_IDS = new Set<string>(KINDS)

// Returns the problems with a configuration a person wrote, in words; empty when it's usable.
export function problems(c: unknown, id: string): string[] {
  const out: string[] = []
  const o = c as Partial<ProjectConfig>
  if (!o || typeof o !== 'object' || Array.isArray(o)) return ['The configuration must be a JSON object.']
  if (o.id !== id) out.push(`"id" must stay "${id}".`)
  if (typeof o.name !== 'string' || !o.name.trim()) out.push('"name" must be a non-empty string.')
  if (!Array.isArray(o.repos)) out.push('"repos" must be a list (it can be empty: Claude can map without one).')
  else
    o.repos.forEach((r, i) => {
      if (!r || typeof r.id !== 'string' || !r.id) out.push(`repos[${i}] needs an "id".`)
      else if (r.path && !existsSync(r.path)) out.push(`repos[${i}].path ${r.path} doesn't exist on this device.`)
    })
  if (!Array.isArray(o.sections)) out.push('"sections" must be a list.')
  else {
    const seen = new Set<string>()
    o.sections.forEach((s, i) => {
      const at = `sections[${i}]${s?.name ? ` (${s.name})` : ''}`
      if (!s || typeof s.id !== 'string' || !s.id) out.push(`${at} needs an "id".`)
      else if (seen.has(s.id)) out.push(`${at}: the id "${s.id}" is used twice.`)
      else seen.add(s.id)
      if (typeof s?.name !== 'string') out.push(`${at} needs a "name".`)
      if (!LAYER_IDS.has(s?.layer)) out.push(`${at}: "layer" must be one of ${[...LAYER_IDS].join(', ')}.`)
      if (s?.paths !== undefined && !Array.isArray(s.paths)) out.push(`${at}: "paths" must be a list.`)
      if (s?.imports !== undefined && !Array.isArray(s.imports)) out.push(`${at}: "imports" must be a list.`)
      if (s?.resources !== undefined && (!Array.isArray(s.resources) || s.resources.some((r) => !r || typeof r.provider !== 'string' || typeof r.kind !== 'string' || typeof r.id !== 'string' || !r.id)))
        out.push(`${at}: "resources" must be a list of { provider, kind, id }, e.g. { "provider": "sentry", "kind": "project", "id": "acme-api" }.`)
    })
  }
  if (o.environments !== undefined) {
    const envs = Array.isArray(o.environments) ? o.environments : null
    if (!envs || envs.some((e) => !e || typeof e.id !== 'string' || !e.id || typeof e.name !== 'string')) out.push('"environments" must be a list of { id, name }, top of the stack first (empty when none are set).')
    else if (new Set(envs.map((e) => e.id)).size !== envs.length) out.push('"environments" uses an id twice.')
  }
  const envIds = new Set((Array.isArray(o.environments) ? o.environments : []).map((e) => e?.id))
  for (const x of [...(Array.isArray(o.sections) ? o.sections : []), ...(Array.isArray(o.edges) ? o.edges : [])] as { notIn?: unknown; name?: string; from?: string; to?: string }[]) {
    if (x?.notIn === undefined) continue
    const what = x.name ?? `the line ${x.from} → ${x.to}`
    if (!Array.isArray(x.notIn)) out.push(`${what}: "notIn" must be a list of environment ids.`)
    else if (envIds.size && x.notIn.some((n) => !envIds.has(n as string))) out.push(`${what}: "notIn" names an environment the workspace doesn't have (${[...envIds].join(', ')}).`)
  }
  if (!Array.isArray(o.kindRules)) out.push('"kindRules" must be a list.')
  else
    o.kindRules.forEach((r, i) => {
      if (typeof r?.path !== 'string' || !KIND_IDS.has(r?.kind)) out.push(`kindRules[${i}] needs a "path" and a "kind" (${[...KIND_IDS].join(', ')}).`)
    })
  if (o.edges !== undefined && !Array.isArray(o.edges)) out.push('"edges" must be a list.')
  const ext = (o as { extensions?: { off?: unknown; on?: unknown } }).extensions
  for (const key of ['off', 'on'] as const) {
    const list = ext?.[key]
    if (list === undefined) continue
    if (!Array.isArray(list)) {
      out.push(`"extensions.${key}" must be a list.`)
      continue
    }
    for (const id of list) {
      const e = EXTENSIONS.find((x) => x.id === id)
      if (!e) out.push(`"extensions.${key}": there's no extension "${id}" (${EXTENSIONS.filter((x) => !x.required).map((x) => x.id).join(', ')}).`)
      else if (key === 'off' && e.required) out.push(`"extensions.off": ${e.name} is required and can't be turned off.`)
    }
  }
  return out
}

// Fills defaults a hand-written config may leave out.
export function normalize(c: ProjectConfig): ProjectConfig {
  return {
    ...c,
    version: 2,
    edges: c.edges ?? [],
    repos: c.repos.map((r) => ({ ...r, path: r.path ?? '', name: r.name || basename(r.path || r.url || r.id), git: r.git ?? {} })),
    sections: c.sections.map((s) => ({ ...s, enabled: s.enabled ?? true, source: s.source ?? 'user' }))
  }
}

// ---- moving the 0.1.x one-repo setup over ----
// 0.1.x kept one repo in settings.repoPath and its setup in repos\<hash>\config.json, with "surfaces".
interface OldConfig {
  surfaces: (Omit<SectionConfig, 'enabled' | 'source'> & { layer: LayerId })[]
  kindRules: (KindRule & { surface?: string })[]
  edges?: ProjectConfig['edges']
}
export function migrateOldSetup(repoPath: string | undefined): string | null {
  if (!repoPath) return null
  const existing = projectForPath(repoPath)
  if (existing) return existing.id // (then moved into a workspace like any other)
  const hash = createHash('sha1').update(resolve(repoPath).toLowerCase()).digest('hex').slice(0, 12)
  const oldDir = join(app.getPath('userData'), 'repos', hash)
  const old = readJson<OldConfig>(join(oldDir, 'config.json'))
  if (!old) return null
  const id = newProjectId()
  saveProject({
    version: 2,
    id,
    name: basename(repoPath),
    repos: [{ id: 'main', name: basename(repoPath), path: repoPath, git: {} }],
    sections: old.surfaces.map((s) => ({ ...s, enabled: true, source: 'detected' as const })),
    kindRules: old.kindRules.map(({ surface, ...r }) => (surface ? { ...r, section: surface } : r)),
    edges: old.edges ?? [],
    createdAt: Date.now()
  })
  for (const f of ['snapshot.json', 'snapshot.prev.json']) {
    const snap = readJson<Snapshot>(join(oldDir, f))
    if (snap) writeJson(join(dir(id), f), snap)
  }
  return id
}

// What the extensions that read outside services last found (cost, performance, errors), kept so the app
// opens with the last numbers instead of asking the services again.
export const latestServices = <T>(id: string, env: string): T | null => readJson<T>(join(liveDir(id, env), 'services.json'))
export const saveServices = (id: string, env: string, results: unknown): void => writeJson(join(liveDir(id, env), 'services.json'), results)

// Screenshots, by environment: what was taken (shots.json) and the pictures (shots\<key>.jpg).
export const shotsDir = (id: string, env: string): string => {
  const d = join(liveDir(id, env), 'shots')
  mkdirSync(d, { recursive: true })
  return d
}
export const latestShots = <T>(id: string, env: string): T | null => readJson<T>(join(liveDir(id, env), 'shots.json'))
export const saveShots = (id: string, env: string, value: unknown): void => writeJson(join(liveDir(id, env), 'shots.json'), value)
