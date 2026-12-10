import { execFileSync } from 'child_process'
import { existsSync, readdirSync, readFileSync } from 'fs'
import { basename, join, relative, sep } from 'path'
import type { Counts, Drift, Kind, LayerId, Snapshot, Surface } from '../shared/types'
import { KINDS } from '../shared/types'

// A static parse of a repo: finds test files, works out their kind from the path, counts the tests
// in each, and groups them into surfaces. No tests are run.
//
// Surfaces come from .floodlight.json in the repo root when there is one:
//   { "surfaces": [{ "id": "api", "name": "API routes", "layer": "interfaces", "paths": ["apps/web/app/api"] }],
//     "edges": [{ "from": "dashboard", "to": "api" }] }
// Without it, each folder under apps/ and packages/ becomes a surface (or each top-level folder).

const SKIP = new Set(['node_modules', '.git', 'dist', 'out', 'build', '.next', '.turbo', 'coverage', '.vercel'])
const TEST_FILE = /\.(test|spec)\.[cm]?[jt]sx?$/
const TEST_CALL = /^\s*(?:it|test)(?:\.(?:only|skip|each\([^)]*\)))?\s*\(/gm

interface SurfaceConfig {
  id: string
  name: string
  layer: LayerId
  group?: string
  paths: string[]
}
interface RepoConfig {
  surfaces?: SurfaceConfig[]
  edges?: Snapshot['edges']
}

export function kindOf(path: string): Kind {
  const p = path.split(sep).join('/').toLowerCase()
  if (/(^|\/)regression\//.test(p)) return 'regression'
  if (/(^|\/)e2e\//.test(p)) return 'e2e'
  if (/(^|\/)smoke\//.test(p) || /\.spec\.[cm]?[jt]sx?$/.test(p)) return 'smoke'
  if (/(^|\/)(scripts|tools|tooling|\.claude|\.github)\//.test(p)) return 'tooling'
  return 'unit'
}

export function countTests(source: string): number {
  return Math.max(1, (source.match(TEST_CALL) ?? []).length)
}

function walk(dir: string, root: string, out: string[]): void {
  let entries
  try {
    entries = readdirSync(dir, { withFileTypes: true })
  } catch {
    return
  }
  for (const e of entries) {
    if (e.isDirectory()) {
      if (!SKIP.has(e.name)) walk(join(dir, e.name), root, out)
    } else if (TEST_FILE.test(e.name)) {
      out.push(relative(root, join(dir, e.name)))
    }
  }
}

function git(repo: string, args: string[]): string | undefined {
  try {
    return execFileSync('git', args, { cwd: repo, encoding: 'utf8' }).trim()
  } catch {
    return undefined
  }
}

function defaultSurfaces(repo: string): SurfaceConfig[] {
  const found: SurfaceConfig[] = []
  for (const [parent, layer] of [['apps', 'public'], ['packages', 'shared']] as const) {
    const dir = join(repo, parent)
    if (!existsSync(dir)) continue
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (e.isDirectory()) found.push({ id: `${parent}/${e.name}`, name: e.name, layer, paths: [`${parent}/${e.name}`] })
    }
  }
  if (found.length) return found
  return readdirSync(repo, { withFileTypes: true })
    .filter((e) => e.isDirectory() && !SKIP.has(e.name) && !e.name.startsWith('.'))
    .map((e) => ({ id: e.name, name: e.name, layer: 'internal' as LayerId, paths: [e.name] }))
}

export function scanRepo(repo: string): Snapshot {
  if (!existsSync(repo)) throw new Error(`${repo} doesn't exist`)
  const cfgFile = join(repo, '.floodlight.json')
  const cfg: RepoConfig = existsSync(cfgFile) ? JSON.parse(readFileSync(cfgFile, 'utf8')) : {}
  const configs = cfg.surfaces?.length ? cfg.surfaces : defaultSurfaces(repo)

  const files: string[] = []
  walk(repo, repo, files)

  const surfaces = new Map<string, Surface>()
  const other: Surface = { id: '_other', name: 'Everything else', layer: 'tooling', tests: {}, files: {} }
  for (const c of configs) surfaces.set(c.id, { id: c.id, name: c.name, layer: c.layer, group: c.group, path: c.paths[0], tests: {}, files: {}, specs: [] })

  for (const f of files) {
    const posix = f.split(sep).join('/')
    // Longest matching path wins, so apps/web/app/api beats apps/web.
    let best: SurfaceConfig | undefined
    let bestLen = -1
    for (const c of configs) {
      for (const p of c.paths) {
        const prefix = p.replace(/\/$/, '')
        if ((posix === prefix || posix.startsWith(prefix + '/')) && prefix.length > bestLen) {
          best = c
          bestLen = prefix.length
        }
      }
    }
    const s = best ? surfaces.get(best.id)! : other
    const kind = kindOf(posix)
    let n = 1
    try {
      n = countTests(readFileSync(join(repo, f), 'utf8'))
    } catch {
      /* unreadable: count the file as one test */
    }
    s.tests[kind] = (s.tests[kind] ?? 0) + n
    s.files![kind] = (s.files![kind] ?? 0) + 1
    if (kind !== 'unit') s.specs?.push({ path: posix, kind, tests: n })
  }
  if (Object.keys(other.tests).length) surfaces.set(other.id, other)

  return {
    repo: basename(repo),
    repoPath: repo,
    branch: git(repo, ['rev-parse', '--abbrev-ref', 'HEAD']),
    commit: git(repo, ['rev-parse', '--short', 'HEAD']),
    takenAt: Date.now(),
    surfaces: [...surfaces.values()],
    edges: cfg.edges ?? [],
    gaps: [...surfaces.values()].filter((s) => Object.keys(s.tests).length === 0).map((s) => ({ text: `${s.name} has no tests`, missing: 1, of: 1 }))
  }
}

// Drift: how each surface's test counts moved since the previous snapshot of the same repo.
export function drift(prev: Snapshot | null, next: Snapshot): Drift | null {
  if (!prev || prev.repoPath !== next.repoPath) return null
  const before = new Map(prev.surfaces.map((s) => [s.id, s.tests]))
  const out: Drift = {}
  for (const s of next.surfaces) {
    const old: Counts = before.get(s.id) ?? {}
    const d: Counts = {}
    for (const k of KINDS) {
      const delta = (s.tests[k] ?? 0) - (old[k] ?? 0)
      if (delta) d[k] = delta
    }
    if (Object.keys(d).length) out[s.id] = d
  }
  return out
}
