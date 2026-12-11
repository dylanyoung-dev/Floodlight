import { describe, expect, it } from 'vitest'
import type { MapLayout, ProjectConfig, Snapshot } from '../shared/types'
import { emptyLayout } from '../shared/types'
import { callMapTool, type MapOps } from './mapTools'

function setup(): { ops: MapOps; state: { project: ProjectConfig; layout: MapLayout } } {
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
      createdAt: 0
    } as ProjectConfig,
    layout: emptyLayout()
  }
  const snap: Snapshot = { project: 'p', repo: 'P', repoPath: '/r', takenAt: 1, surfaces: [{ id: 'orch', name: 'Orchestrator', layer: 'public', tests: { unit: 10 }, coverage: { files: 4, tested: 3 } }, { id: 'demo', name: 'Demo', layer: 'public', audience: 'customers', tests: {} }], edges: [{ from: 'orch', to: 'pg' }], gaps: [] }
  const ops: MapOps = {
    project: () => state.project,
    snapshot: () => snap,
    layout: () => state.layout,
    saveProject: (c) => ((state.project = c), { ok: true, config: c }),
    saveLayout: (l) => void (state.layout = l)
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

  it('moves a node to the top row by who reaches it, and removes one', () => {
    const { ops, state } = setup()
    callMapTool(ops, 'update_node', { id: 'pg', group: 'who-ai', stack: ['Neon'] })
    expect(state.project.sections.find((s) => s.id === 'pg')).toMatchObject({ layer: 'public', audience: 'ai', tech: { stack: ['Neon'] } })
    callMapTool(ops, 'remove_node', { id: 'pg' })
    expect(state.project.sections.find((s) => s.id === 'pg')!.enabled).toBe(false) // detected: turned off, not deleted
    expect(state.project.edges).toEqual([])
  })
})
