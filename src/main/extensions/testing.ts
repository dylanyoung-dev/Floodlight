import type { Counts, Edge, Kind, KindRule, TestCase } from '../../shared/types'
import { extensionMeta, type ExtensionMeta, type Finding, type TestFramework, type TestingData, type TestingNode } from '../../shared/extensions'
import { testedUnits } from '../coverage'
import { findTests } from '../testnames'
import { importPattern, mockPattern, under } from './code'
import type { ExtensionResult, ReadContext } from './types'

// Testing (required): the base every test framework adds to. A framework only says which test files are
// its; Testing works out each file's kind, counts its tests, adds them to the sections it belongs to and
// reaches, works out coverage, draws the lines from what tests use, and lists the sections without tests.

// A test framework that plugs into Testing (Playwright, Vitest/Jest).
export interface TestFrameworkPlugin {
  meta: ExtensionMeta & { id: TestFramework }
  claims(file: string, source: string, ctx: ReadContext): boolean // first one to claim a file has it
}

// ---- a test file's kind and count ----

const posix = (p: string): string => p.replace(/\\/g, '/')
const TEST_CALL = /^\s*(?:it|test)(?:\.(?:only|skip|each\([^)]*\)))?\s*\(/gm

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

const bump = (c: Counts, k: Kind, n: number): void => {
  c[k] = (c[k] ?? 0) + n
}
const empty = (): TestingNode => ({ counts: {}, files: {}, specs: [] })

export function runTesting(ctx: ReadContext, frameworks: TestFrameworkPlugin[]): ExtensionResult<TestingNode, TestingData> {
  const nodes: Record<string, TestingNode> = {}
  const node = (id: string): TestingNode => (nodes[id] ??= empty())
  for (const c of ctx.sections) node(c.id)
  for (const ch of ctx.children) node(ch.config.id)
  const layerOf = new Map(ctx.sections.map((c) => [c.id, c.layer]))

  const importers = ctx.sections.filter((c) => c.imports?.length).map((c) => ({ id: c.id, uses: importPattern(c.imports!), mocks: mockPattern(c.imports!) }))
  const childImporters = ctx.children.filter((c) => c.config.imports?.length).map((c) => ({ id: c.config.id, uses: importPattern(c.config.imports!) }))
  // Lines Testing draws itself: which sections' tests use which datastore, for real or mocked.
  const reachByPair = new Map<string, { real: number; mocked: number }>()
  const testSources: { path: string; source: string }[] = []
  const cases: TestCase[] = []
  const perFramework = new Map<TestFramework, { files: number; tests: number }>()

  for (const f of ctx.source.files) {
    const source = ctx.read(f) // unreadable: '' counts as one test
    const fw = frameworks.find((x) => x.claims(f, source, ctx))
    if (!fw) continue // no framework that's on claims it
    testSources.push({ path: f, source })
    const n = countTests(source)
    const rule = ruleFor(f, ctx.kindRules)
    const kind = rule?.kind ?? guessKind(f)
    const add = (t: TestingNode): void => {
      bump(t.counts, kind, n)
      bump(t.files, kind, 1)
      bump(((t.by ??= {})[fw.meta.id] ??= {}), kind, n)
    }
    const stat = perFramework.get(fw.meta.id) ?? { files: 0, tests: 0 }
    perFramework.set(fw.meta.id, { files: stat.files + 1, tests: stat.tests + n })

    // The file's own section: the rule's, else its folder's; else "Everything else".
    const named = rule?.section ?? ctx.ownerOf(f)
    const ownId = named && layerOf.has(named) ? named : '_other'
    const own = node(ownId)
    add(own)
    if (kind !== 'unit') own.specs.push({ path: f, kind, tests: n })
    for (const t of findTests(source)) {
      cases.push({ name: t.name, ...(t.suite.length ? { suite: t.suite.join(' › ') } : {}), file: f, line: t.line, kind, section: ownId, framework: fw.meta.id, ...(t.skip ? { skip: true } : {}) })
    }

    // Sections it reaches through imports.
    for (const imp of importers) {
      if (imp.id === ownId || !imp.uses.test(source)) continue
      const s = node(imp.id)
      add(s)
      s.reach ??= {}
      const mocked = imp.mocks.test(source)
      if (mocked) s.reach.mocked = (s.reach.mocked ?? 0) + 1
      else s.reach.real = (s.reach.real ?? 0) + 1
      if (layerOf.get(imp.id) === 'data' && ownId !== '_other') {
        const key = `${ownId}>${imp.id}`
        const r = reachByPair.get(key) ?? { real: 0, mocked: 0 }
        r[mocked ? 'mocked' : 'real']++
        reachByPair.set(key, r)
      }
    }

    // What's inside: children by folder, then by import.
    for (const ch of ctx.children) if (ch.config.paths?.some((p) => under(f, p))) add(node(ch.config.id))
    for (const ch of childImporters) if (ch.uses.test(source)) add(node(ch.id))
  }
  if (nodes._other && !Object.keys(nodes._other.counts).length) delete nodes._other

  // Potential coverage: each node's source files (from Code), and how many a test reaches.
  const tested = testedUnits(ctx.index, testSources)
  for (const id of Object.keys(nodes)) {
    const units = ctx.filesOf(id)
    if (!units.length) continue
    const untested = units.filter((u) => !tested.has(u)).sort()
    nodes[id].coverage = { files: units.length, tested: units.length - untested.length, untested: untested.slice(0, 40) }
  }

  const onMap = new Set([...ctx.sections.map((c) => c.id), ...(nodes._other ? ['_other'] : [])])
  const findings: Finding[] = [...onMap]
    .filter((id) => !Object.keys(nodes[id]?.counts ?? {}).length)
    .map((id) => ({ extension: 'testing', node: id, severity: 'warn', text: `${ctx.nameOf(id)} has no tests` }))

  return {
    nodes,
    data: { cases, frameworks: frameworks.filter((x) => perFramework.has(x.meta.id)).map((x) => ({ id: x.meta.id, ...perFramework.get(x.meta.id)! })) },
    edges: autoEdges(reachByPair, ctx.config.edges),
    findings
  }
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

export const testingMeta = extensionMeta('testing')

// Two nodes' testing data as one (the "Everything else" of two repos).
export function mergeTestingNodes(a: TestingNode, b: TestingNode): TestingNode {
  const add = (x: Counts, y: Counts): Counts => {
    const out = { ...x }
    for (const [k, n] of Object.entries(y)) out[k as Kind] = (out[k as Kind] ?? 0) + (n ?? 0)
    return out
  }
  const by: TestingNode['by'] = { ...a.by }
  for (const [fw, c] of Object.entries(b.by ?? {})) by[fw as TestFramework] = add(by[fw as TestFramework] ?? {}, c)
  return { counts: add(a.counts, b.counts), files: add(a.files, b.files), specs: [...a.specs, ...b.specs], by }
}

// Several repos' whole-read data as one.
export function mergeTestingData(parts: (TestingData | undefined)[]): TestingData | undefined {
  const got = parts.filter((p): p is TestingData => !!p)
  if (!got.length) return undefined
  const frameworks = new Map<TestFramework, { files: number; tests: number }>()
  for (const f of got.flatMap((p) => p.frameworks)) {
    const was = frameworks.get(f.id) ?? { files: 0, tests: 0 }
    frameworks.set(f.id, { files: was.files + f.files, tests: was.tests + f.tests })
  }
  return { cases: got.flatMap((p) => p.cases), frameworks: [...frameworks].map(([id, v]) => ({ id, ...v })) }
}
