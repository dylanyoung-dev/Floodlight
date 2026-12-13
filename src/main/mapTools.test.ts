import { DEFAULT_ENVIRONMENTS } from '../shared/environments'
import type { SavedFlow } from '../shared/flows'
import type { NodeSchema } from '../shared/schema'
import { describe, expect, it } from 'vitest'
import type { MapLayout, ProjectConfig, Snapshot } from '../shared/types'
import { emptyLayout } from '../shared/types'
import { linkOut, callMapTool, type MapOps } from './mapTools'

function setup(): { ops: MapOps; state: { project: ProjectConfig; layout: MapLayout; schemas: Record<string, NodeSchema>; flows: SavedFlow[]; draft: SavedFlow | null } } {
  const state = {
    project: {
      version: 2,
      id: 'p',
      name: 'P',
      repos: [{ id: 'main', name: 'r', path: '/r', git: {} }],
      sections: [
        { id: 'orch', name: 'Orchestrator', layer: 'public', audience: 'team', enabled: true, source: 'detected', paths: ['apps/orch'] },
        { id: 'pg', name: 'Postgres', layer: 'data', enabled: true, source: 'detected', imports: ['pg'] },
        { id: 'demo', name: 'Demo', layer: 'public', enabled: true, source: 'detected' },
        { id: 'feat', name: 'Orchestrator · billing', layer: 'internal', enabled: false, source: 'detected' }
      ],
      kindRules: [],
      edges: [{ from: 'orch', to: 'pg' }],
      environments: DEFAULT_ENVIRONMENTS.map((e) => ({ ...e })),
      createdAt: 0
    } as ProjectConfig,
    layout: emptyLayout(),
    schemas: {} as Record<string, NodeSchema>,
    flows: [] as SavedFlow[],
    draft: null as SavedFlow | null
  }
  const snap: Snapshot = { project: 'p', repo: 'P', repoPath: '/r', takenAt: 1, surfaces: [{ id: 'orch', name: 'Orchestrator', layer: 'public', ext: { testing: { counts: { unit: 10 }, files: {}, specs: [], coverage: { files: 4, tested: 3 } } } }, { id: 'demo', name: 'Demo', layer: 'public', audience: 'customers' }], edges: [{ from: 'orch', to: 'pg' }], findings: [] }
  const ops: MapOps = {
    project: () => state.project,
    snapshot: () => snap,
    layout: () => state.layout,
    saveProject: (c) => ((state.project = c), { ok: true, config: c }),
    saveLayout: (l) => void (state.layout = l),
    getSchema: (n) => state.schemas[n] ?? null,
    saveSchema: (n, sch) => void (sch ? (state.schemas[n] = sch) : delete state.schemas[n]),
    flows: () => state.flows,
    saveFlow: (f) => void (state.flows = [...state.flows.filter((x) => x.id !== f.id), f]),
    draft: () => state.draft,
    showFlow: (f) => void (state.draft = f),
    deleteFlow: (id) => state.flows.length !== (state.flows = state.flows.filter((x) => x.id !== id)).length
  }
  return { ops, state }
}

describe('the map over MCP', () => {
  it('reads the groups with their nodes', () => {
    const { ops } = setup()
    const map = callMapTool(ops, 'get_map', {}) as { groups: { id: string; nodes: string[] }[]; nodes: { id: string; tests: number; filesTestedPct: number | null }[] }
    expect(map.groups.map((g) => [g.id, g.nodes])).toEqual([
      ['who-team', ['orch']],
      ['who-customers', ['demo']],
      ['data', ['pg']]
    ])
    expect(map.nodes.find((n) => n.id === 'orch')).toMatchObject({ tests: 10, filesTestedPct: 75 })
  })

  it('adds a node with a type and stack into a Floodlight group, which sets its layer', () => {
    const { ops, state } = setup()
    const r = callMapTool(ops, 'create_node', { name: 'Billing API', group: 'interfaces', type: 'API', stack: ['Cloudflare Workers'] }) as { created: { id: string } }
    expect(r.created.id).toBe('s-billing-api')
    expect(state.project.sections.find((s) => s.id === 's-billing-api')).toMatchObject({ layer: 'interfaces', source: 'user', tech: { type: 'API', stack: ['Cloudflare Workers'] } })
  })

  it('refuses a type that is not in the catalog', () => {
    const { ops } = setup()
    expect(() => callMapTool(ops, 'update_node', { id: 'pg', type: 'Spaceship' })).toThrow(/isn't a node type/)
  })

  it('makes a group, moves nodes in, renames it, and deleting it sends them back', () => {
    const { ops, state } = setup()
    const g = (callMapTool(ops, 'create_group', { label: 'Storage', nodes: ['pg'] }) as { created: { id: string } }).created.id
    expect(state.layout.members.pg).toBe(g)
    callMapTool(ops, 'update_group', { id: g, label: 'Data stores', hint: 'where it lives' })
    expect(state.layout.groups[0]).toMatchObject({ label: 'Data stores', hint: 'where it lives' })
    expect(() => callMapTool(ops, 'update_group', { id: 'data', label: 'x' })).toThrow(/Floodlight's groups/)
    callMapTool(ops, 'delete_group', { id: g })
    expect(state.layout.groups).toEqual([])
    expect(state.layout.members.pg).toBeUndefined()
  })

  it('sets and clears a node\'s role, and refuses one that isn\'t a role', () => {
    const { ops, state } = setup()
    callMapTool(ops, 'update_node', { id: 'orch', role: 'entry' })
    expect(state.project.sections.find((x) => x.id === 'orch')!.role).toBe('entry')
    expect((callMapTool(ops, 'get_map', {}) as { nodes: { id: string; role?: string }[] }).nodes.find((n) => n.id === 'orch')!.role).toBe('entry')
    callMapTool(ops, 'update_node', { id: 'orch', role: null })
    expect(state.project.sections.find((x) => x.id === 'orch')!.role).toBeUndefined()
    expect(() => callMapTool(ops, 'update_node', { id: 'orch', role: 'start' })).toThrow(/isn't a role/)
  })

  it('classifies a node as an integration, and defaults code and tooling by layer', () => {
    const { ops, state } = setup()
    callMapTool(ops, 'update_node', { id: 'pg', category: 'integration' })
    expect(state.project.sections.find((x) => x.id === 'pg')!.category).toBe('integration')
    const map = callMapTool(ops, 'get_map', {}) as { nodes: { id: string; category: string }[] }
    expect(map.nodes.find((n) => n.id === 'pg')!.category).toBe('integration')
    expect(map.nodes.find((n) => n.id === 'orch')!.category).toBe('product')
    expect(() => callMapTool(ops, 'update_node', { id: 'pg', category: 'vendor' })).toThrow(/isn't a classification/)
  })

  it('links two nodes, relabels the link, and unlinks it', () => {
    const { ops, state } = setup()
    callMapTool(ops, 'link_nodes', { from: 'demo', to: 'orch' })
    callMapTool(ops, 'link_nodes', { from: 'demo', to: 'orch', label: 'REST', mocked: true })
    expect(state.project.edges).toEqual([{ from: 'orch', to: 'pg' }, { from: 'demo', to: 'orch', label: 'REST', mocked: true }])
    expect(() => callMapTool(ops, 'link_nodes', { from: 'pg', to: 'pg' })).toThrow(/itself/)
    callMapTool(ops, 'unlink_nodes', { from: 'demo', to: 'orch' })
    expect(state.project.edges).toEqual([{ from: 'orch', to: 'pg' }])
    expect(() => callMapTool(ops, 'unlink_nodes', { from: 'demo', to: 'orch' })).toThrow(/No link/)
  })

  it('describes a link: how, when, what it uses; and clears a field with null', () => {
    const { ops, state } = setup()
    callMapTool(ops, 'link_nodes', { from: 'demo', to: 'orch', kind: 'api', spec: 'paths:\n  /v1/track:\n    post:\n      summary: Record an event\n' })
    callMapTool(ops, 'link_nodes', { from: 'orch', to: 'pg', kind: 'job', schedule: 'every 5 minutes', notes: 'rollups' })
    expect(state.project.edges.find((e) => e.from === 'demo')).toEqual({ from: 'demo', to: 'orch', kind: 'api', spec: 'paths:\n  /v1/track:\n    post:\n      summary: Record an event' })
    expect(linkOut(state.project.edges.find((e) => e.from === 'demo')!)).toMatchObject({ timing: 'realtime', routes: ['POST /v1/track (Record an event)'] })
    expect(() => callMapTool(ops, 'link_nodes', { from: 'demo', to: 'orch', spec: 'paths:\n  v1/track: {}' })).toThrow(/spec isn't readable/)
    // (get_map shows the read's lines, so check what it would show for the saved link.)
    expect(linkOut(state.project.edges.find((e) => e.from === 'orch')!)).toMatchObject({ kind: 'job', timing: 'batch', timingFromKind: true, schedule: 'every 5 minutes' })
    callMapTool(ops, 'link_nodes', { from: 'orch', to: 'pg', timing: 'async', schedule: null })
    expect(state.project.edges.find((e) => e.from === 'orch')).toMatchObject({ kind: 'job', timing: 'async', notes: 'rollups' })
    expect(state.project.edges.find((e) => e.from === 'orch')!.schedule).toBeUndefined()
    expect(() => callMapTool(ops, 'link_nodes', { from: 'orch', to: 'pg', kind: 'carrier-pigeon' })).toThrow(/isn't a kind/)
  })

  it('saves a flow of real nodes, replaces it by title, and deletes it', () => {
    const { ops, state } = setup()
    const flow = { title: 'How orders are stored', steps: [{ from: 'orch', to: 'pg', label: 'INSERT order', kind: 'database', timing: 'realtime' }, { from: 'demo', to: 'orch', label: 'POST /orders' }] }
    const out = callMapTool(ops, 'save_flow', flow) as { saved: { id: string; steps: number; nodes: number }; replaced: boolean; warnings: string[] }
    expect(out.saved).toMatchObject({ id: 'how-orders-are-stored', steps: 2, nodes: 3 })
    expect(out.replaced).toBe(false)
    expect(out.warnings).toEqual([expect.stringMatching(/no line from demo to orch/)])
    expect((callMapTool(ops, 'save_flow', { ...flow, summary: 'Again.' }) as { replaced: boolean }).replaced).toBe(true)
    expect(state.flows).toHaveLength(1)
    expect(() => callMapTool(ops, 'save_flow', { title: 'x', steps: [{ from: 'orch', to: 'nowhere', label: 'y' }] })).toThrow(/"nowhere" isn't a node on the map/)
    expect(callMapTool(ops, 'get_flows', {})).toEqual({ flows: [expect.objectContaining({ id: 'how-orders-are-stored', title: 'How orders are stored' })] })
    callMapTool(ops, 'delete_flow', { id: 'how-orders-are-stored' })
    expect(state.flows).toEqual([])
  })

  it('shows a flow on the fly without saving it, and keeps a star when a flow is edited', () => {
    const { ops, state } = setup()
    const flow = { title: 'Orders', steps: [{ from: 'orch', to: 'pg', label: 'INSERT order' }] }
    const out = callMapTool(ops, 'show_flow', flow) as { saved: boolean }
    expect(out.saved).toBe(false)
    expect(state.draft).toMatchObject({ id: 'draft', draft: true, title: 'Orders' })
    expect(state.flows).toEqual([])
    expect(callMapTool(ops, 'get_flows', {})).toMatchObject({ flows: [], shownNotSaved: { title: 'Orders' } })
    expect(callMapTool(ops, 'get_flows', { id: 'draft' })).toMatchObject({ title: 'Orders' })
    callMapTool(ops, 'save_flow', { ...flow, favorite: true })
    callMapTool(ops, 'save_flow', { ...flow, summary: 'Edited.' })
    expect(state.flows[0]).toMatchObject({ id: 'orders', favorite: true, summary: 'Edited.' })
  })

  it('gives a database its schema, in parts, and clears it', () => {
    const { ops, state } = setup()
    const out = callMapTool(ops, 'set_node_schema', {
      id: 'pg',
      schema: { kind: 'relational', source: 'migrate.js', tables: [{ name: 'members', columns: [{ name: 'user_id', references: { table: 'users' } }] }] }
    }) as { saved: unknown; warnings: string[] }
    expect(out.saved).toEqual({ node: 'Postgres', kind: 'relational', tables: 1 })
    expect(out.warnings).toEqual(['members.user_id references "users", which isn\'t in the schema.'])
    callMapTool(ops, 'set_node_schema', { id: 'pg', mode: 'merge', schema: { kind: 'relational', tables: [{ name: 'users', columns: [{ name: 'id', pk: true }] }] } })
    expect((state.schemas.pg as Extract<NodeSchema, { kind: 'relational' }>).tables.map((t) => t.name)).toEqual(['members', 'users'])
    expect(callMapTool(ops, 'get_node', { id: 'pg' })).toMatchObject({ schema: { kind: 'relational', count: 2 } })
    expect(() => callMapTool(ops, 'set_node_schema', { id: 'pg', schema: { kind: 'graph' } })).toThrow(/can't be used/)
    callMapTool(ops, 'clear_node_schema', { id: 'pg' })
    expect(callMapTool(ops, 'get_node_schema', { id: 'pg' })).toMatchObject({ none: expect.stringMatching(/no schema/) })
  })

  it('moves a node to the top row by who reaches it, and removes one', () => {
    const { ops, state } = setup()
    callMapTool(ops, 'update_node', { id: 'pg', group: 'who-ai', stack: ['Neon'] })
    expect(state.project.sections.find((s) => s.id === 'pg')).toMatchObject({ layer: 'public', audience: 'ai', tech: { stack: ['Neon'] } })
    callMapTool(ops, 'remove_node', { id: 'pg' })
    expect(state.project.sections.find((s) => s.id === 'pg')!.enabled).toBe(false) // detected: turned off, not deleted
    expect(state.project.edges).toEqual([])
  })
})

describe('environments over MCP', () => {
  it('sets which environments a node and a line are in, and links a node to Sentry', () => {
    const { ops, state } = setup()
    expect(callMapTool(ops, 'set_environments', { id: 'demo', in: ['default', 'uat'] })).toEqual({ node: 'Demo', in: ['Production', 'UAT'] })
    expect(state.project.sections.find((c) => c.id === 'demo')?.notIn).toEqual(['dev'])
    callMapTool(ops, 'set_environments', { from: 'orch', to: 'pg', in: ['default'] })
    expect(state.project.edges[0].notIn).toEqual(['uat', 'dev'])
    callMapTool(ops, 'set_environments', { id: 'demo' }) // every one again
    expect(state.project.sections.find((c) => c.id === 'demo')?.notIn).toBeUndefined()
    expect(() => callMapTool(ops, 'set_environments', { id: 'demo', in: ['staging'] })).toThrow(/No environment staging/)
    callMapTool(ops, 'link_node_to_sentry', { id: 'orch', project: 'acme-web', filter: 'transaction:/app/*' })
    expect(state.project.sections.find((c) => c.id === 'orch')?.resources).toEqual([{ provider: 'sentry', kind: 'project', id: 'acme-web', filter: 'transaction:/app/*' }])
    callMapTool(ops, 'link_node_to_sentry', { id: 'orch', project: '' })
    expect(state.project.sections.find((c) => c.id === 'orch')?.resources).toBeUndefined()
  })
})

describe('the configuration over MCP', () => {
  it('reads it all in one place', () => {
    const { ops } = setup()
    const c = callMapTool(ops, 'get_configuration', {}) as { name: string; environments: { id: string }[]; extensions: { id: string; on: boolean; required?: boolean }[]; sentry: { connected: boolean } }
    expect(c.name).toBe('P')
    expect(c.environments.map((e) => e.id)).toEqual(['default', 'uat', 'dev'])
    expect(c.extensions.filter((e) => e.on).map((e) => e.id)).toEqual(['code', 'testing', 'playwright', 'unit', 'pages', 'nextjs', 'aspnet', 'sitemap'])
    expect(c.sentry).toEqual({ connected: false })
  })
  it('adds deployments, puts nodes in them, and builds addresses from them', () => {
    const { ops, state } = setup()
    const r = callMapTool(ops, 'set_deployment', { name: 'Orchestrator app', host: 'Vercel', urls: { default: 'https://app.acme.com/' }, nodes: ['orch', 'demo'] }) as { deployment: { id: string } }
    expect(r.deployment.id).toBe('orchestrator-app')
    expect(state.project.sections.filter((c) => c.deployments?.includes('orchestrator-app')).map((c) => c.id)).toEqual(['orch', 'demo'])
    callMapTool(ops, 'set_node_url', { id: 'demo', path: 'demo' })
    expect(callMapTool(ops, 'get_node', { id: 'demo' })).toMatchObject({ deployments: ['orchestrator-app'], path: '/demo', address: { url: 'https://app.acme.com/demo', from: 'deployment orchestrator-app' } })
    // nodes is the whole list: demo leaves it
    callMapTool(ops, 'set_deployment', { id: 'orchestrator-app', nodes: ['orch'] })
    expect(state.project.sections.find((c) => c.id === 'demo')?.deployments).toBeUndefined()
    expect(() => callMapTool(ops, 'set_deployment', { id: 'nope' })).toThrow(/No deployment "nope"/)
    expect(() => callMapTool(ops, 'set_deployment', { name: 'X', urls: { qa: 'https://x' } })).toThrow(/No environment "qa"/)
    callMapTool(ops, 'remove_deployment', { id: 'orchestrator-app' })
    expect(state.project.deployments).toEqual([])
    expect(state.project.sections.find((c) => c.id === 'orch')?.deployments).toBeUndefined()
  })
  it('says which active plugins need configuration before they run', () => {
    const { ops } = setup()
    callMapTool(ops, 'set_extensions', { on: ['sentry', 'screenshots'] })
    const ext = (o: typeof ops): Record<string, string | undefined> =>
      Object.fromEntries((callMapTool(o, 'get_configuration', {}) as { extensions: { id: string; needsConfiguration?: string }[] }).extensions.map((e) => [e.id, e.needsConfiguration]))
    const before = ext({ ...ops, connected: () => false })
    expect(before.sentry).toMatch(/not connected to Sentry/)
    expect(before.errors).toBeUndefined()
    // a web app's address is per node: it shows on the node, not here
    expect(before.screenshots).toBeUndefined()
    const after = ext({ ...ops, connected: () => true })
    expect(after.sentry).toBeUndefined()
  })
  it('renames the workspace and defines the environment stack, keeping ids and dropping what pointed at a removed one', () => {
    const { ops, state } = setup()
    callMapTool(ops, 'rename_workspace', { name: 'Acme' })
    expect(state.project.name).toBe('Acme')
    callMapTool(ops, 'set_environments', { id: 'demo', in: ['default'] }) // not in uat or dev
    const r = callMapTool(ops, 'set_environment_stack', { environments: [{ id: 'default', name: 'Prod' }, { name: 'Staging', sentry: 'staging' }, { id: 'dev', name: 'Dev', sentry: null }] }) as { dropped: string[] }
    expect(state.project.environments).toEqual([{ id: 'default', name: 'Prod', sentry: 'production' }, { id: 'staging', name: 'Staging', sentry: 'staging' }, { id: 'dev', name: 'Dev' }])
    expect(r.dropped).toEqual(['UAT'])
    expect(state.project.sections.find((c) => c.id === 'demo')?.notIn).toEqual(['dev'])
    expect(() => callMapTool(ops, 'set_environment_stack', { environments: [{ id: 'qa', name: 'QA' }] })).toThrow(/No environment "qa" to keep/)
  })
  it('turns extensions on and off, never a required one', () => {
    const { ops, state } = setup()
    expect(callMapTool(ops, 'set_extensions', { on: ['errors'], off: ['playwright'] })).toEqual({ on: ['code', 'testing', 'unit', 'pages', 'nextjs', 'aspnet', 'sitemap', 'errors'], off: ['playwright', 'screenshots', 'cost', 'performance', 'sentry'] })
    expect(state.project.extensions).toEqual({ off: ['playwright'], on: ['errors'] })
    callMapTool(ops, 'set_extensions', { on: ['playwright'], off: ['errors'] })
    expect(state.project.extensions).toEqual({})
    expect(() => callMapTool(ops, 'set_extensions', { off: ['testing'] })).toThrow(/can't be turned off/)
  })
  it('sets and removes test-kind rules, one per folder', () => {
    const { ops, state } = setup()
    callMapTool(ops, 'set_test_kind_rule', { path: './tests/smoke/', kind: 'smoke' })
    callMapTool(ops, 'set_test_kind_rule', { path: 'tests/smoke', kind: 'regression', node: 'orch' })
    expect(state.project.kindRules).toEqual([{ path: 'tests/smoke', kind: 'regression', section: 'orch', source: 'set over MCP' }])
    callMapTool(ops, 'remove_test_kind_rule', { path: 'tests/smoke' })
    expect(state.project.kindRules).toEqual([])
  })
  it('hides a line found from tests instead of refusing, and link_nodes shows it again', () => {
    const { ops, state } = setup()
    const snap = ops.snapshot()!
    snap.edges.push({ from: 'demo', to: 'pg', auto: true })
    expect(callMapTool(ops, 'unlink_nodes', { from: 'demo', to: 'pg' })).toMatchObject({ hidden: { from: 'demo', to: 'pg' } })
    expect(state.layout.hidden).toEqual(['demo>pg'])
    callMapTool(ops, 'link_nodes', { from: 'demo', to: 'pg' })
    expect(state.layout.hidden).toEqual([])
  })
})

describe('what Claude asked to see and change', () => {
  it('get_map has the deployments, environments, where it was read from, and the nodes off the map', () => {
    const { ops } = setup()
    callMapTool(ops, 'set_deployment', { name: 'App', host: 'Vercel', urls: { default: 'https://app.acme.com' }, nodes: ['orch'] })
    const map = callMapTool(ops, 'get_map', {}) as Record<string, any>
    expect(map.deployments).toEqual([{ id: 'app', name: 'App', host: 'Vercel', urls: { default: 'https://app.acme.com' }, nodes: ['orch'] }])
    expect(map.nodes.find((n: { id: string }) => n.id === 'orch').deployments).toEqual(['app'])
    expect(map.environments.map((e: { id: string }) => e.id)).toEqual(['default', 'uat', 'dev'])
    expect(map.source.readAt).toBe(new Date(1).toISOString())
    expect(map.offMap.nodes).toEqual([{ id: 'feat', name: 'Orchestrator · billing' }])
  })
  it('get_node gives only the fields asked for, and every environment’s address', () => {
    const { ops } = setup()
    callMapTool(ops, 'set_deployment', { name: 'App', urls: { default: 'https://app.acme.com', dev: 'http://localhost:3000' }, nodes: ['orch'] })
    const n = callMapTool(ops, 'get_node', { id: 'orch', fields: ['deployments'] }) as Record<string, unknown>
    expect(Object.keys(n).sort()).toEqual(['address', 'addresses', 'deployments', 'id', 'name', 'stack', 'type'])
    expect(n.addresses).toEqual({ default: { url: 'https://app.acme.com', from: 'deployment app' }, dev: { url: 'http://localhost:3000', from: 'deployment app' } })
    expect(() => callMapTool(ops, 'get_node', { id: 'orch', fields: ['nope'] })).toThrow(/No field nope/)
  })
  it('says what a pipeline ships, and adds one with no workflow file', () => {
    const { ops, state } = setup()
    const wf = { id: 'wf:main:.github/workflows/ci.yml', repo: 'main', file: '.github/workflows/ci.yml', name: 'CI', triggers: [], paths: [], jobs: [], deploys: [], touches: [], everything: true, kind: 'checks' as const }
    ops.pipelines = () => [wf]
    callMapTool(ops, 'set_deployment', { name: 'App', host: 'Vercel', nodes: ['orch'] })
    callMapTool(ops, 'set_pipeline', { id: wf.id, environments: ['uat'] })
    const r = callMapTool(ops, 'set_pipeline', { name: 'Vercel production', trigger: 'Push → main', deployments: ['app'], environments: ['default'], nodes: ['orch'] }) as { pipeline: { id: string } }
    expect(r.pipeline.id).toBe('wf:vercel-production')
    expect(state.project.pipelines).toEqual([
      { id: wf.id, environments: ['uat'] },
      { id: 'wf:vercel-production', name: 'Vercel production', trigger: 'Push → main', deployments: ['app'], environments: ['default'], nodes: ['orch'] }
    ])
    expect(() => callMapTool(ops, 'set_pipeline', { id: wf.id, environments: ['prod'] })).toThrow(/No environment "prod"/)
    callMapTool(ops, 'remove_pipeline', { id: wf.id })
    expect(state.project.pipelines?.map((p) => p.id)).toEqual(['wf:vercel-production'])
  })
})

describe('a workspace with no environments yet', () => {
  it('has none until they are set, and the first one set keeps the data filed under default', () => {
    const { ops, state } = setup()
    state.project = { ...state.project, environments: [] }
    expect((callMapTool(ops, 'get_map', {}) as { environments: unknown[] }).environments).toEqual([])
    callMapTool(ops, 'set_environment_stack', { environments: [{ name: 'Production' }, { name: 'Dev' }] })
    expect(state.project.environments?.map((e) => e.id)).toEqual(['default', 'dev'])
  })
})
