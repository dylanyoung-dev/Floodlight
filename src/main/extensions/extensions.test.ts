import { describe, expect, it } from 'vitest'
import type { ProjectConfig, SectionConfig } from '../../shared/types'
import { EXTENSIONS, testsOf } from '../../shared/extensions'
import { scanProject, type Source } from '../scan'
import { enabledExtensions } from '.'

// A commit's files, in memory.
const sourceOf = (files: Record<string, string>): Source => {
  const all = Object.keys(files)
  return { files: all.filter((p) => /\.(test|spec)\./.test(p)), others: all.filter((p) => !/\.(test|spec)\./.test(p)), read: (p) => files[p] ?? '', via: 'folder' }
}
const section = (s: Partial<SectionConfig> & Pick<SectionConfig, 'id' | 'name' | 'layer'>): SectionConfig => ({ enabled: true, source: 'user', ...s })
const project = (c: Partial<ProjectConfig> = {}): ProjectConfig => ({
  version: 2,
  id: 'p',
  name: 'P',
  repos: [{ id: 'main', name: 'P', path: '/nowhere', git: {} }],
  sections: [section({ id: 'web', name: 'Web', layer: 'public', paths: ['web'] }), section({ id: 'e2e', name: 'E2E', layer: 'tooling', paths: ['e2e'] })],
  kindRules: [{ path: 'e2e/regression', kind: 'regression', source: 'Playwright project "regression"' }],
  edges: [],
  createdAt: 0,
  ...c
})
const files = {
  'web/a.ts': 'export const a = 1',
  'web/a.test.ts': "import { a } from './a'\nit('one', () => {})\nit('two', () => {})",
  'e2e/regression/flow.ts': "import { test } from '@playwright/test'\ntest('flow', async () => {})",
  'e2e/regression/login.spec.ts': "import { test } from '@playwright/test'\ntest('login', async () => {})\ntest('logout', async () => {})"
}

describe('extensions', () => {
  it('lists each extension after the ones it requires', () => {
    const seen = new Set<string>()
    for (const e of EXTENSIONS) {
      for (const r of e.requires ?? []) expect(seen.has(r)).toBe(true)
      seen.add(e.id)
    }
  })
  it('keeps required extensions on, and turns off what builds on one that is off', () => {
    expect([...enabledExtensions()]).toEqual(['code', 'testing', 'playwright', 'unit', 'pages', 'nextjs', 'aspnet', 'sitemap'])
    expect([...enabledExtensions(['code', 'testing', 'playwright'])]).toEqual(['code', 'testing', 'unit', 'pages', 'nextjs', 'aspnet', 'sitemap'])
  })
  it("finds pages by Claude's route rules, on the node the rule is on, from every file at the commit", () => {
    const files = { 'site/pages/index.vue': '', 'site/pages/orders/[id].vue': '', 'site/pages/about.vue': '' }
    const src = { ...sourceOf(files), paths: Object.keys(files) }
    const snap = scanProject(project({ sections: [section({ id: 'site', name: 'Site', layer: 'public', paths: ['site'], routes: [{ files: 'site/pages/**/*.vue', root: 'site/pages' }] })] }), src)
    const pages = snap.surfaces.find((x) => x.id === 'site')?.ext?.pages
    expect(pages?.pages.map((p) => p.route)).toEqual(['/', '/about', '/orders/:id'])
    expect(pages?.frameworks).toEqual(['rules'])
  })
  it("gives an app's API routes to the node for its api folder, not the app around it", () => {
    const app = {
      'shop/package.json': '{ "dependencies": { "next": "15.0.0" } }',
      'shop/tsconfig.json': '{ "compilerOptions": { "paths": { "@/*": ["./*"] } } }',
      'shop/app/page.tsx': '',
      'shop/app/orders/page.tsx': '',
      'shop/app/api/orders/route.ts': 'export async function GET() {}'
    }
    const snap = scanProject(
      project({ sections: [section({ id: 'shop', name: 'Shop', layer: 'public', paths: ['shop'] }), section({ id: 'shop-api', name: 'Shop API routes', layer: 'interfaces', imports: ['@/app/api'] })] }),
      sourceOf(app)
    )
    const pagesOf = (id: string): string[] => (snap.surfaces.find((x) => x.id === id)?.ext?.pages?.pages ?? []).map((p) => `${p.kind} ${p.route}`)
    expect(pagesOf('shop')).toEqual(['page /', 'page /orders'])
    expect(pagesOf('shop-api')).toEqual(['api /api/orders'])
  })
  it('splits the tests by the framework that found them, and adds them up in Testing', () => {
    const snap = scanProject(project(), sourceOf(files))
    expect(snap.ext?.ran).toEqual(['code', 'testing', 'playwright', 'unit', 'pages', 'nextjs', 'aspnet', 'sitemap'])
    const web = snap.surfaces.find((s) => s.id === 'web')!
    expect(web.ext?.code).toEqual({ sourceFiles: 1 })
    expect(web.ext?.testing?.by).toEqual({ unit: { unit: 2 } })
    expect(web.ext?.testing?.coverage).toMatchObject({ files: 1, tested: 1 })
    expect(testsOf(snap.surfaces.find((s) => s.id === 'e2e')!)).toEqual({ regression: 2 })
    expect(snap.ext?.testing?.frameworks).toEqual([
      { id: 'playwright', files: 1, tests: 2 },
      { id: 'unit', files: 1, tests: 2 }
    ])
    expect(new Set(snap.ext?.testing?.cases.map((c) => `${c.framework}:${c.name}`))).toEqual(new Set(['unit:one', 'unit:two', 'playwright:login', 'playwright:logout']))
  })
  it('leaves out a framework that is turned off', () => {
    const snap = scanProject(project({ extensions: { off: ['playwright'] } }), sourceOf(files))
    expect(snap.ext?.ran).toEqual(['code', 'testing', 'unit', 'pages', 'nextjs', 'aspnet', 'sitemap'])
    // The spec is no one's now: e2e has no tests, and says so.
    expect(testsOf(snap.surfaces.find((s) => s.id === 'e2e')!)).toEqual({})
    expect(snap.findings).toEqual([{ extension: 'testing', node: 'e2e', severity: 'warn', text: 'E2E has no tests' }])
  })
})
