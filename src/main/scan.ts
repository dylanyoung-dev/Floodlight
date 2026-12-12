import { execFileSync, spawn } from 'child_process'
import { existsSync, readdirSync, readFileSync } from 'fs'
import { basename, join, relative, sep } from 'path'
import type { Counts, Drift, Edge, Kind, KindRule, ProjectConfig, SectionConfig, Snapshot, Surface, TestCase } from '../shared/types'
import { KINDS } from '../shared/types'
import { SKIP_DIRS, audienceFor } from './detect'
import { findTests } from './testnames'
import { postgresHosts, techFor } from './tech'
import { buildIndex, isUnit, testedUnits, type CodeIndex } from './coverage'

// A static parse of a project's repo, following its configuration: finds test files, works out each
// one's kind, counts the tests in it, and adds them to the project's sections. No tests are run.
// (In a Snapshot the sections are called "surfaces": the boxes the map draws.)

// Bumped when a read would come out differently for the same commit, so the watcher reads again.
export const SCAN_VERSION = 5

// Config files a read keeps beside the source: aliases, packages, and what tells a section's stack.
const CONFIG_FILE = /^(tsconfig\.json|package\.json|wrangler\.(toml|json|jsonc)|serverless\.ya?ml|template\.ya?ml|\.env\.(example|sample|template))$/
const posixBase = (p: string): string => p.slice(p.lastIndexOf('/') + 1)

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

// Test files into out; every other file into all, for coverage.
function walk(dir: string, root: string, out: string[], all?: string[]): void {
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
      if (!SKIP_DIRS.has(e.name)) walk(join(dir, e.name), root, out, all)
    } else if (TEST_FILE.test(e.name)) {
      out.push(posix(relative(root, join(dir, e.name))))
    } else if (all && (isUnit(e.name) || CONFIG_FILE.test(e.name))) {
      all.push(posix(relative(root, join(dir, e.name))))
    }
  }
}

// Where the test files come from: the folder on disk, or one commit read from git's objects.
export interface Source {
  files: string[] // test files, repo-relative with forward slashes
  others: string[] // source files, tsconfig.json and package.json: what coverage needs
  read(path: string): string
  branch?: string
  sha?: string // the full commit, when reading one
  via: 'remote' | 'local' | 'folder' | 'none'
}

// No code: a repo that isn't cloned on this device. The map still shows its structure, with no counts.
export const emptySource = (): Source => ({ files: [], others: [], read: () => '', via: 'none' })

// The working copy: whatever is on disk, uncommitted edits included.
export function folderSource(repo: string): Source {
  const files: string[] = []
  const others: string[] = []
  walk(repo, repo, files, others)
  return {
    files,
    others,
    read: (p) => readFileSync(join(repo, p), 'utf8'),
    branch: git(repo, ['rev-parse', '--abbrev-ref', 'HEAD']),
    sha: git(repo, ['rev-parse', 'HEAD']),
    via: 'folder'
  }
}

// One commit, read from git's objects: the checkout, uncommitted edits and the branch checked out
// don't matter. The commit has to be in the repo already (see watch.ts, which fetches it).
// Runs git without blocking the main process: stdin in, stdout back as one buffer.
function gitAsync(repo: string, args: string[], input?: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const child = spawn('git', args, { cwd: repo, windowsHide: true })
    const chunks: Buffer[] = []
    let err = ''
    child.stdout.on('data', (c: Buffer) => chunks.push(c))
    child.stderr.on('data', (c: Buffer) => (err += c.toString()))
    child.on('error', reject)
    child.on('close', (code) => (code === 0 ? resolve(Buffer.concat(chunks)) : reject(new Error(err.trim() || `git ${args[0]} failed`))))
    child.stdin.end(input ?? '')
  })
}

// cache: file texts by blob id from earlier reads. Only blobs missing from it are read from git, and
// they're added to it; blobs (the ids this commit uses) and added say what to keep and whether to save.
export async function commitSource(
  repo: string,
  sha: string,
  branch: string | undefined,
  via: 'remote' | 'local',
  cache: Map<string, string> = new Map()
): Promise<Source & { blobs: Set<string>; added: number }> {
  // "<mode> blob <oid>\t<path>" per file: the oids let cat-file skip looking each path up.
  const listing = (await gitAsync(repo, ['ls-tree', '-r', '-z', sha])).toString('utf8')
  const oid = new Map<string, string>()
  for (const entry of listing.split('\0')) {
    const tab = entry.indexOf('\t')
    if (tab < 0) continue
    const [, type, id] = entry.slice(0, tab).split(' ')
    if (type === 'blob') oid.set(entry.slice(tab + 1), id)
  }
  const kept = [...oid.keys()].filter((p) => !p.split('/').slice(0, -1).some((d) => SKIP_DIRS.has(d)))
  const files = kept.filter((p) => TEST_FILE.test(p))
  const others = kept.filter((p) => !TEST_FILE.test(p) && (isUnit(p) || CONFIG_FILE.test(posixBase(p))))
  const needed = [...files, ...others]
  const blobs = new Set(needed.map((p) => oid.get(p)!))
  const wanted = [...new Set(needed.map((p) => oid.get(p)!))].filter((id) => !cache.has(id))
  // Every file in one `git cat-file --batch`: "<oid> blob <size>\n<content>\n" per file.
  const out = wanted.length ? await gitAsync(repo, ['cat-file', '--batch', '--buffer'], wanted.join('\n') + '\n') : Buffer.alloc(0)
  let at = 0
  for (const id of wanted) {
    const nl = out.indexOf(10, at)
    if (nl < 0) break
    const head = out.subarray(at, nl).toString('utf8').split(' ')
    if (head[1] !== 'blob') {
      at = nl + 1 // "<name> missing"
      continue
    }
    const size = Number(head[2])
    cache.set(id, out.subarray(nl + 1, nl + 1 + size).toString('utf8'))
    at = nl + 1 + size + 1
  }
  return { files, others, read: (p) => cache.get(oid.get(p) ?? '') ?? '', branch, sha, via, blobs, added: wanted.length }
}

function git(repo: string, args: string[]): string | undefined {
  try {
    return execFileSync('git', args, { cwd: repo, encoding: 'utf8' }).trim()
  } catch {
    return undefined
  }
}

function pathSectionFor(file: string, configs: SectionConfig[]): SectionConfig | undefined {
  let best: SectionConfig | undefined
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

export function scanProject(config: ProjectConfig, source?: Source): Snapshot {
  // One repo per project for now: the first. Sections and rules with another repo are left for later.
  const main = config.repos[0]
  if (!main) throw new Error('The project has no repo.')
  const repo = main.path
  if (!source && !existsSync(repo)) throw new Error(`${repo} doesn't exist`)
  const inMain = <T extends { repo?: string }>(x: T): boolean => !x.repo || x.repo === main.id
  const sections = config.sections.filter((s) => s.enabled && inMain(s))
  const kindRules = config.kindRules.filter(inMain)
  const src = source ?? folderSource(repo)
  const files = src.files

  const toSurface = (c: SectionConfig): Surface => ({ id: c.id, name: c.name, layer: c.layer, audience: c.audience ?? (c.layer === 'public' ? audienceFor(c.name) : undefined), group: c.group, blurb: c.blurb, path: c.paths?.[0] ?? c.imports?.join(', '), tests: {}, files: {}, specs: [] })
  const surfaces = new Map<string, Surface>()
  for (const c of sections) surfaces.set(c.id, toSurface(c))

  // Smaller sections that are off the map but sit inside one that's on it: counted on their own (a file
  // can count toward a child and its parent) so a section can show what's inside it.
  const children = config.sections
    .filter((c) => !c.enabled && inMain(c))
    .map((c) => ({ config: c, parent: parentOf(c, sections), surface: toSurface(c) }))
    .filter((c): c is typeof c & { parent: SectionConfig } => !!c.parent)
  const childImporters = children.filter((c) => c.config.imports?.length).map((c) => ({ c, uses: importPattern(c.config.imports!) }))
  // Lines Floodlight draws itself: which sections' tests use which datastore, for real or mocked.
  const reachByPair = new Map<string, { real: number; mocked: number }>()
  const other: Surface = { id: '_other', name: 'Everything else', layer: 'tooling', tests: {}, files: {}, specs: [] }
  const importers = sections
    .filter((c) => c.imports?.length)
    .map((c) => ({ id: c.id, uses: importPattern(c.imports!), mocks: mockPattern(c.imports!) }))

  const testSources: { path: string; source: string }[] = []
  const cases: TestCase[] = []
  for (const f of files) {
    let source = ''
    try {
      source = src.read(f)
    } catch {
      /* unreadable: count the file as one test */
    }
    testSources.push({ path: f, source })
    const n = countTests(source)
    const rule = ruleFor(f, kindRules)
    const kind = rule?.kind ?? guessKind(f)

    // The file's own section: the rule's, else its folder's.
    const ownId = rule?.section ?? pathSectionFor(f, sections)?.id
    const own = (ownId && surfaces.get(ownId)) || other
    bump(own.tests, kind, n)
    bump(own.files!, kind, 1)
    if (kind !== 'unit') own.specs!.push({ path: f, kind, tests: n })
    for (const t of findTests(source)) {
      cases.push({ name: t.name, ...(t.suite.length ? { suite: t.suite.join(' › ') } : {}), file: f, line: t.line, kind, section: own.id, ...(t.skip ? { skip: true } : {}) })
    }

    // Sections it reaches through imports.
    for (const imp of importers) {
      if (imp.id === own.id || !imp.uses.test(source)) continue
      const s = surfaces.get(imp.id)!
      bump(s.tests, kind, n)
      bump(s.files!, kind, 1)
      s.reach ??= {}
      const mocked = imp.mocks.test(source)
      if (mocked) s.reach.mocked = (s.reach.mocked ?? 0) + 1
      else s.reach.real = (s.reach.real ?? 0) + 1
      if (s.layer === 'data' && own !== other) {
        const key = `${own.id}>${s.id}`
        const r = reachByPair.get(key) ?? { real: 0, mocked: 0 }
        r[mocked ? 'mocked' : 'real']++
        reachByPair.set(key, r)
      }
    }

    // What's inside: children by folder, then by import.
    for (const ch of children) {
      if (!ch.config.paths?.some((p) => under(f, p))) continue
      bump(ch.surface.tests, kind, n)
      bump(ch.surface.files!, kind, 1)
    }
    for (const { c, uses } of childImporters) {
      if (!uses.test(source)) continue
      bump(c.surface.tests, kind, n)
      bump(c.surface.files!, kind, 1)
    }
  }
  if (Object.keys(other.tests).length) surfaces.set(other.id, other)

  // Potential coverage: each section's source files, and how many a test reaches.
  const safeRead = (p: string): string => {
    try {
      return src.read(p)
    } catch {
      return ''
    }
  }
  const index = buildIndex(src.others, safeRead)
  const tested = testedUnits(index, testSources)
  const owners = sections.map((c) => ({ c, dirs: dirsOf(c, index) }))
  const owned = new Map<string, string[]>() // section id → its source files, deepest folder wins
  for (const u of index.units) {
    let best: string | undefined
    let len = -1
    for (const o of owners) for (const d of o.dirs) if (under(u, d) && d.length > len) ((best = o.c.id), (len = d.length))
    if (best) (owned.get(best) ?? owned.set(best, []).get(best)!).push(u)
  }
  const users = (c: SectionConfig): string[] => {
    const uses = importPattern(c.imports!)
    return [...index.units].filter((u) => uses.test(safeRead(u)))
  }
  const setCoverage = (s: Surface, units: string[]): void => {
    if (!units.length) return
    const untested = units.filter((u) => !tested.has(u)).sort()
    s.coverage = { files: units.length, tested: units.length - untested.length, untested: untested.slice(0, 40) }
  }
  const hosts = postgresHosts(src.others, safeRead)
  // What each section is: the configuration's choice; the read's guess is kept beside it to offer.
  for (const c of sections) {
    const s = surfaces.get(c.id)!
    if (c.tech) s.tech = c.tech
    const t = techFor(c, src.others, safeRead, hosts)
    if (t) s.techGuess = t
  }
  for (const ch of children) {
    const t = techFor(ch.config, src.others, safeRead, hosts)
    if (t) ch.surface.techGuess = t
  }
  // A section reached through an alias (Orchestrator API routes is @/app/api) is part of the app whose
  // folder that alias points into: it takes that app's stack, and "API routes" when it's an api folder.
  for (const c of sections) {
    const s = surfaces.get(c.id)!
    if (s.techGuess || c.paths?.length || !c.imports?.length) continue
    const dir = c.imports.map((i) => index.dirFor(i)).find(Boolean)
    const host = dir && sections.find((o) => o.id !== c.id && o.paths?.some((p) => under(dir + '/', p.replace(/\/$/, ''))))
    const parent = host && surfaces.get(host.id)?.techGuess
    if (parent) s.techGuess = { type: /(^|\/)api(\/|$)/.test(dir!) ? 'API routes' : parent.type, stack: [...parent.stack] }
  }
  for (const o of owners) {
    const s = surfaces.get(o.c.id)!
    // A datastore or outside service has no folder: its files are the ones that use it.
    setCoverage(s, o.dirs.length ? (owned.get(o.c.id) ?? []) : o.c.imports?.length ? users(o.c) : [])
  }
  for (const ch of children) {
    const dirs = dirsOf(ch.config, index)
    setCoverage(ch.surface, dirs.length ? [...index.units].filter((u) => dirs.some((d) => under(u, d))) : ch.config.imports?.length ? users(ch.config) : [])
  }

  const list = [...surfaces.values()]
  const ids = new Set(list.map((s) => s.id))
  const childMap: Record<string, Surface[]> = {}
  for (const ch of children) (childMap[ch.parent.id] ??= []).push(ch.surface)
  const drawn = config.edges.filter((e) => ids.has(e.from) && ids.has(e.to))
  const edges = [...drawn, ...autoEdges(reachByPair, drawn)]
  return {
    project: config.id,
    repo: config.name || basename(repo),
    repoPath: repo,
    branch: src.branch,
    commit: src.sha?.slice(0, 7),
    sha: src.sha,
    via: src.via,
    version: SCAN_VERSION,
    tests: cases,
    takenAt: Date.now(),
    surfaces: list,
    children: childMap,
    edges,
    gaps: list.filter((s) => Object.keys(s.tests).length === 0).map((s) => ({ text: `${s.name} has no tests`, missing: 1, of: 1 }))
  }
}

// The folders a section's source files live in: its own, or where its imports point (an alias such as
// @/app/api, or a workspace package). Empty for a datastore or outside service.
function dirsOf(c: SectionConfig, index: CodeIndex): string[] {
  return [...(c.paths ?? []).map((p) => p.replace(/\/$/, '')), ...(c.imports ?? []).map((i) => index.dirFor(i)).filter((d): d is string => !!d)]
}

// The section on the map a smaller one sits inside: the one whose folder holds its folder, or whose
// import its import extends (@/app/api holds @/app/api/users). The deepest wins.
export function parentOf(child: SectionConfig, onMap: SectionConfig[]): SectionConfig | undefined {
  let best: SectionConfig | undefined
  let len = -1
  for (const p of onMap) {
    if (p.id === child.id) continue
    for (const cp of child.paths ?? []) for (const pp of p.paths ?? []) if (cp !== pp && under(cp, pp) && pp.length > len) ((best = p), (len = pp.length))
    for (const ci of child.imports ?? []) for (const pi of p.imports ?? []) if (ci.startsWith(pi + '/') && pi.length > len) ((best = p), (len = pi.length))
  }
  return best
}

// Keeps the lines that matter: for each datastore, the sections behind at least 3 test files and 10%
// of its use. Lines the person drew between the same two sections win.
function autoEdges(pairs: Map<string, { real: number; mocked: number }>, drawn: Edge[]): Edge[] {
  const totals = new Map<string, number>()
  for (const [key, r] of pairs) totals.set(key.split('>')[1], (totals.get(key.split('>')[1]) ?? 0) + r.real + r.mocked)
  const out: Edge[] = []
  for (const [key, r] of pairs) {
    const [from, to] = key.split('>')
    const n = r.real + r.mocked
    if (n < 3 || n < 0.1 * (totals.get(to) ?? 0) || drawn.some((e) => e.from === from && e.to === to)) continue
    const label = r.mocked && r.real ? `mocked ${r.mocked} · real ${r.real}` : r.real ? `real · ${r.real} files` : `mocked · ${r.mocked} files`
    out.push({ from, to, label, auto: true, real: r.real, mockedFiles: r.mocked, mocked: r.mocked > r.real })
  }
  return out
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
