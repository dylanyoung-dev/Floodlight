import { DEFAULT_ENVIRONMENTS } from './environments'
import { describe, expect, it } from 'vitest'
import type { ProjectConfig, SectionConfig } from './types'
import { bodyAt, compose, migrate, newWorkspace, nextVersion, repoKey, route, same, type Levels } from './workspace'

const sec = (id: string, extra: Partial<SectionConfig> = {}): SectionConfig => ({ id, name: id.toUpperCase(), layer: 'internal', enabled: true, source: 'detected', ...extra })
const old = (): ProjectConfig => ({
  version: 2,
  id: 'p-1',
  name: 'Shop',
  repos: [{ id: 'main', name: 'shop', path: 'C:/code/shop', git: { remote: 'https://github.com/acme/shop.git', branch: 'main' } }],
  sections: [
    sec('web', { paths: ['apps/web'], tech: { type: 'Web app', stack: ['Next.js'] } }),
    sec('api', { paths: ['apps/api'], imports: ['@acme/api'] }),
    sec('db', { layer: 'data', enabled: false }),
    sec('stripe', { layer: 'outside', source: 'user', blurb: 'Payments' })
  ],
  kindRules: [{ path: 'e2e', kind: 'e2e' }],
  edges: [
    { from: 'web', to: 'api', label: 'REST', kind: 'api' },
    { from: 'api', to: 'stripe', label: 'charges' }
  ],
  createdAt: 1
})
const levelsOf = (p = old()): Levels => {
  const m = migrate({ config: p, layout: { views: {}, groups: [], members: { web: 'g-x' }, hidden: [] }, schemas: {}, commit: 'abc' })
  return { body: m.body, structures: m.body.snapshots }
}
const device = { main: { path: 'C:/code/shop' } }
const view = (p: ProjectConfig) => ({ sections: p.sections.map(({ basis: _b, ...s }) => s), edges: p.edges.map(({ basis: _b, ...e }) => e), kindRules: p.kindRules })

describe('workspace levels', () => {
  it('moves a 0.1 project in with nothing lost', () => {
    const levels = levelsOf()
    const back = compose(levels, { id: 'p-1' }, device)
    const before = old()
    expect(view(back)).toEqual(view({ ...before, sections: before.sections.map((s) => ({ ...s, repo: 'main' })), kindRules: [{ path: 'e2e', kind: 'e2e', repo: 'main' }] }))
    // Detected sections are the read only snapshot, with their folders and imports; added ones stay apart.
    expect(levels.body.repos[0]).toMatchObject({ mode: 'readonly', url: 'https://github.com/acme/shop.git' })
    expect(levels.body.snapshots.main.nodes.map((n) => n.id)).toEqual(['web', 'api', 'db'])
    expect(levels.body.snapshots.main.nodes[1]).toMatchObject({ paths: ['apps/api'], imports: ['@acme/api'] })
    expect(levels.body.added.nodes.map((n) => [n.id, n.basis])).toEqual([['stripe', 'hand']])
    expect(levels.body.snapshots.main.lines.map((e) => e.to)).toEqual(['api'])
    expect(levels.body.links.map((e) => e.to)).toEqual(['stripe'])
    expect(back.repos[0]).toMatchObject({ path: 'C:/code/shop', available: true, commit: 'abc' })
    // Another device, with no copy of the repo, still gets the whole map.
    const there = compose(levels, { id: 'p-1' })
    expect(there.sections).toHaveLength(4)
    expect(there.repos[0]).toMatchObject({ path: '', available: false })
  })

  it('keeps the extensions turned off in the workspace, and drops the setting when all are on again', () => {
    const levels = levelsOf()
    const p = compose(levels, { id: 'p-1' }, device)
    expect(p.extensions).toBeUndefined()
    const off = route(levels, { ...p, extensions: { off: ['playwright'] } }, 'app')
    expect(off.levels.body.extensions).toEqual({ off: ['playwright'] })
    expect(compose(off.levels, { id: 'p-1' }, device).extensions).toEqual({ off: ['playwright'] })
    const on = route(off.levels, { ...p, extensions: { off: [] } }, 'app')
    expect(on.levels.body.extensions).toBeUndefined()
  })
  it('keeps the environments, and where each node and line runs, in the workspace', () => {
    const levels = levelsOf()
    const p = compose(levels, { id: 'p-1' }, device)
    expect(p.environments).toEqual([]) // none until someone sets them
    const node = p.sections.find((c) => c.source === 'detected')!
    const line = p.edges[0]
    const next = route(levels, {
      ...p,
      environments: DEFAULT_ENVIRONMENTS.map((e) => ({ ...e })).reverse(),
      sections: p.sections.map((c) => (c.id === node.id ? { ...c, notIn: ['dev'], resources: [{ provider: 'sentry', kind: 'project', id: 'shop' }] } : c)),
      edges: p.edges.map((e) => (e === line ? { ...e, notIn: ['uat'] } : e))
    }, 'app')
    const back = compose(next.levels, { id: 'p-1' }, device)
    expect(back.environments?.map((e) => e.name)).toEqual(['Dev', 'UAT', 'Production'])
    expect(back.sections.find((c) => c.id === node.id)).toMatchObject({ notIn: ['dev'], resources: [{ id: 'shop' }] })
    expect(back.edges.find((e) => e.from === line.from && e.to === line.to)?.notIn).toEqual(['uat'])
  })
  it('keeps deployments, and which nodes ship in them, in the workspace', () => {
    const levels = levelsOf()
    const p = compose(levels, { id: 'p-1' }, device)
    const next = route(levels, {
      ...p,
      deployments: [{ id: 'app', name: 'App', host: 'Vercel', urls: { default: 'https://app.acme.com' } }],
      sections: p.sections.map((c) => (c.id === 'api' ? { ...c, deployments: ['app'], urlPath: '/api' } : c))
    }, 'app')
    expect(next.levels.body.deployments).toEqual([{ id: 'app', name: 'App', host: 'Vercel', urls: { default: 'https://app.acme.com' } }])
    const back = compose(next.levels, { id: 'p-1' }, device)
    expect(back.deployments?.[0].name).toBe('App')
    expect(back.sections.find((c) => c.id === 'api')).toMatchObject({ deployments: ['app'], urlPath: '/api' })
  })
  it('routes edits from the app to the workspace and from Claude to structure', () => {
    const levels = levelsOf()
    const p = compose(levels, { id: 'p-1' }, device)
    const edited = { ...p, sections: p.sections.map((s) => (s.id === 'api' ? { ...s, name: 'Orders API', paths: ['apps/orders'] } : s)) }
    // By hand: both are edits, the snapshot stays as mapped.
    const byHand = route(levels, edited, 'app')
    expect(byHand.levels.body.nodeEdits.api).toEqual({ name: 'Orders API', paths: ['apps/orders'] })
    expect(byHand.touched).toEqual([])
    expect(byHand.levels.structures.main!.nodes[1].paths).toEqual(['apps/api'])
    // From Claude: the folders are structure; the name is still the workspace's.
    const byClaude = route(levels, edited, 'mcp')
    expect(byClaude.levels.body.nodeEdits.api).toEqual({ name: 'Orders API' })
    expect(byClaude.touched).toEqual(['main'])
    expect(byClaude.levels.structures.main!.nodes[1].paths).toEqual(['apps/orders'])
    expect(compose(byClaude.levels, { id: 'p-1' }).sections[1]).toMatchObject({ name: 'Orders API', paths: ['apps/orders'] })
    // Putting the name back removes the edit.
    const back = route(byClaude.levels, { ...edited, sections: edited.sections.map((s) => (s.id === 'api' ? { ...s, name: 'API' } : s)) }, 'app')
    expect(back.levels.body.nodeEdits.api).toBeUndefined()
  })

  it('adds and removes by who did it', () => {
    const levels = levelsOf()
    const p = compose(levels, { id: 'p-1' }, device)
    const plus = { ...p, sections: [...p.sections, sec('queue', { source: 'user' })], edges: [...p.edges, { from: 'api', to: 'queue' }] }
    const claude = route(levels, plus, 'mcp')
    expect(claude.levels.structures.main!.nodes.map((n) => n.id)).toContain('queue')
    expect(claude.levels.structures.main!.lines.find((e) => e.to === 'queue')).toMatchObject({ basis: 'inferred' })
    const hand = route(levels, plus, 'app')
    expect(hand.levels.body.added.nodes.map((n) => n.id)).toContain('queue')
    expect(hand.levels.body.links.find((e) => e.to === 'queue')).toMatchObject({ basis: 'hand' })
    // Removing a mapped node: Claude deletes it from structure; by hand it's only taken off.
    const minus = { ...p, sections: p.sections.filter((s) => s.id !== 'db') }
    expect(route(levels, minus, 'mcp').levels.structures.main!.nodes.map((n) => n.id)).toEqual(['web', 'api'])
    const off = route(levels, minus, 'app').levels
    expect(off.structures.main!.nodes).toHaveLength(3)
    expect(off.body.removed.nodes).toEqual(['db'])
    expect(compose(off, { id: 'p-1' }).sections.map((s) => s.id)).not.toContain('db')
  })

  it('keeps line labels in the workspace', () => {
    const levels = levelsOf()
    const p = compose(levels, { id: 'p-1' }, device)
    const r = route(levels, { ...p, edges: p.edges.map((e) => (e.to === 'api' ? { ...e, label: 'GraphQL', kind: 'api' as const, notes: 'via BFF' } : e)) }, 'mcp')
    expect(r.levels.body.lineEdits['web>api']).toEqual({ label: 'GraphQL' })
    expect(r.levels.structures.main!.lines[0]).toMatchObject({ label: 'REST', notes: 'via BFF' })
  })

  it('keeps versions that can be put back together', () => {
    const levels = levelsOf()
    const v1 = newWorkspace('w-1', levels.body, 'desk', 10)
    const v2 = nextVersion(v1, { ...levels.body, name: 'Shop 2' }, 'laptop', 'rename', 20)
    const v3 = nextVersion(v2, { ...v2, layout: { ...v2.layout, hidden: ['web>api'] } }, 'desk', undefined, 30)
    expect(v3.version).toBe(3)
    expect(v3.history.map((h) => [h.version, h.savedBy, h.changed])).toEqual([
      [3, 'desk', ['the layout and groups']],
      [2, 'laptop', ['the name']],
      [1, 'desk', []]
    ])
    expect(bodyAt(v3, 1)!.name).toBe('Shop')
    expect(bodyAt(v3, 2)!.layout.hidden).toEqual([])
    expect(bodyAt(v3, 2)!.name).toBe('Shop 2')
    expect(same(bodyAt(v3, 3), { ...v3 })).toBe(false) // bodyOf only the body
  })

  it('knows a repo however its URL is written', () => {
    expect(repoKey('https://github.com/Acme/Shop.git')).toBe('github.com/acme/shop')
    expect(repoKey('git@github.com:acme/shop.git')).toBe('github.com/acme/shop')
    expect(repoKey('https://user:tok@github.com/acme/shop/')).toBe('github.com/acme/shop')
    expect(repoKey('C:\\code\\Shop')).toBe('local/c:/code/shop')
  })
})
