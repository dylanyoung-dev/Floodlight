import type { Edge, KindRule, MapLayout, PipelineNote, ProjectConfig, RepoRef, SectionConfig } from './types'
import { emptyLayout } from './types'
import type { NodeSchema } from './schema'
import type { ExtensionId } from './extensions'
import { environmentsOf, type Environment } from './environments'
import type { Deployment } from './deployments'

// Floodlight keeps a map in three levels, each stored and versioned its own way:
//
//  - Structure: a repo's nodes, lines, test-counting rules and schemas. Only ever comes from source
//    control. A watched repo holds it in a file (STRUCTURE_FILE), so git history is its history; a read
//    only repo is never written to, and its structure is a snapshot mapped from the code, kept in the
//    workspace file (so every device sees it), with no history.
//  - Workspace: one file the person chooses the place of (a synced folder works for a small team). The
//    repos and their modes, lines between repos, groups, layout, hidden and removed items, names,
//    descriptions and line labels, environments, and structure added by hand, kept apart from structure
//    read from a repo. Saving keeps a lightweight version history in the file.
//  - Personal: this device's own (main/settings.ts and each workspace's local folder): where each repo is
//    cloned here, saved flows, preferences.
//
// Live data (test counts, coverage, CI) is none of these: it's rebuilt from structure and the code, by
// environment, and refreshing it never changes a structure or workspace version.
//
// The app and the MCP tools still work on one composed ProjectConfig and MapLayout (compose). Every save
// is routed back to the level it belongs to (route).

export type RepoMode = 'watched' | 'readonly'
export const STRUCTURE_FILE = '.floodlight/structure.json'
// How a node or line came to be: read from code, inferred by whoever mapped it, or added by hand.
export type Basis = 'code' | 'inferred' | 'hand'

export interface Structure {
  floodlight: 'structure'
  format: 1
  commit?: string // the full commit it was mapped from
  mappedAt?: number
  nodes: SectionConfig[] // no repo or source: the repo is the one it's in
  lines: Edge[] // between this repo's own nodes
  kindRules: KindRule[]
  schemas: Record<string, NodeSchema>
}
export const emptyStructure = (): Structure => ({ floodlight: 'structure', format: 1, nodes: [], lines: [], kindRules: [], schemas: {} })

export interface WorkspaceRepo {
  id: string // stable within the workspace, e.g. "main"
  name: string
  url: string // where it's cloned from: identifies it on every device
  branch?: string // the branch to follow; the default branch when absent
  mode: RepoMode
  file?: string // watched: where the structure file is in the repo (STRUCTURE_FILE when absent)
  // Read only, mapped from its URL alone: the commit Floodlight reads, from its own copy, fetched on each
  // device whose git can reach the repo. No one clones it.
  pin?: string
}

export type { Environment }

// What a version of the workspace holds. Everything but snapshots is kept in its history.
export interface WorkspaceBody {
  name: string
  repos: WorkspaceRepo[]
  snapshots: Record<string, Structure> // read only repos' structure, by repo id
  added: { nodes: SectionConfig[]; schemas: Record<string, NodeSchema> } // structure added by hand
  links: Edge[] // lines between repos, and lines added by hand
  nodeEdits: Record<string, Record<string, unknown>> // by node id: names, descriptions, groups, on the map or not, and hand edits (null clears)
  lineEdits: Record<string, Record<string, unknown>> // by "from>to": labels, and hand edits
  removed: { nodes: string[]; lines: string[] } // structure taken off by hand
  layout: MapLayout
  environments: Environment[]
  deployments?: Deployment[] // what's built and shipped as a unit; nodes name theirs
  pipelines?: PipelineNote[] // what's said about the CI/CD beyond its workflow files
  extensions?: { off?: ExtensionId[]; on?: ExtensionId[] } // extensions turned off, or on, for everyone on the workspace
}

export interface WorkspaceVersion {
  version: number
  savedAt: number
  savedBy: string // the device
  note?: string
  changed: string[] // what changed, in words
  before: Partial<WorkspaceBody> // the previous values of what changed (snapshots aren't kept)
}

export interface WorkspaceFile extends WorkspaceBody {
  floodlight: 'workspace'
  format: 1
  id: string
  version: number
  savedAt: number
  savedBy: string
  note?: string
  history: WorkspaceVersion[]
}

export const KEEP_VERSIONS = 50
const BODY_KEYS: (keyof WorkspaceBody)[] = ['name', 'repos', 'snapshots', 'added', 'links', 'nodeEdits', 'lineEdits', 'removed', 'layout', 'environments', 'deployments', 'pipelines', 'extensions']
// What a node's or line's workspace holds whoever changes it; anything else is structure.
const NODE_WS_FIELDS = new Set(['name', 'blurb', 'group', 'enabled', 'resources', 'notIn', 'urls', 'deployments', 'urlPath']) // resources: links to outside services, not in the code
const LINE_WS_FIELDS = new Set(['label', 'notIn']) // notIn: which environments it's left out of

export const emptyBody = (name: string): WorkspaceBody => ({
  name,
  repos: [],
  snapshots: {},
  added: { nodes: [], schemas: {} },
  links: [],
  nodeEdits: {},
  lineEdits: {},
  removed: { nodes: [], lines: [] },
  layout: emptyLayout(),
  environments: environmentsOf(undefined)
})

export const bodyOf = (f: WorkspaceBody): WorkspaceBody => Object.fromEntries(BODY_KEYS.map((k) => [k, f[k]])) as unknown as WorkspaceBody

// Fills in what an older or hand-edited file leaves out.
export function normalizeBody(raw: Partial<WorkspaceBody>): WorkspaceBody {
  const e = emptyBody(typeof raw.name === 'string' ? raw.name : 'Workspace')
  return {
    ...e,
    ...raw,
    added: { ...e.added, ...raw.added },
    removed: { ...e.removed, ...raw.removed },
    layout: { ...emptyLayout(), ...raw.layout },
    snapshots: Object.fromEntries(Object.entries(raw.snapshots ?? {}).map(([k, s]) => [k, normalizeStructure(s)])),
    environments: environmentsOf(raw.environments)
  } as WorkspaceBody
}
export function normalizeStructure(raw: Partial<Structure> | null | undefined): Structure {
  return { ...emptyStructure(), ...raw, floodlight: 'structure', format: 1 } as Structure
}

// ---- repos ----

// The same repo however its URL is written: host and path, lower case, no .git, no credentials.
export function repoKey(url: string): string {
  const u = url.trim().replace(/\/+$/, '').replace(/\.git$/i, '')
  const ssh = /^(?:ssh:\/\/)?[\w.-]+@([\w.-]+)[:/](.+)$/.exec(u)
  if (ssh) return `${ssh[1]}/${ssh[2]}`.toLowerCase()
  const web = /^[a-z+]+:\/\/(?:[^@/]+@)?([^/]+)\/(.+)$/i.exec(u)
  if (web && !/^file:/i.test(u)) return `${web[1]}/${web[2]}`.toLowerCase()
  return `local/${u.replace(/^file:\/\/\/?/i, '').replace(/\\/g, '/').toLowerCase()}`
}
// GitHub's owner/name for a URL, when it's on GitHub.
export function githubRepo(url: string): string | null {
  const k = repoKey(url)
  return k.startsWith('github.com/') ? k.slice('github.com/'.length) : null
}

// ---- composing ----

export interface Levels {
  body: WorkspaceBody
  // Each repo's structure: a read only repo's snapshot, or a watched repo's file (as read, with this
  // device's changes not yet in the repo). null: not available here.
  structures: Record<string, Structure | null>
}
export interface DeviceRepo {
  path?: string // where it's cloned on this device
}

const clean = <T extends object>(o: T): T => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null)) as T
const apply = <T extends object>(base: T, edits: Record<string, unknown> | undefined): T => (edits ? clean({ ...base, ...edits } as T) : base)
const lineKey = (e: { from: string; to: string }): string => `${e.from}>${e.to}`
// Only the lists that have something in them.
const extensionsOf = (x: { off?: ExtensionId[]; on?: ExtensionId[] }): { off?: ExtensionId[]; on?: ExtensionId[] } => ({ ...(x.off?.length ? { off: [...x.off] } : {}), ...(x.on?.length ? { on: [...x.on] } : {}) })

export function compose(levels: Levels, meta: { id: string; createdAt?: number; savedAt?: number }, device: Record<string, DeviceRepo> = {}): ProjectConfig {
  const { body, structures } = levels
  const removedNodes = new Set(body.removed.nodes)
  const removedLines = new Set(body.removed.lines)
  const sections: SectionConfig[] = []
  const edges: Edge[] = []
  const kindRules: KindRule[] = []
  const first = body.repos[0]?.id
  for (const r of body.repos) {
    const s = structures[r.id]
    if (!s) continue
    for (const n of s.nodes) if (!removedNodes.has(n.id)) sections.push({ ...apply(n, body.nodeEdits[n.id]), repo: r.id, source: 'detected' })
    for (const e of s.lines) if (!removedLines.has(lineKey(e))) edges.push(apply(e, body.lineEdits[lineKey(e)]))
    for (const k of s.kindRules) kindRules.push({ ...k, repo: r.id })
  }
  for (const n of body.added.nodes) sections.push({ ...apply(n, body.nodeEdits[n.id]), repo: n.repo ?? first, source: 'user' })
  for (const e of body.links) edges.push(apply(e, body.lineEdits[lineKey(e)]))
  const repos: RepoRef[] = body.repos.map((r) => ({
    id: r.id,
    name: r.name,
    path: device[r.id]?.path ?? '',
    git: { remote: r.url, ...(r.branch ? { branch: r.branch } : {}) },
    url: r.url,
    mode: r.mode,
    ...(r.mode === 'watched' ? { file: r.file ?? STRUCTURE_FILE } : {}),
    available: !!device[r.id]?.path,
    ...(r.pin ? { pin: r.pin } : {}),
    mapped: !!structures[r.id],
    ...(structures[r.id]?.commit ? { commit: structures[r.id]!.commit } : {})
  }))
  return {
    version: 2,
    id: meta.id,
    name: body.name,
    repos,
    sections,
    kindRules,
    edges,
    ...(body.extensions?.off?.length || body.extensions?.on?.length ? { extensions: extensionsOf(body.extensions) } : {}),
    environments: body.environments.map((e) => ({ ...e })),
    ...(body.deployments?.length ? { deployments: body.deployments.map((d) => ({ ...d, ...(d.urls ? { urls: { ...d.urls } } : {}) })) } : {}),
    ...(body.pipelines?.length ? { pipelines: body.pipelines.map((x) => structuredClone(x)) } : {}),
    createdAt: meta.createdAt ?? 0,
    ...(meta.savedAt ? { savedAt: meta.savedAt } : {})
  }
}

// ---- routing a saved project back to the levels ----

export type Origin = 'app' | 'mcp'
export interface Routed {
  levels: Levels
  touched: string[] // repos whose structure changed
  device: Record<string, DeviceRepo> // clone paths, when the project's repos set them
}

export function same(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (a === undefined || a === null || b === undefined || b === null) return (a ?? null) === (b ?? null)
  if (typeof a !== 'object' || typeof b !== 'object') return false
  if (Array.isArray(a) !== Array.isArray(b)) return false
  if (Array.isArray(a)) return a.length === (b as unknown[]).length && a.every((x, i) => same(x, (b as unknown[])[i]))
  const ka = Object.keys(a as object).filter((k) => (a as Record<string, unknown>)[k] !== undefined)
  const kb = Object.keys(b as object).filter((k) => (b as Record<string, unknown>)[k] !== undefined)
  return ka.length === kb.length && ka.every((k) => same((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]))
}

// Splits one changed item into what goes to structure and what stays in the workspace's edits. From
// MCP (Claude mapping the code), only workspace fields become edits; from the app, every change is a
// hand edit, kept apart from what was mapped.
function split<T extends object>(next: T, base: T, edits: Record<string, unknown> | undefined, wsFields: Set<string>, origin: Origin): { struct: T | null; edits: Record<string, unknown> | undefined } {
  const out: Record<string, unknown> = { ...edits }
  let struct: Record<string, unknown> | null = null
  const n = next as Record<string, unknown>
  const b = base as Record<string, unknown>
  for (const k of new Set([...Object.keys(n), ...Object.keys(b)])) {
    if (k === 'id' || k === 'from' || k === 'to') continue
    const v = n[k]
    if (same(v, b[k])) {
      delete out[k]
      continue
    }
    const shown = k in out ? out[k] : b[k]
    if (same(v, shown)) continue // the edit already says so
    if (wsFields.has(k) || origin === 'app') out[k] = v === undefined ? null : v
    else {
      struct ??= { ...b }
      if (v === undefined) delete struct[k]
      else struct[k] = v
      delete out[k]
    }
  }
  return { struct: struct as T | null, edits: Object.keys(out).length ? out : undefined }
}

const strip = (n: SectionConfig): SectionConfig => {
  const { repo: _r, source: _s, ...rest } = n
  return rest as SectionConfig
}

export function route(levels: Levels, next: ProjectConfig, origin: Origin): Routed {
  const body: WorkspaceBody = structuredClone(levels.body)
  const structures: Record<string, Structure | null> = Object.fromEntries(Object.entries(levels.structures).map(([k, v]) => [k, v ? structuredClone(v) : null]))
  const touched = new Set<string>()
  const editable = (repo: string): Structure => {
    touched.add(repo)
    return (structures[repo] ??= emptyStructure())
  }

  // Repos: names, URLs, branches, modes; the folder each is cloned in stays on this device.
  const device: Record<string, DeviceRepo> = {}
  body.name = next.name
  if (next.extensions?.off?.length || next.extensions?.on?.length) body.extensions = extensionsOf(next.extensions)
  else delete body.extensions
  if (next.environments?.length) body.environments = next.environments.map((e) => ({ ...e }))
  if (next.deployments?.length) body.deployments = next.deployments.map((d) => clean({ ...d }) as Deployment)
  else delete body.deployments
  if (next.pipelines?.length) body.pipelines = next.pipelines.map((x) => clean(structuredClone(x)) as PipelineNote)
  else delete body.pipelines
  body.repos = next.repos.map((r) => {
    const was = levels.body.repos.find((x) => x.id === r.id)
    if (r.path) device[r.id] = { path: r.path }
    return clean({ id: r.id, name: r.name, url: r.url ?? r.git.remote ?? was?.url ?? '', branch: r.git.branch || undefined, mode: r.mode ?? was?.mode ?? 'readonly', pin: r.pin, file: r.mode === 'watched' || was?.mode === 'watched' ? (r.file ?? was?.file) : undefined }) as WorkspaceRepo
  })
  const repoIds = new Set(body.repos.map((r) => r.id))
  const first = body.repos[0]?.id

  // Who owns each node now.
  const owner = new Map<string, string>()
  for (const [repo, s] of Object.entries(structures)) for (const n of s?.nodes ?? []) owner.set(n.id, repo)
  const added = new Map(body.added.nodes.map((n) => [n.id, n]))
  const nextIds = new Set(next.sections.map((s) => s.id))

  // Nodes.
  for (const n of next.sections) {
    const body_ = strip(n)
    const repo = owner.get(n.id)
    if (added.has(n.id)) {
      added.set(n.id, { ...body_, ...(n.repo && n.repo !== first ? { repo: n.repo } : {}), basis: body_.basis ?? 'hand' })
      delete body.nodeEdits[n.id]
    } else if (repo) {
      const s = structures[repo]!
      const base = s.nodes.find((x) => x.id === n.id)!
      const r = split(body_, base, body.nodeEdits[n.id], NODE_WS_FIELDS, origin)
      if (r.edits) body.nodeEdits[n.id] = r.edits
      else delete body.nodeEdits[n.id]
      if (r.struct) editable(repo).nodes = s.nodes.map((x) => (x.id === n.id ? r.struct! : x))
      body.removed.nodes = body.removed.nodes.filter((x) => x !== n.id)
    } else if (origin === 'mcp' && (n.repo ? repoIds.has(n.repo) : !!first)) {
      const target = n.repo && repoIds.has(n.repo) ? n.repo : first!
      editable(target).nodes.push({ ...body_, basis: body_.basis ?? 'inferred' })
      owner.set(n.id, target)
    } else added.set(n.id, { ...body_, ...(n.repo && n.repo !== first ? { repo: n.repo } : {}), basis: 'hand' })
  }
  // Nodes gone: deleted from structure when Claude removes them (the code changed), else taken off by hand.
  for (const [repo, s] of Object.entries(structures)) {
    for (const n of s?.nodes ?? []) {
      if (nextIds.has(n.id) || body.removed.nodes.includes(n.id)) continue
      if (origin === 'mcp') {
        const e = editable(repo)
        e.nodes = e.nodes.filter((x) => x.id !== n.id)
        delete e.schemas[n.id]
        owner.delete(n.id)
      } else body.removed.nodes.push(n.id)
      delete body.nodeEdits[n.id]
    }
  }
  for (const id of [...added.keys()])
    if (!nextIds.has(id)) {
      added.delete(id)
      delete body.nodeEdits[id]
      delete body.added.schemas[id]
    }
  body.added.nodes = [...added.values()]

  // Lines. Floodlight's own lines (drawn from tests) are live data, never saved.
  const structLine = new Map<string, string>()
  for (const [repo, s] of Object.entries(structures)) for (const e of s?.lines ?? []) structLine.set(lineKey(e), repo)
  const links = new Map(body.links.map((e) => [lineKey(e), e]))
  const nextLines = new Map(next.edges.filter((e) => !e.auto).map((e) => [lineKey(e), e]))
  for (const [key, e] of nextLines) {
    const repo = structLine.get(key)
    if (links.has(key)) {
      links.set(key, e)
      delete body.lineEdits[key]
    } else if (repo) {
      const s = structures[repo]!
      const base = s.lines.find((x) => lineKey(x) === key)!
      const r = split(e, base, body.lineEdits[key], LINE_WS_FIELDS, origin)
      if (r.edits) body.lineEdits[key] = r.edits
      else delete body.lineEdits[key]
      if (r.struct) editable(repo).lines = s.lines.map((x) => (lineKey(x) === key ? r.struct! : x))
      body.removed.lines = body.removed.lines.filter((x) => x !== key)
    } else {
      const a = owner.get(e.from)
      const b = owner.get(e.to)
      if (origin === 'mcp' && a && a === b) editable(a).lines.push({ ...e, basis: e.basis ?? 'inferred' })
      else links.set(key, { ...e, basis: e.basis ?? (origin === 'app' ? 'hand' : 'inferred') })
    }
  }
  for (const [key, repo] of structLine) {
    if (nextLines.has(key) || body.removed.lines.includes(key)) continue
    if (origin === 'mcp') {
      const e = editable(repo)
      e.lines = e.lines.filter((x) => lineKey(x) !== key)
    } else body.removed.lines.push(key)
    delete body.lineEdits[key]
  }
  for (const key of [...links.keys()]) if (!nextLines.has(key)) (links.delete(key), delete body.lineEdits[key])
  body.links = [...links.values()]

  // Test-counting rules belong to their repo's structure.
  for (const r of body.repos) {
    const rules = next.kindRules.filter((k) => (k.repo ?? first) === r.id).map(({ repo: _r, ...k }) => k as KindRule)
    const s = structures[r.id]
    if (!same(rules, s?.kindRules ?? [])) editable(r.id).kindRules = rules
  }

  // Edits to nodes that no longer exist anywhere go.
  const all = new Set([...owner.keys(), ...added.keys()])
  for (const id of Object.keys(body.nodeEdits)) if (!all.has(id)) delete body.nodeEdits[id]
  return { levels: { body, structures }, touched: [...touched], device }
}

// A node's schema lives with the node: in its repo's structure, or with the nodes added by hand.
export function schemaHome(levels: Levels, node: string): { repo: string } | { added: true } | null {
  for (const [repo, s] of Object.entries(levels.structures)) if (s?.nodes.some((n) => n.id === node)) return { repo }
  return levels.body.added.nodes.some((n) => n.id === node) ? { added: true } : null
}

// ---- versions ----

const KEY_WORDS: Record<keyof WorkspaceBody, string> = {
  name: 'the name',
  repos: 'the repos',
  snapshots: 'read only snapshots',
  added: 'nodes added by hand',
  links: 'lines between repos and lines added by hand',
  nodeEdits: 'node names, descriptions and edits',
  lineEdits: 'line labels and edits',
  removed: 'what was taken off',
  layout: 'the layout and groups',
  environments: 'environments',
  deployments: 'deployments',
  pipelines: 'CI/CD',
  extensions: 'extensions'
}

export function changedKeys(a: WorkspaceBody, b: WorkspaceBody): (keyof WorkspaceBody)[] {
  return BODY_KEYS.filter((k) => !same(a[k], b[k]))
}
export const describe = (keys: (keyof WorkspaceBody)[]): string[] => keys.map((k) => KEY_WORDS[k])

// The next version of the file: the new body, and a history entry for it holding the values it
// replaced (so older versions can be put back together, see bodyAt).
export function nextVersion(prev: WorkspaceFile, body: WorkspaceBody, by: string, note?: string, now = Date.now()): WorkspaceFile {
  const keys = changedKeys(prev, body)
  const before: Partial<WorkspaceBody> = {}
  for (const k of keys) if (k !== 'snapshots') (before as Record<string, unknown>)[k] = prev[k]
  const version = prev.version + 1
  const entry: WorkspaceVersion = { version, savedAt: now, savedBy: by, ...(note ? { note } : {}), changed: describe(keys), before }
  return { ...prev, ...body, version, savedAt: now, savedBy: by, note, history: [entry, ...prev.history].slice(0, KEEP_VERSIONS) }
}

// The workspace as it was at an older version: the current body, with each later version's "before" put
// back, newest first. Snapshots stay as they are (they have no history).
export function bodyAt(file: WorkspaceFile, version: number): WorkspaceBody | null {
  if (version === file.version) return bodyOf(file)
  const later = file.history.filter((h) => h.version > version && h.version <= file.version).sort((a, b) => b.version - a.version)
  if (!later.length || later[later.length - 1].version !== version + 1) return null // older than the history kept
  let body = bodyOf(file)
  for (const h of later) body = { ...body, ...h.before }
  return body
}

// ---- moving a 0.1 project in ----

export interface OldProject {
  config: ProjectConfig
  layout: MapLayout
  schemas: Record<string, NodeSchema>
  commit?: string // the commit its last read was of
}

// A 0.1 project as levels: one read only repo whose snapshot is every section Floodlight detected (with
// its folders and imports, which count its tests), and the lines between them; the sections and lines
// added by hand stay in the workspace, marked apart. Nothing is dropped: compose gives back the same
// sections, lines and rules.
export function migrate(old: OldProject, now = Date.now()): { body: WorkspaceBody; device: Record<string, DeviceRepo> } {
  const c = old.config
  const body = emptyBody(c.name)
  const device: Record<string, DeviceRepo> = {}
  body.repos = c.repos.map((r) => clean({ id: r.id, name: r.name, url: r.git.remote?.trim() || `file:///${r.path.replace(/\\/g, '/')}`, branch: r.git.branch || undefined, mode: 'readonly' as const }) as WorkspaceRepo)
  for (const r of c.repos) if (r.path) device[r.id] = { path: r.path }
  const first = c.repos[0]?.id
  const inRepo = new Map<string, string>()
  for (const r of c.repos) {
    const s = emptyStructure()
    s.commit = old.commit
    s.mappedAt = c.detectedAt ?? c.createdAt ?? now
    for (const n of c.sections.filter((x) => x.source === 'detected' && (x.repo ?? first) === r.id)) {
      s.nodes.push({ ...strip(n), basis: n.basis ?? 'code' })
      inRepo.set(n.id, r.id)
    }
    s.kindRules = c.kindRules.filter((k) => (k.repo ?? first) === r.id).map(({ repo: _r, ...k }) => k as KindRule)
    for (const [node, schema] of Object.entries(old.schemas)) if (inRepo.get(node) === r.id) s.schemas[node] = schema
    body.snapshots[r.id] = s
  }
  body.added.nodes = c.sections.filter((x) => x.source !== 'detected').map((n) => ({ ...strip(n), ...(n.repo && n.repo !== first ? { repo: n.repo } : {}), basis: n.basis ?? 'hand' }))
  for (const [node, schema] of Object.entries(old.schemas)) if (!inRepo.has(node)) body.added.schemas[node] = schema
  for (const e of c.edges.filter((x) => !x.auto)) {
    const a = inRepo.get(e.from)
    if (a && a === inRepo.get(e.to)) body.snapshots[a].lines.push({ ...e, basis: e.basis ?? 'inferred' })
    else body.links.push({ ...e, basis: e.basis ?? 'hand' })
  }
  body.layout = { ...emptyLayout(), ...old.layout }
  return { body, device }
}

export function newWorkspace(id: string, body: WorkspaceBody, by: string, now = Date.now()): WorkspaceFile {
  return { floodlight: 'workspace', format: 1, id, ...body, version: 1, savedAt: now, savedBy: by, note: 'Created', history: [{ version: 1, savedAt: now, savedBy: by, note: 'Created', changed: [], before: {} }] }
}
