import { execFileSync, spawn } from 'child_process'
import { existsSync, readdirSync, readFileSync } from 'fs'
import { basename, join, relative, sep } from 'path'
import type { Counts, Drift, ProjectConfig, SectionConfig, Snapshot, Surface } from '../shared/types'
import { KINDS } from '../shared/types'
import { SKIP_DIRS, audienceFor } from './detect'
import { postgresHosts, techFor } from './tech'
import { isUnit } from './coverage'
import { createReadContext, under } from './extensions/code'
import { runReadExtensions } from './extensions'
export { countTests, guessKind, kindOf, ruleFor } from './extensions/testing'

// A static parse of a project's repo, following its configuration: reads one commit's code, works out
// what each section is, and runs the extensions that go with a read (Code, Testing and its frameworks),
// which add their data to the sections. No tests are run. (In a Snapshot the sections are called
// "surfaces": the boxes the map draws.)

// Bumped when a read would come out differently for the same commit, so the watcher reads again.
export const SCAN_VERSION = 8

// Config files a read keeps beside the source: aliases, packages, and what tells a section's stack.
// Also what Pages reads: Razor Pages and Blazor components, controllers and the sitemap.
const PAGE_FILE = /\.(cshtml|razor)$|(Controller|Program|Startup)\.cs$|^sitemap\.xml$/
const CONFIG_FILE = /^(tsconfig\.json|package\.json|wrangler\.(toml|json|jsonc)|serverless\.ya?ml|template\.ya?ml|\.env\.(example|sample|template))$/
const posixBase = (p: string): string => p.slice(p.lastIndexOf('/') + 1)

const TEST_FILE = /\.(test|spec)\.[cm]?[jt]sx?$/
const posix = (p: string): string => p.split(sep).join('/')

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
    } else if (all && (isUnit(e.name) || CONFIG_FILE.test(e.name) || PAGE_FILE.test(e.name))) {
      all.push(posix(relative(root, join(dir, e.name))))
    }
  }
}

// Where the test files come from: the folder on disk, or one commit read from git's objects.
export interface Source {
  files: string[] // test files, repo-relative with forward slashes
  others: string[] // source files, tsconfig.json and package.json: what coverage needs
  read(path: string): string
  paths?: string[] // every file at the commit (not only those read), for rules that go by path alone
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
  const others = kept.filter((p) => !TEST_FILE.test(p) && (isUnit(p) || CONFIG_FILE.test(posixBase(p)) || PAGE_FILE.test(posixBase(p))))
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
  return { files, others, paths: kept, read: (p) => cache.get(oid.get(p) ?? '') ?? '', branch, sha, via, blobs, added: wanted.length }
}

function git(repo: string, args: string[]): string | undefined {
  try {
    return execFileSync('git', args, { cwd: repo, encoding: 'utf8' }).trim()
  } catch {
    return undefined
  }
}

export function scanProject(config: ProjectConfig, source?: Source): Snapshot {
  // One repo per project for now: the first. Sections and rules with another repo are left for later.
  const main = config.repos[0]
  if (!main) throw new Error('The project has no repo.')
  const repo = main.path
  if (!source && !existsSync(repo)) throw new Error(`${repo} doesn't exist`)
  const inMain = <T extends { repo?: string }>(x: T): boolean => !x.repo || x.repo === main.id
  const sections = config.sections.filter((s) => s.enabled && inMain(s))
  const src = source ?? folderSource(repo)

  // Smaller sections that are off the map but sit inside one that's on it, so a section can show what's inside it.
  const children = config.sections
    .filter((c) => !c.enabled && inMain(c))
    .map((c) => ({ config: c, parent: parentOf(c, sections) }))
    .filter((c): c is { config: SectionConfig; parent: SectionConfig } => !!c.parent)

  const ctx = createReadContext({ config, sections, children, kindRules: config.kindRules.filter(inMain), source: src })
  const out = runReadExtensions(ctx)

  const toSurface = (c: SectionConfig): Surface => ({
    id: c.id,
    name: c.name,
    layer: c.layer,
    audience: c.audience ?? (c.layer === 'public' ? audienceFor(c.name) : undefined),
    group: c.group,
    blurb: c.blurb,
    path: c.paths?.[0] ?? c.imports?.join(', '),
    ext: out.nodes[c.id] ?? {}
  })
  const surfaces = new Map<string, Surface>()
  for (const c of sections) surfaces.set(c.id, toSurface(c))
  if (out.nodes._other) surfaces.set('_other', { id: '_other', name: 'Everything else', layer: 'tooling', ext: out.nodes._other })
  const kids = children.map((ch) => ({ ...ch, surface: toSurface(ch.config) }))

  // What each section is: the configuration's choice; the read's guess is kept beside it to offer.
  const hosts = postgresHosts(src.others, ctx.read)
  for (const c of sections) {
    const s = surfaces.get(c.id)!
    if (c.tech) s.tech = c.tech
    const t = techFor(c, src.others, ctx.read, hosts)
    if (t) s.techGuess = t
  }
  for (const ch of kids) {
    const t = techFor(ch.config, src.others, ctx.read, hosts)
    if (t) ch.surface.techGuess = t
  }
  // A section reached through an alias (Orchestrator API routes is @/app/api) is part of the app whose
  // folder that alias points into: it takes that app's stack, and "API routes" when it's an api folder.
  for (const c of sections) {
    const s = surfaces.get(c.id)!
    if (s.techGuess || c.paths?.length || !c.imports?.length) continue
    const dir = c.imports.map((i) => ctx.index.dirFor(i)).find(Boolean)
    const host = dir && sections.find((o) => o.id !== c.id && o.paths?.some((p) => under(dir + '/', p.replace(/\/$/, ''))))
    const parent = host && surfaces.get(host.id)?.techGuess
    if (parent) s.techGuess = { type: /(^|\/)api(\/|$)/.test(dir!) ? 'API routes' : parent.type, stack: [...parent.stack] }
  }

  const list = [...surfaces.values()]
  const ids = new Set(list.map((s) => s.id))
  const childMap: Record<string, Surface[]> = {}
  for (const ch of kids) (childMap[ch.parent.id] ??= []).push(ch.surface)
  const drawn = config.edges.filter((e) => ids.has(e.from) && ids.has(e.to))
  return {
    project: config.id,
    repo: config.name || basename(repo),
    repoPath: repo,
    branch: src.branch,
    commit: src.sha?.slice(0, 7),
    sha: src.sha,
    via: src.via,
    version: SCAN_VERSION,
    takenAt: Date.now(),
    surfaces: list,
    children: childMap,
    edges: [...drawn, ...out.edges],
    ext: out.ext,
    findings: out.findings
  }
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

// Drift: how each surface's test counts moved since the previous snapshot of the same repo.
export function drift(prev: Snapshot | null, next: Snapshot): Drift | null {
  if (!prev || prev.repoPath !== next.repoPath) return null
  const before = new Map(prev.surfaces.map((s) => [s.id, s.ext?.testing?.counts ?? {}]))
  const out: Drift = {}
  for (const s of next.surfaces) {
    const old: Counts = before.get(s.id) ?? {}
    const d: Counts = {}
    for (const k of KINDS) {
      const delta = (s.ext?.testing?.counts[k] ?? 0) - (old[k] ?? 0)
      if (delta) d[k] = delta
    }
    if (Object.keys(d).length) out[s.id] = d
  }
  return out
}
