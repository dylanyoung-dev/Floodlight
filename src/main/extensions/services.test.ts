import { describe, expect, it } from 'vitest'
import type { ProjectConfig, Snapshot } from '../../shared/types'
import { enabledExtensions, keepLastGood, runServiceExtensions, withServices } from '.'

const config = (on: ProjectConfig['extensions']): ProjectConfig => ({ version: 2, id: 'p', name: 'P', repos: [], sections: [], kindRules: [], edges: [], createdAt: 0, extensions: on })
const snap: Snapshot = {
  repo: 'r',
  repoPath: '/r',
  takenAt: 0,
  surfaces: [
    { id: 'api', name: 'API', layer: 'interfaces', tech: { type: 'API', stack: ['AWS Lambda'] } },
    { id: 'db', name: 'DB', layer: 'data', tech: { type: 'Database', stack: ['DynamoDB'] } },
    { id: 'e2e', name: 'E2E', layer: 'tooling', tech: { type: 'Test suite', stack: ['Playwright'] } }
  ],
  edges: [{ from: 'api', to: 'db' }],
  ext: { ran: ['code', 'testing'] },
  findings: []
}

describe('service extensions', () => {
  it('are off until a workspace turns them on', () => {
    expect(enabledExtensions().has('cost')).toBe(false)
    // Cost and Performance are planned (no real source yet): never on, even when asked for
    expect([...enabledExtensions([], ['cost', 'errors'])]).toEqual(['code', 'testing', 'playwright', 'unit', 'pages', 'nextjs', 'aspnet', 'sitemap', 'errors'])
  })
  it('never run the planned ones, so nothing made up shows', async () => {
    const a = await runServiceExtensions(config({ on: ['cost', 'performance'] }), snap)
    expect(a.ran).toEqual([])
    expect(a.nodes).toEqual({})
  })
  it('lay their results over a read, beside what the read found', async () => {
    const r = await runServiceExtensions(config({ on: ['errors'] }), snap)
    const out = withServices(snap, r)
    expect(out.ext?.ran).toEqual(['code', 'testing', 'errors'])
    expect(out.surfaces[0].ext?.errors).toEqual(r.nodes.api.errors)
    expect(out.surfaces[2].ext?.errors).toBeUndefined()
    expect(withServices(snap, await runServiceExtensions(config(undefined), snap))).toBe(snap)
  })
})

describe('a failed refresh', () => {
  it('keeps what the extension last found, beside the finding that it failed', async () => {
    const good = await runServiceExtensions(config({ on: ['cost', 'errors'] }), snap)
    const failed = { ...good, ran: ['cost'] as typeof good.ran, ext: { cost: good.ext.cost }, nodes: Object.fromEntries(Object.entries(good.nodes).map(([k, v]) => [k, { cost: v.cost }])), findings: [{ extension: 'errors' as const, severity: 'warn' as const, text: "Errors couldn't be read" }] }
    const kept = keepLastGood(failed, good, enabledExtensions([], ['cost', 'errors']))
    expect(kept.ran).toEqual(['cost', 'errors'])
    expect(kept.nodes.api.errors).toEqual(good.nodes.api.errors)
    expect(kept.findings).toEqual(failed.findings)
    // turned off since: not brought back
    expect(keepLastGood(failed, good, enabledExtensions([], ['cost'])).ran).toEqual(['cost'])
  })
})
