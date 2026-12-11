import { app } from 'electron'
import { createHash, randomBytes } from 'crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { basename, join, resolve } from 'path'
import type { KindRule, LayerId, MapLayout, ProjectConfig, ProjectSummary, SectionConfig, Snapshot } from '../shared/types'
import { KINDS, LAYERS, emptyLayout } from '../shared/types'
import { summaryOf, type NodeSchema, type SchemaSummary } from '../shared/schema'

// Each project lives in %APPDATA%\floodlight\projects\<id>\:
//   config.json          the project configuration (ProjectConfig), editable as JSON
//   snapshot.json        the latest read
//   files.cache.gz       the files the latest read used, by git blob id, so the next read is incremental
//   snapshot.prev.json   the read before it, for drift
//   layout.json          the map as the person arranged it (MapLayout); changing it never starts a read
//   schemas/<node>.json  a node's schema (NodeSchema), set by Claude over MCP
// Nothing is written into the project's repos.

const root = (): string => join(app.getPath('userData'), 'projects')
const dir = (id: string): string => join(root(), id)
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

// A node's schema (shared/schema.ts), set by Claude over MCP: schemas/<node>.json.
const schemaDir = (id: string): string => join(dir(id), 'schemas')
const schemaFile = (id: string, node: string): string => join(schemaDir(id), `${node.replace(/[^\w.-]/g, '_')}.json`)
export const getSchema = (id: string, node: string): NodeSchema | null => readJson<NodeSchema>(schemaFile(id, node))
export function saveSchema(id: string, node: string, schema: NodeSchema | null): void {
  if (schema) writeJson(schemaFile(id, node), schema)
  else rmSync(schemaFile(id, node), { force: true })
}
export function listSchemas(id: string, nodes: string[]): SchemaSummary[] {
  if (!existsSync(schemaDir(id))) return []
  return nodes.flatMap((n) => {
    const s = getSchema(id, n)
    return s ? [summaryOf(n, s)] : []
  })
}

export const newProjectId = (): string => `p-${randomBytes(4).toString('hex')}`
const samePath = (a: string, b: string): boolean => resolve(a).toLowerCase() === resolve(b).toLowerCase()

export function listProjects(): ProjectSummary[] {
  if (!existsSync(root())) return []
  return readdirSync(root(), { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => readJson<ProjectConfig>(configPath(e.name)))
    .filter((c): c is ProjectConfig => !!c)
    .map((c) => ({ id: c.id, name: c.name, path: c.repos[0]?.path ?? '' }))
    .sort((a, b) => a.name.localeCompare(b.name))
}

export const projectForPath = (path: string): ProjectSummary | undefined => listProjects().find((p) => p.path && samePath(p.path, path))

export const getProject = (id: string): ProjectConfig | null => readJson<ProjectConfig>(configPath(id))

export function saveProject(config: ProjectConfig): ProjectConfig {
  const saved = { ...config, savedAt: Date.now() }
  writeJson(configPath(config.id), saved)
  return saved
}

export function deleteProject(id: string): void {
  if (/^[\w-]+$/.test(id)) rmSync(dir(id), { recursive: true, force: true })
}

export const getLayout = (id: string): MapLayout => ({ ...emptyLayout(), ...readJson<MapLayout>(join(dir(id), 'layout.json')) })
export const saveLayout = (id: string, layout: MapLayout): void => writeJson(join(dir(id), 'layout.json'), layout)

export const latestSnapshot = (id: string): Snapshot | null => readJson<Snapshot>(join(dir(id), 'snapshot.json'))
export const previousSnapshot = (id: string): Snapshot | null => readJson<Snapshot>(join(dir(id), 'snapshot.prev.json'))
export function saveSnapshot(id: string, next: Snapshot): Snapshot | null {
  const prev = latestSnapshot(id)
  if (prev) writeJson(join(dir(id), 'snapshot.prev.json'), prev)
  writeJson(join(dir(id), 'snapshot.json'), next)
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
  if (!Array.isArray(o.repos) || !o.repos.length) out.push('"repos" must list at least one repo.')
  else
    o.repos.forEach((r, i) => {
      if (!r || typeof r.id !== 'string' || typeof r.path !== 'string' || !r.path) out.push(`repos[${i}] needs an "id" and a "path".`)
      else if (!existsSync(r.path)) out.push(`repos[${i}].path ${r.path} doesn't exist on this machine.`)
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
    })
  }
  if (!Array.isArray(o.kindRules)) out.push('"kindRules" must be a list.')
  else
    o.kindRules.forEach((r, i) => {
      if (typeof r?.path !== 'string' || !KIND_IDS.has(r?.kind)) out.push(`kindRules[${i}] needs a "path" and a "kind" (${[...KIND_IDS].join(', ')}).`)
    })
  if (o.edges !== undefined && !Array.isArray(o.edges)) out.push('"edges" must be a list.')
  return out
}

// Fills defaults a hand-written config may leave out.
export function normalize(c: ProjectConfig): ProjectConfig {
  return {
    ...c,
    version: 2,
    edges: c.edges ?? [],
    repos: c.repos.map((r) => ({ ...r, name: r.name || basename(r.path), git: r.git ?? {} })),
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
  if (existing) return existing.id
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
