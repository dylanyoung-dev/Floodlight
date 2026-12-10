import { execFileSync } from 'child_process'
import { existsSync, readdirSync, readFileSync } from 'fs'
import { basename, join, relative, sep } from 'path'
import type { Counts, Drift, Kind, KindRule, RepoConfig, Snapshot, Surface, SurfaceConfig } from '../shared/types'
import { KINDS } from '../shared/types'
import { SKIP_DIRS } from './detect'

// A static parse of a repo, following its setup (RepoConfig): finds test files, works out each one's
// kind, counts the tests in it, and adds them to surfaces. No tests are run.

const TEST_FILE = /\.(test|spec)\.[cm]?[jt]sx?$/
const TEST_CALL = /^\s*(?:it|test)(?:\.(?:only|skip|each\([^)]*\)))?\s*\(/gm

const posix = (p: string): string => p.split(sep).join('/')
const under = (file: string, dir: string): boolean => {
  const d = dir.replace(/\/$/, '')
  return d === '.' || file === d || file.startsWith(d + '/')
}

// Folder-name guess, for files no kind rule covers.
export function guessKind(path: string): Kind {
  const p = posix(path).toLowerCase()
  if (/(^|\/)regression\//.test(p)) return 'regression'
  if (/(^|\/)(harness|helpers|scripts|tools|tooling|\.claude|\.github)\//.test(p)) return 'tooling'
  if (/(^|\/)e2e\/specs?\//.test(p) || /(^|\/)smoke\//.test(p)) return 'smoke'
  if (/\.spec\.[cm]?[jt]sx?$/.test(p)) return /(^|\/)e2e\//.test(p) ? 'e2e' : 'smoke'
  return 'unit'
}

// Longest matching rule wins.
export function ruleFor(path: string, rules: KindRule[]): KindRule | undefined {
  let best: KindRule | undefined
  for (const r of rules) if (under(path, r.path) && (!best || r.path.length > best.path.length)) best = r
  return best
}

export function kindOf(path: string, rules: KindRule[] = []): Kind {
  return ruleFor(posix(path), rules)?.kind ?? guessKind(path)
}

export function countTests(source: string): number {
  return Math.max(1, (source.match(TEST_CALL) ?? []).length)
}

const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
// A string literal naming the module or one of its subpaths: '@clerk/nextjs', "stripe", 'ai/rsc'.
const importPattern = (mods: string[]): RegExp => new RegExp(`['"\`](?:${mods.map(escape).join('|')})(?:/[^'"\`]*)?['"\`]`)
const mockPattern = (mods: string[]): RegExp => new RegExp(`\\b(?:vi|jest)\\.(?:mock|doMock)\\(\\s*['"\`](?:${mods.map(escape).join('|')})(?:/[^'"\`]*)?['"\`]`)

function walk(dir: string, root: string, out: string[]): void {
  let entries
  try {
    entries = readdirSync(dir, { withFileTypes: true })
  } catch {
    return
  }
  // A nested checkout (a git worktree such as .claude/worktrees/x, or a submodule) is a copy of
  // code, not more of this repo: counting it would double the tests.
  if (dir !== root && entries.some((e) => e.name === '.git')) return
  for (const e of entries) {
    if (e.isDirectory()) {
      if (!SKIP_DIRS.has(e.name)) walk(join(dir, e.name), root, out)
    } else if (TEST_FILE.test(e.name)) {
      out.push(posix(relative(root, join(dir, e.name))))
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

function pathSurfaceFor(file: string, configs: SurfaceConfig[]): SurfaceConfig | undefined {
  let best: SurfaceConfig | undefined
  let len = -1
  for (const c of configs) {
    for (const p of c.paths ?? []) {
      const prefix = p.replace(/\/$/, '')
      if (under(file, prefix) && prefix.length > len) {
        best = c
        len = prefix.length
      }
    }
  }
  return best
}

const bump = (c: Counts, k: Kind, n: number): void => {
  c[k] = (c[k] ?? 0) + n
}

export function scanRepo(repo: string, config: RepoConfig): Snapshot {
  if (!existsSync(repo)) throw new Error(`${repo} doesn't exist`)
  const files: string[] = []
  walk(repo, repo, files)

  const surfaces = new Map<string, Surface>()
  for (const c of config.surfaces) surfaces.set(c.id, { id: c.id, name: c.name, layer: c.layer, group: c.group, path: c.paths?.[0] ?? c.imports?.join(', '), tests: {}, files: {}, specs: [] })
  const other: Surface = { id: '_other', name: 'Everything else', layer: 'tooling', tests: {}, files: {}, specs: [] }
  const importers = config.surfaces
    .filter((c) => c.imports?.length)
    .map((c) => ({ id: c.id, uses: importPattern(c.imports!), mocks: mockPattern(c.imports!) }))

  for (const f of files) {
    let source = ''
    try {
      source = readFileSync(join(repo, f), 'utf8')
    } catch {
      /* unreadable: count the file as one test */
    }
    const n = countTests(source)
    const rule = ruleFor(f, config.kindRules)
    const kind = rule?.kind ?? guessKind(f)

    // The file's own surface: the rule's, else its folder's.
    const ownId = rule?.surface ?? pathSurfaceFor(f, config.surfaces)?.id
    const own = (ownId && surfaces.get(ownId)) || other
    bump(own.tests, kind, n)
    bump(own.files!, kind, 1)
    if (kind !== 'unit') own.specs!.push({ path: f, kind, tests: n })

    // Surfaces it reaches through imports.
    for (const imp of importers) {
      if (imp.id === own.id || !imp.uses.test(source)) continue
      const s = surfaces.get(imp.id)!
      bump(s.tests, kind, n)
      bump(s.files!, kind, 1)
      s.reach ??= {}
      if (imp.mocks.test(source)) s.reach.mocked = (s.reach.mocked ?? 0) + 1
      else s.reach.real = (s.reach.real ?? 0) + 1
    }
  }
  if (Object.keys(other.tests).length) surfaces.set(other.id, other)

  const list = [...surfaces.values()]
  const ids = new Set(list.map((s) => s.id))
  return {
    repo: basename(repo),
    repoPath: repo,
    branch: git(repo, ['rev-parse', '--abbrev-ref', 'HEAD']),
    commit: git(repo, ['rev-parse', '--short', 'HEAD']),
    takenAt: Date.now(),
    surfaces: list,
    edges: config.edges.filter((e) => ids.has(e.from) && ids.has(e.to)),
    gaps: list.filter((s) => Object.keys(s.tests).length === 0).map((s) => ({ text: `${s.name} has no tests`, missing: 1, of: 1 }))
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
