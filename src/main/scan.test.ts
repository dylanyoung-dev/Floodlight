import { mkdirSync, mkdtempSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { dirname, join } from 'path'
import { describe, expect, it } from 'vitest'
import { countTests, drift, guessKind, kindOf, scanRepo } from './scan'
import { aliasFor, detectRepo, playwrightRules } from './detect'
import type { RepoConfig, Snapshot } from '../shared/types'

function repoWith(files: Record<string, string>): string {
  const repo = mkdtempSync(join(tmpdir(), 'fl-'))
  for (const [path, body] of Object.entries(files)) {
    mkdirSync(dirname(join(repo, path)), { recursive: true })
    writeFileSync(join(repo, path), body)
  }
  return repo
}
const config = (c: Partial<RepoConfig>): RepoConfig => ({ version: 1, surfaces: [], kindRules: [], edges: [], ...c })

describe('kinds', () => {
  it('guesses the kind from the folder when no rule covers a file', () => {
    expect(guessKind('apps/web/lib/x.test.ts')).toBe('unit')
    expect(guessKind('tests/regression/composer/rte.spec.ts')).toBe('regression')
    expect(guessKind('e2e/specs/canvas.spec.ts')).toBe('smoke')
    expect(guessKind('e2e/harness/runner.test.ts')).toBe('tooling')
    expect(guessKind('scripts/ci/check.test.mjs')).toBe('tooling')
  })
  it('lets the longest kind rule win', () => {
    const rules = [
      { path: 'e2e/specs', kind: 'smoke' as const },
      { path: 'e2e/specs/regression', kind: 'regression' as const }
    ]
    expect(kindOf('e2e/specs/regression/a.spec.ts', rules)).toBe('regression')
    expect(kindOf('e2e/specs/control-plane/a.spec.ts', rules)).toBe('smoke')
  })
})

describe('countTests', () => {
  it('counts it() and test() calls, at least one per file', () => {
    expect(countTests("it('a', () => {})\n  test.skip('b', () => {})\n  it.each([1])('c', () => {})")).toBe(3)
    expect(countTests('// nothing here')).toBe(1)
  })
})

describe('playwrightRules', () => {
  it('reads projects, leaving out setup and teardown', () => {
    const repo = repoWith({
      'e2e/playwright.config.ts': `export default defineConfig({
        testDir: './specs',
        projects: [
          { name: 'auth', testDir: './specs/control-plane', testMatch: /auth\\.setup\\.ts/ },
          { name: 'regression', testDir: './specs/regression' },
          { name: 'control-plane', testDir: './specs/control-plane', testMatch: smoke('read-only') },
          { name: 'control-plane-write', testDir: './specs/control-plane' },
        ]
      })`
    })
    expect(playwrightRules(repo).rules.map((r) => [r.path, r.kind])).toEqual([
      ['e2e/specs/regression', 'regression'],
      ['e2e/specs/control-plane', 'smoke']
    ])
  })
})

describe('detectRepo', () => {
  it('drafts surfaces from apps, API routes, packages and dependencies', () => {
    const repo = repoWith({
      'apps/web/package.json': JSON.stringify({ dependencies: { '@clerk/nextjs': '1', stripe: '1' } }),
      'apps/web/app/api/route.ts': '',
      'packages/ui/index.ts': ''
    })
    const c = detectRepo(repo)
    expect(c.surfaces.find((s) => s.layer === 'interfaces')?.paths).toEqual(['apps/web/app/api'])
    expect(c.surfaces.map((s) => [s.name, s.layer])).toEqual([
      ['Web', 'public'],
      ['Web API routes', 'interfaces'],
      ['ui', 'shared'],
      ['Clerk', 'outside'],
      ['Stripe', 'outside']
    ])
  })
})

describe('aliasFor', () => {
  it('turns a folder into an import through the tsconfig alias', () => {
    const app = repoWith({ 'tsconfig.json': '{ // comment\n "compilerOptions": { /* block */ "paths": { "@/*": ["./*"], "#/*": ["./lib/*"] }, }, "include": ["**/*.ts"], }' })
    expect(aliasFor(app, 'app/api')).toBe('@/app/api')
    const src = repoWith({ 'tsconfig.json': '{ "compilerOptions": { "paths": { "~/*": ["./src/*"] } } }' })
    expect(aliasFor(src, 'src/app/api')).toBe('~/app/api')
    expect(aliasFor(src, 'app/api')).toBeUndefined()
  })
})

describe('scanRepo', () => {
  it('counts tests by folder, kind rule and import, with mocked vs real', () => {
    const repo = repoWith({
      'apps/web/a.test.ts': "import { auth } from '@clerk/nextjs/server'\nvi.mock('@clerk/nextjs/server')\nit('a', () => {})\nit('b', () => {})",
      'apps/web/b.test.ts': "import Stripe from 'stripe'\nit('c', () => {})",
      'e2e/specs/smoke/home.spec.ts': "test('home', async () => {})"
    })
    const snap = scanRepo(
      repo,
      config({
        surfaces: [
          { id: 'web', name: 'Web', layer: 'public', paths: ['apps/web'] },
          { id: 'clerk', name: 'Clerk', layer: 'outside', imports: ['@clerk/nextjs'] },
          { id: 'stripe', name: 'Stripe', layer: 'outside', imports: ['stripe'] }
        ],
        kindRules: [{ path: 'e2e/specs/smoke', kind: 'smoke', surface: 'web' }]
      })
    )
    const by = Object.fromEntries(snap.surfaces.map((s) => [s.id, s]))
    expect(by.web.tests).toEqual({ unit: 3, smoke: 1 })
    expect(by.clerk.tests).toEqual({ unit: 2 })
    expect(by.clerk.reach).toEqual({ mocked: 1 })
    expect(by.stripe.reach).toEqual({ real: 1 })
  })

  it('skips nested checkouts such as git worktrees', () => {
    const repo = repoWith({
      'apps/web/a.test.ts': "it('a', () => {})",
      '.claude/worktrees/x/.git': 'gitdir: elsewhere',
      '.claude/worktrees/x/apps/web/a.test.ts': "it('a', () => {})"
    })
    const snap = scanRepo(repo, config({ surfaces: [{ id: 'web', name: 'Web', layer: 'public', paths: ['apps/web'] }] }))
    expect(snap.surfaces.map((s) => [s.id, s.tests])).toEqual([['web', { unit: 1 }]])
  })
})

describe('drift', () => {
  const snap = (unit: number): Snapshot => ({ repo: 'r', repoPath: '/r', takenAt: 0, surfaces: [{ id: 'a', name: 'A', layer: 'public', tests: { unit } }], edges: [], gaps: [] })
  it('reports moved counts by surface', () => {
    expect(drift(snap(10), snap(13))).toEqual({ a: { unit: 3 } })
  })
  it('has nothing to compare against for a first snapshot', () => {
    expect(drift(null, snap(1))).toBeNull()
  })
})
