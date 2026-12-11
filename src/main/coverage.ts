import { posix } from 'path'
import { parseJsonc } from './detect'

// Potential coverage without running anything: which source files a test reaches. A file counts as
// tested when a test imports it directly (relative path, tsconfig alias or workspace package name, but
// not when the test only vi.mock()s it), or when a test is named after it (foo.ts and foo.test.ts beside
// it or in __tests__/). Each section's share of tested files is the second ring on the map.

export const CODE_FILE = /\.[cm]?[jt]sx?$/
const NOT_UNIT = /(\.d\.ts|\.(test|spec|config|stories|story)\.[cm]?[jt]sx?)$/
const NOT_UNIT_DIR = /(^|\/)(__mocks__|__fixtures__|__snapshots__)\//
export const isUnit = (p: string): boolean => CODE_FILE.test(p) && !NOT_UNIT.test(p) && !NOT_UNIT_DIR.test(p)

const EXTS = ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.mts', '.cts']

export interface CodeIndex {
  units: Set<string> // source files that could have a test
  resolve(spec: string, from: string): string | undefined // an import to a unit, or undefined
  dirFor(spec: string): string | undefined // an alias or package name to a folder in the repo
}

interface Alias {
  dir: string // where the tsconfig lives
  rules: { prefix: string; wild: boolean; targets: string[] }[]
}

// files: every path in the repo; read: a file's text (tsconfig.json and package.json are read).
export function buildIndex(files: string[], read: (p: string) => string): CodeIndex {
  const units = new Set(files.filter(isUnit))
  const dirs = new Set<string>()
  for (const f of units) for (let d = posix.dirname(f); d !== '.' && !dirs.has(d); d = posix.dirname(d)) dirs.add(d)

  // tsconfig "paths", by folder, so a file uses the nearest one.
  const aliases = new Map<string, Alias>()
  for (const f of files.filter((p) => /(^|\/)tsconfig\.json$/.test(p))) {
    try {
      const opts = parseJsonc(read(f))?.compilerOptions ?? {}
      const dir = posix.dirname(f)
      const base = posix.join(dir, opts.baseUrl ?? '.')
      const rules = Object.entries((opts.paths ?? {}) as Record<string, string[]>).map(([k, v]) => ({
        prefix: k.replace(/\*$/, ''),
        wild: k.endsWith('*'),
        targets: v.map((t) => posix.join(base, t.replace(/\*$/, '')))
      }))
      if (rules.length) aliases.set(dir, { dir, rules })
    } catch {
      /* not JSON we can read */
    }
  }
  // Workspace packages by name: "@acme/forms" → packages/forms.
  const packages = new Map<string, string>()
  for (const f of files.filter((p) => /(^|\/)package\.json$/.test(p) && p.includes('/'))) {
    try {
      const name = JSON.parse(read(f)).name
      if (typeof name === 'string') packages.set(name, posix.dirname(f))
    } catch {
      /* skip */
    }
  }

  const asFile = (p: string): string | undefined => {
    const n = posix.normalize(p).replace(/^\.\//, '')
    if (units.has(n)) return n
    const bare = n.replace(/\.[cm]?jsx?$/, '') // ESM TypeScript imports name the .js output
    for (const e of EXTS) if (units.has(bare + e)) return bare + e
    for (const e of EXTS) if (units.has(`${n}/index${e}`)) return `${n}/index${e}`
    return undefined
  }
  const nearestAlias = (from: string): Alias | undefined => {
    for (let d = posix.dirname(from); ; d = posix.dirname(d)) {
      const a = aliases.get(d)
      if (a) return a
      if (d === '.' || d === '/') return aliases.get('.')
    }
  }
  const viaAlias = (spec: string, a: Alias | undefined): string[] => {
    const out: string[] = []
    for (const r of a?.rules ?? []) {
      if (r.wild ? spec.startsWith(r.prefix) : spec === r.prefix) for (const t of r.targets) out.push(r.wild ? t + spec.slice(r.prefix.length) : t)
    }
    return out
  }
  const viaPackage = (spec: string): string[] => {
    for (const [name, dir] of packages) {
      if (spec === name) return [`${dir}/src/index`, `${dir}/index`, `${dir}/src`]
      if (spec.startsWith(name + '/')) {
        const rest = spec.slice(name.length + 1)
        return [`${dir}/src/${rest}`, `${dir}/${rest}`]
      }
    }
    return []
  }

  return {
    units,
    resolve(spec, from) {
      if (spec.startsWith('.')) return asFile(posix.join(posix.dirname(from), spec))
      for (const c of [...viaAlias(spec, nearestAlias(from)), ...viaPackage(spec)]) {
        const f = asFile(c)
        if (f) return f
      }
      return undefined
    },
    dirFor(spec) {
      const all = [...[...aliases.values()].flatMap((a) => viaAlias(spec, a)), ...viaPackage(spec)].map((c) => posix.normalize(c))
      return all.find((c) => dirs.has(c))
    }
  }
}

const SPEC = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+|\brequire\s*\(\s*)['"`]([^'"`\n]+)['"`]/g
const MOCK = /\b(?:vi|jest)\.(?:mock|doMock)\(\s*['"`]([^'"`\n]+)['"`]/g

// The units each test reaches, and so the set of tested units.
export function testedUnits(index: CodeIndex, tests: { path: string; source: string }[]): Set<string> {
  const tested = new Set<string>()
  for (const t of tests) {
    const mocked = new Set([...t.source.matchAll(MOCK)].map((m) => index.resolve(m[1], t.path)).filter(Boolean))
    for (const m of t.source.matchAll(SPEC)) {
      const f = index.resolve(m[1], t.path)
      if (f && !mocked.has(f)) tested.add(f)
    }
    // Named after: a/foo.test.ts or a/__tests__/foo.test.ts tests a/foo.ts.
    const base = t.path.replace(/\.(test|spec)\.[cm]?[jt]sx?$/, '')
    const named = [base, base.replace(/(^|\/)__tests__\/([^/]+)$/, '$1$2')]
    for (const n of named) {
      for (const e of EXTS) if (index.units.has(n + e)) tested.add(n + e)
    }
  }
  return tested
}
