import { coverageOf, reachOf, testsOf } from '../shared/extensions'
import { mkdirSync, mkdtempSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { dirname, join } from 'path'
import { describe, expect, it } from 'vitest'
import { countTests, drift, guessKind, kindOf, parentOf, scanProject } from './scan'
import { aliasFor, detectRepo, mergeDetected, playwrightRules } from './detect'
import { problems } from './projects'
import type { ProjectConfig, SectionConfig, Snapshot } from '../shared/types'

function repoWith(files: Record<string, string>): string {
  const repo = mkdtempSync(join(tmpdir(), 'fl-'))
  for (const [path, body] of Object.entries(files)) {
    mkdirSync(dirname(join(repo, path)), { recursive: true })
    writeFileSync(join(repo, path), body)
  }
  return repo
}
const project = (path: string, c: Partial<ProjectConfig>): ProjectConfig => ({
  version: 2,
  id: 'p-test',
  name: 'Test',
  repos: [{ id: 'main', name: 'Test', path, git: {} }],
  sections: [],
  kindRules: [],
  edges: [],
  createdAt: 0,
  ...c
})
const section = (s: Partial<SectionConfig> & Pick<SectionConfig, 'id' | 'name' | 'layer'>): SectionConfig => ({ enabled: true, source: 'user', ...s })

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
    const on = c.sections.filter((s) => s.enabled)
    expect(on.find((s) => s.layer === 'interfaces')?.paths).toEqual(['apps/web/app/api'])
    expect(on.map((s) => [s.name, s.layer])).toEqual([
      ['Web', 'public'],
      ['Web API routes', 'interfaces'],
      ['ui', 'shared'],
      ['Clerk', 'outside'],
      ['Stripe', 'outside']
    ])
  })

  it('offers feature folders, route groups and single Lambdas, turned off', () => {
    const repo = repoWith({
      'apps/web/features/billing/a.ts': '',
      'apps/web/app/api/users/route.ts': '',
      'infrastructure/lambda-functions/ingest/index.ts': ''
    })
    const off = detectRepo(repo).sections.filter((s) => !s.enabled)
    expect(off.map((s) => [s.name, s.paths?.[0]])).toEqual([
      ['/api/users', 'apps/web/app/api/users'],
      ['Web · billing', 'apps/web/features/billing'],
      ['ingest', 'infrastructure/lambda-functions/ingest']
    ])
  })
})

describe('mergeDetected', () => {
  it('keeps the person’s sections and edits, and adds new ones turned off', () => {
    const mine = [section({ id: 'web', name: 'Dashboard', layer: 'public', source: 'detected' }), section({ id: 'x', name: 'Mine', layer: 'internal' })]
    const found = [section({ id: 'web', name: 'Web', layer: 'public', source: 'detected' }), section({ id: 'new', name: 'New', layer: 'shared', source: 'detected' })]
    expect(mergeDetected(mine, found).map((s) => [s.id, s.name, s.enabled])).toEqual([
      ['web', 'Dashboard', true],
      ['x', 'Mine', true],
      ['new', 'New', false]
    ])
  })
})

describe('problems', () => {
  it('explains what’s wrong with hand-edited JSON', () => {
    const repo = repoWith({ 'a.txt': '' })
    expect(problems(project(repo, {}), 'p-test')).toEqual([])
    const bad = project(repo, { id: 'other', sections: [section({ id: 'a', name: 'A', layer: 'nope' as never }), section({ id: 'a', name: 'B', layer: 'data' })] })
    expect(problems(bad, 'p-test')).toEqual(['"id" must stay "p-test".', expect.stringContaining('sections[0] (A): "layer" must be one of'), 'sections[1] (B): the id "a" is used twice.'])
    expect(problems([], 'p-test')).toEqual(['The configuration must be a JSON object.'])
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
    const snap = scanProject(
      project(repo, {
        sections: [
          section({ id: 'web', name: 'Web', layer: 'public', paths: ['apps/web'] }),
          section({ id: 'clerk', name: 'Clerk', layer: 'outside', imports: ['@clerk/nextjs'] }),
          section({ id: 'stripe', name: 'Stripe', layer: 'outside', imports: ['stripe'] }),
          section({ id: 'off', name: 'Off', layer: 'public', paths: ['apps/web'], enabled: false })
        ],
        kindRules: [{ path: 'e2e/specs/smoke', kind: 'smoke', section: 'web' }]
      })
    )
    expect(snap.surfaces.map((s) => s.id)).not.toContain('off')
    const by = Object.fromEntries(snap.surfaces.map((s) => [s.id, s]))
    expect(testsOf(by.web)).toEqual({ unit: 3, smoke: 1 })
    expect(testsOf(by.clerk)).toEqual({ unit: 2 })
    expect(reachOf(by.clerk)).toEqual({ mocked: 1 })
    expect(reachOf(by.stripe)).toEqual({ real: 1 })
  })

  it('skips nested checkouts such as git worktrees', () => {
    const repo = repoWith({
      'apps/web/a.test.ts': "it('a', () => {})",
      '.claude/worktrees/x/.git': 'gitdir: elsewhere',
      '.claude/worktrees/x/apps/web/a.test.ts': "it('a', () => {})"
    })
    const snap = scanProject(project(repo, { sections: [section({ id: 'web', name: 'Web', layer: 'public', paths: ['apps/web'] })] }))
    expect(snap.surfaces.map((s) => [s.id, testsOf(s)])).toEqual([['web', { unit: 1 }]])
  })
})

describe('what is inside a section, and lines to datastores', () => {
  it('finds the parent by folder or import, deepest first', () => {
    const app = section({ id: 'app', name: 'App', layer: 'public', paths: ['apps/app'] })
    const api = section({ id: 'api', name: 'API', layer: 'interfaces', imports: ['@/app/api'] })
    expect(parentOf(section({ id: 'f', name: 'F', layer: 'public', paths: ['apps/app/features/x'] }), [app, api])?.id).toBe('app')
    expect(parentOf(section({ id: 'g', name: 'G', layer: 'interfaces', imports: ['@/app/api/users'] }), [app, api])?.id).toBe('api')
    expect(parentOf(section({ id: 'h', name: 'H', layer: 'public', paths: ['apps/other'] }), [app, api])).toBeUndefined()
  })

  it('counts the smaller sections off the map, and draws lines from who uses each datastore', () => {
    const repo = repoWith({
      'apps/app/features/billing/a.test.ts': "import { db } from 'pg'\nit('a', () => {})\nit('b', () => {})",
      'apps/app/features/billing/b.test.ts': "import { db } from 'pg'\nit('c', () => {})",
      'apps/app/features/home/c.test.ts': "import { db } from 'pg'\nvi.mock('pg')\nit('d', () => {})",
      'apps/app/d.test.ts': "it('e', () => {})"
    })
    const snap = scanProject(
      project(repo, {
        sections: [
          section({ id: 'app', name: 'App', layer: 'public', paths: ['apps/app'] }),
          section({ id: 'pg', name: 'Postgres', layer: 'data', imports: ['pg'] }),
          section({ id: 'billing', name: 'App · billing', layer: 'public', paths: ['apps/app/features/billing'], enabled: false }),
          section({ id: 'home', name: 'App · home', layer: 'public', paths: ['apps/app/features/home'], enabled: false }),
          section({ id: 'loose', name: 'Loose', layer: 'public', paths: ['elsewhere'], enabled: false })
        ]
      })
    )
    expect(snap.surfaces.map((s) => s.id)).toEqual(['app', 'pg'])
    expect(snap.children?.app?.map((c) => [c.id, testsOf(c)])).toEqual([
      ['billing', { unit: 3 }],
      ['home', { unit: 1 }]
    ])
    expect(snap.children?.loose).toBeUndefined()
    expect(snap.edges).toEqual([{ from: 'app', to: 'pg', label: 'mocked 1 · real 2', auto: true, real: 2, mockedFiles: 1, mocked: false }])
  })
})

describe('coverage in a scan', () => {
  it('gives each section its share of tested source files, and a datastore the files that use it', () => {
    const repo = repoWith({
      'apps/web/lib/a.ts': "import pg from 'pg'",
      'apps/web/lib/b.ts': "import pg from 'pg'",
      'apps/web/lib/c.ts': 'export {}',
      'apps/web/lib/a.test.ts': "import { a } from './a'\nit('a', () => {})"
    })
    const snap = scanProject(
      project(repo, {
        sections: [section({ id: 'web', name: 'Web', layer: 'public', paths: ['apps/web'] }), section({ id: 'pg', name: 'Postgres', layer: 'data', imports: ['pg'] })]
      })
    )
    const by = Object.fromEntries(snap.surfaces.map((s) => [s.id, coverageOf(s)]))
    expect(by.web).toEqual({ files: 3, tested: 1, untested: ['apps/web/lib/b.ts', 'apps/web/lib/c.ts'] })
    expect(by.pg).toEqual({ files: 2, tested: 1, untested: ['apps/web/lib/b.ts'] })
  })
})

describe('drift', () => {
  const snap = (unit: number): Snapshot => ({ repo: 'r', repoPath: '/r', takenAt: 0, surfaces: [{ id: 'a', name: 'A', layer: 'public', ext: { testing: { counts: { unit }, files: {}, specs: [] } } }], edges: [], findings: [] })
  it('reports moved counts by surface', () => {
    expect(drift(snap(10), snap(13))).toEqual({ a: { unit: 3 } })
  })
  it('has nothing to compare against for a first snapshot', () => {
    expect(drift(null, snap(1))).toBeNull()
  })
})

describe('what a section is', () => {
  it('guesses the stack from package.json, wrangler and modules; only the configuration sets it', () => {
    const repo = repoWith({
      'apps/web/package.json': JSON.stringify({ dependencies: { next: '15', react: '19' } }),
      'apps/edge/package.json': JSON.stringify({ devDependencies: { wrangler: '4' } }),
      'apps/edge/wrangler.toml': 'name = "edge"',
      'packages/ui/package.json': JSON.stringify({ peerDependencies: { react: '19' }, devDependencies: { tsup: '8' } }),
      '.env.example': 'DATABASE_URL=postgresql://u:p@ep-x.us-east-2.aws.neon.tech/db',
      'apps/web/a.test.ts': "it('a', () => {})"
    })
    const snap = scanProject(
      project(repo, {
        sections: [
          section({ id: 'web', name: 'Web', layer: 'public', paths: ['apps/web'] }),
          section({ id: 'edge', name: 'Edge', layer: 'interfaces', paths: ['apps/edge'] }),
          section({ id: 'ui', name: 'UI', layer: 'shared', paths: ['packages/ui'] }),
          section({ id: 'pg', name: 'Postgres', layer: 'data', imports: ['pg'] }),
          section({ id: 's3', name: 'S3', layer: 'data', imports: ['@aws-sdk/client-s3'] }),
          section({ id: 'mine', name: 'Mine', layer: 'internal', paths: ['apps/web'], tech: { type: 'Portal', stack: ['Next.js'] } })
        ]
      })
    )
    const by = Object.fromEntries(snap.surfaces.map((s) => [s.id, s.techGuess]))
    // Guesses only: nothing is shown on the map until it's chosen in the configuration.
    expect(snap.surfaces.find((s) => s.id === 'web')?.tech).toBeUndefined()
    expect(snap.surfaces.find((s) => s.id === 'mine')?.tech).toEqual({ type: 'Portal', stack: ['Next.js'] })
    expect(by.web).toEqual({ type: 'Web app', stack: ['Next.js'] })
    expect(by.edge).toEqual({ type: 'Worker', stack: ['Cloudflare Workers'] })
    expect(by.ui).toEqual({ type: 'Library', stack: ['React'] })
    expect(by.pg).toEqual({ type: 'Database', stack: ['Postgres', 'Neon'] })
    expect(by.s3).toEqual({ type: 'Big data', stack: ['S3', 'AWS'] })

  })
})
