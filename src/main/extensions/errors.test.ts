import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ServiceContext } from './types'
import { errorsWith, sentryProvider } from './errors'

const errorsExtension = errorsWith([sentryProvider])

const conn = JSON.stringify({ url: 'https://sentry.io', org: 'acme', token: 't0k' })
const ctx = (links: Record<string, { id: string; filter?: string }>, credential = true): ServiceContext => ({
  config: { version: 2, id: 'p', name: 'P', repos: [], sections: [], kindRules: [], edges: [], createdAt: 0 },
  nodes: [
    { id: 'api', name: 'Orders API', layer: 'interfaces', tech: { type: 'API', stack: [] } },
    { id: 'web', name: 'Shop', layer: 'public', tech: { type: 'Web app', stack: [] } },
    { id: 'db', name: 'Orders table', layer: 'data', tech: { type: 'Database', stack: [] } },
    { id: 'ghost', name: 'Ghost', layer: 'internal', tech: { type: 'Worker', stack: [] } }
  ],
  links: [],
  environment: { id: 'default', name: 'Production', sentry: 'production' },
  window: { from: 0, to: 0 },
  credential: async () => (credential ? conn : undefined),
  resourcesOf: (id) => (links[id] ? [{ provider: 'sentry', kind: 'project', ...links[id] }] : [])
})

// Sentry's answers by path, recording what was asked.
function stubSentry(): string[] {
  const asked: string[] = []
  vi.stubGlobal('fetch', async (u: URL, init: RequestInit) => {
    asked.push(u.toString())
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer t0k')
    const json = (b: unknown): Response => new Response(JSON.stringify(b), { status: 200 })
    if (u.pathname.endsWith('/projects/')) return json([{ id: '11', slug: 'acme-api', name: 'Acme API', platform: 'node' }])
    if (u.pathname.endsWith('/events/')) return json({ data: [{ 'count()': Date.parse(u.searchParams.get('end')!) > Date.now() - 86_400_000 ? 120 : 40, 'count_unique(user)': 9 }] })
    if (u.pathname.endsWith('/issues/'))
      return json([{ title: 'TypeError: x is undefined', count: '80', userCount: 7, firstSeen: '2026-11-01T00:00:00Z', level: 'fatal', permalink: 'https://acme.sentry.io/issues/1/', shortId: 'ACME-API-1' }])
    return new Response('{}', { status: 404 })
  })
  return asked
}

afterEach(() => vi.unstubAllGlobals())

describe('errors from Sentry', () => {
  it("shows no made-up numbers: each node running code says what it's waiting for", async () => {
    const off = await errorsExtension.run(ctx({}, false))
    expect(off.nodes).toEqual({})
    expect(off.data).toMatchObject({ events: 0, setup: 'connect', trackers: ['Sentry'] })
    expect(off.needs).toEqual({ api: 'Connect Sentry', web: 'Connect Sentry', ghost: 'Connect Sentry' })
    const none = await errorsWith([]).run(ctx({}))
    expect(none.data?.setup).toBe('add-tracker')
    expect(Object.values(none.needs ?? {})).toEqual(['Add an error tracker', 'Add an error tracker', 'Add an error tracker'])
  })
  it("reads each linked node's project, compares with the week before, and lists its issues", async () => {
    const asked = stubSentry()
    const r = await errorsExtension.run(ctx({ api: { id: 'acme-api', filter: 'transaction:/api/*' } }))
    expect(r.nodes.api).toMatchObject({ events: 120, previous: 40, users: 9, source: 'sentry · acme-api · production · transaction:/api/*' })
    expect(r.nodes.api.issues[0]).toMatchObject({ level: 'fatal', id: 'ACME-API-1', url: 'https://acme.sentry.io/issues/1/' })
    expect(r.data).toMatchObject({ events: 120, source: 'sentry', unlinked: ['web', 'ghost'] })
    expect(r.needs).toEqual({ web: 'Not linked to Sentry', ghost: 'Not linked to Sentry' })
    expect(asked.every((u) => u.startsWith('https://sentry.io/api/0/organizations/acme/'))).toBe(true)
    expect(asked.some((u) => new URL(u).searchParams.get('query') === 'is:unresolved transaction:/api/*')).toBe(true)
    // only the picked environment's errors
    expect(asked.filter((u) => !u.includes('/projects/')).every((u) => new URL(u).searchParams.get('environment') === 'production')).toBe(true)
    // the datastore isn't counted as unlinked: it has no Sentry project of its own
    expect(r.findings?.map((f) => f.text)).toEqual(['Orders API has 200% more errors than the week before (40 → 120)', 'Orders API has a fatal error: TypeError: x is undefined', "2 of the nodes running code aren't linked to Sentry yet"])
  })
  it("says so when a link names a project the organization doesn't have", async () => {
    stubSentry()
    const r = await errorsExtension.run(ctx({ web: { id: 'gone' } }))
    expect(r.nodes.web).toBeUndefined()
    expect(r.findings?.[0]).toMatchObject({ node: 'web', severity: 'warn', text: 'Shop is linked to the Sentry project "gone", which acme doesn\'t have' })
  })
  it('turns a refused token into words', async () => {
    vi.stubGlobal('fetch', async () => new Response('', { status: 401 }))
    await expect(errorsExtension.run(ctx({ api: { id: 'acme-api' } }))).rejects.toThrow(/turned the token down/)
  })
})
