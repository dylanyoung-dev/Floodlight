import { afterEach, describe, expect, it, vi } from 'vitest'
import { TOOLS, actions, addAction, describeAction, problems, runAction, searchActions, type ActionOps } from './actions'
import { callMapTool } from './mapTools'
import { setup } from './mapTools.fixture'
import { WORKSPACE_TOOL_NAMES, callWorkspaceTool, type WorkspaceOps } from './workspaceTools'

// The map fixture with a workspace around it: one repo, nothing cloned, reads answered from the fixture.
function both(): { ops: ActionOps; state: ReturnType<typeof setup>['state'] } {
  const { ops, state } = setup()
  const repo = { id: 'main', name: 'r', url: 'https://github.com/acme/r', mode: 'readonly' as const, clonedHere: null, mapped: true, nodes: 3 }
  const ws: WorkspaceOps = {
    info: () => ({ workspace: { id: 'p', name: state.project.name, file: 'p.json', version: 1, unsaved: false }, repos: [repo], environments: state.project.environments ?? [], device: 'here', knownWorkspaces: [] }),
    createWorkspace: (name) => ({ id: `w-${name}`, file: `${name}.json` }),
    addRepository: (r) => ({ ...repo, id: 'added', url: r.url, mode: r.mode }),
    setRepository: (id, p) => ({ ...repo, id, ...(p.name ? { name: p.name } : {}), ...(p.branch ? { branch: p.branch } : {}) }),
    recordRead: () => undefined,
    latestCommit: async () => {
      throw new Error("git here can't reach it")
    },
    pinLatest: async (id) => ({ ...repo, id, commit: 'b'.repeat(40) }),
    codeOf: async () => {
      throw new Error('No code for that repo on this device.')
    },
    readNow: async () => ops.snapshot(),
    saveChanges: () => ({ saved: 1 }),
    openPullRequest: async () => 'https://github.com/acme/r/pull/1',
    workspaces: () => [{ id: 'p', name: 'P', open: true }, { id: 'q', name: 'AmplifyUP' }],
    openWorkspace: (id) => ({ id, name: id })
  }
  return { ops: { ...ops, ...ws }, state }
}

// The fixture with one of everything to change or remove: a deployment, a group, a rule, a pipeline note, a flow, a schema.
async function seeded(): Promise<ReturnType<typeof both>> {
  const b = both()
  const call = (n: string, a: Record<string, unknown>): unknown => direct(b.ops, n, a)
  call('set_deployment', { name: 'Web app', nodes: ['orch'] })
  call('create_group', { label: 'Storage' })
  call('set_test_kind_rule', { path: 'tests/smoke', kind: 'smoke' })
  call('set_pipeline', { name: 'Vercel git' })
  call('save_flow', { title: 'Reads', steps: [{ from: 'orch', to: 'pg', label: 'reads' }] })
  call('set_node_schema', { id: 'pg', schema: { kind: 'relational', tables: [{ name: 'plans', columns: [{ name: 'id' }] }] } })
  return b
}

// Arguments that fit the fixture, for the actions whose examples name things it doesn't have.
const HERE: Record<string, Record<string, unknown>> = {
  get_node: { id: 'orch', fields: ['links', 'deployments'] },
  update_node: { id: 'orch', blurb: 'Runs it all.', stack: ['Next.js'] },
  remove_node: { id: 'demo' },
  set_node_url: { id: 'orch', path: '/api' },
  link_node_to_sentry: { id: 'orch', project: 'acme-api' },
  link_nodes: { from: 'demo', to: 'pg', kind: 'database' },
  unlink_nodes: { from: 'orch', to: 'pg' },
  update_group: { id: 'g-storage', label: 'Data stores' },
  delete_group: { id: 'g-storage' },
  set_deployment: { id: 'web-app', host: 'Vercel', urls: { default: 'https://app.acme.com' }, nodes: ['orch', 'demo'] },
  remove_deployment: { id: 'web-app' },
  set_environments: { id: 'orch', in: ['default'] },
  set_pipeline: { name: 'Previews', trigger: 'Pull request', deployments: ['web-app'], environments: ['default'] },
  remove_pipeline: { id: 'wf:vercel-git' },
  group_schema: { id: 'pg', groups: { Billing: ['plans'] } },
  save_flow: { title: 'Writes', steps: [{ from: 'orch', to: 'pg', label: 'writes' }] },
  show_flow: { title: 'Writes', steps: [{ from: 'orch', to: 'pg', label: 'writes' }] },
  delete_flow: { id: 'reads' },
  create_workspace: { name: 'Acme' },
  add_repository: { url: 'https://github.com/acme/billing', mode: 'watched' },
  set_repository: { repo: 'main', branch: 'main' },
  set_plugin_rules: { repo: 'main', plugin: 'testing', rules: [{ path: 'tests/e2e', kind: 'e2e' }] }
}
// These need what a test has no stand-in for (a clone, git, a browser, Sentry), so they fail, the same way both ways.
const NEEDS_DEVICE = ['take_screenshots', 'connect_service', 'repo_tree', 'read_file', 'open_pull_request']

const direct = (ops: ActionOps, name: string, a: Record<string, unknown>): unknown => (WORKSPACE_TOOL_NAMES.has(name) ? callWorkspaceTool(ops, name, a) : callMapTool(ops, name, a))
const outcome = async (f: () => unknown): Promise<unknown> => {
  try {
    return { ok: await f() }
  } catch (err) {
    return { error: (err as Error).message }
  }
}
const names = (q: string): string[] => (searchActions(q) as { actions: { name: string }[] }).actions.map((a) => a.name)

describe('the tools a client sees', () => {
  it('are only get_map, search_actions, describe_action and run_action', () => {
    expect(TOOLS.map((t) => t.name)).toEqual(['get_map', 'search_actions', 'describe_action', 'run_action'])
  })

  it('find, describe and run an action added after the session started', async () => {
    const listed = JSON.stringify(TOOLS)
    addAction({ name: 'count_nodes', kind: 'nodes', summary: 'How many nodes the map has.', description: 'Counts the nodes.', keywords: ['count', 'tally'], inputSchema: { type: 'object', properties: {} }, returns: '{ nodes }', example: {}, run: (ops) => ({ nodes: ops.project()!.sections.length }) })
    expect(JSON.stringify(TOOLS)).toBe(listed)
    expect(names('tally')).toEqual(['count_nodes'])
    expect(describeAction('count_nodes')).toMatchObject({ name: 'count_nodes', returns: '{ nodes }' })
    expect(await runAction(both().ops, 'count_nodes', {})).toEqual({ nodes: 4 })
  })
})

describe('search_actions', () => {
  it('finds the deployment and environment actions by any of their words', () => {
    for (const q of ['deployment', 'deploy', 'hosting', 'environment']) {
      const found = names(q)
      for (const n of ['set_deployment', 'remove_deployment', 'set_environment_stack', 'set_environments']) expect(found, q).toContain(n)
    }
  })

  it('finds rescan by rescan, refresh and reload', () => {
    for (const q of ['rescan', 'refresh', 'reload']) expect(names(q), q).toContain('rescan')
  })

  it('finds link_nodes by link, connect and edge', () => {
    for (const q of ['link', 'connect', 'edge']) expect(names(q), q).toContain('link_nodes')
    expect(names('edge')[0]).toBe('link_nodes')
  })

  it('matches names and summaries, and ranks the closest first', () => {
    expect(names('create node')[0]).toBe('create_node')
    expect(names('pipeline')).toEqual(expect.arrayContaining(['get_pipelines', 'set_pipeline', 'remove_pipeline']))
  })

  it('lists every action by kind for an empty query', () => {
    const r = searchActions('') as { kinds: { kind: string; actions: { name: string }[] }[] }
    expect(r.kinds.map((k) => k.kind)).toEqual(expect.arrayContaining(['map', 'nodes', 'links', 'groups', 'deployments', 'environments', 'rescan', 'CI/CD']))
    expect(r.kinds.flatMap((k) => k.actions.map((a) => a.name)).sort()).toEqual(actions().map((a) => a.name).sort())
  })

  it('says so when nothing matches', () => {
    expect(searchActions('zzqx')).toMatchObject({ actions: [], note: expect.stringMatching(/empty query/) })
  })
})

describe('describe_action', () => {
  it('gives the strict schema, what it returns and an example call', () => {
    const d = describeAction('update_node') as { arguments: { additionalProperties: boolean; required: string[]; properties: Record<string, unknown> }; returns: string; example: { tool: string; arguments: { name: string } } }
    expect(d.arguments.additionalProperties).toBe(false)
    expect(d.arguments.required).toEqual(['id'])
    expect(d.arguments.properties).toHaveProperty('stack')
    expect(d.returns).toBeTruthy()
    expect(d.example).toMatchObject({ tool: 'run_action', arguments: { name: 'update_node' } })
  })

  it("has every action's example pass its own checks", () => {
    for (const a of actions()) expect(problems(a, a.example), a.name).toEqual([])
  })

  it('suggests close names for an unknown one', () => {
    expect(() => describeAction('link_node')).toThrow(/No action "link_node". Did you mean: .*link_nodes/)
  })
})

describe('run_action checks arguments strictly', () => {
  it('refuses a field the action does not take, naming it, and saves nothing', async () => {
    const { ops, state } = both()
    const before = JSON.stringify(state.project)
    await expect(runAction(ops, 'update_node', { id: 'orch', deployments: ['web'] })).rejects.toThrow(/"deployments" isn't a field it takes/)
    expect(JSON.stringify(state.project)).toBe(before)
  })

  it('refuses a wrong type and a missing required field, naming each', async () => {
    const { ops } = both()
    await expect(runAction(ops, 'update_node', { id: 'orch', stack: 'Next.js' })).rejects.toThrow(/"stack" should be an array of strings, not string/)
    await expect(runAction(ops, 'link_nodes', { from: 'orch' })).rejects.toThrow(/"to" is required/)
    await expect(runAction(ops, 'link_nodes', { from: 'orch', to: 'pg', timing: 'later' })).rejects.toThrow(/"timing" can't be "later"/)
    await expect(runAction(ops, 'get_node', 'orch')).rejects.toThrow(/arguments should be an object/)
  })

  it('checks inside lists and objects too', async () => {
    const { ops } = both()
    await expect(runAction(ops, 'save_flow', { title: 'T', steps: [{ from: 'orch', to: 'pg', label: 'reads', how: 'sql' }] })).rejects.toThrow(/"steps\[0\].how" isn't a field of steps\[0\]/)
    await expect(runAction(ops, 'set_deployment', { name: 'Web', urls: { default: 3 } })).rejects.toThrow(/"urls.default" should be string or null/)
    await expect(runAction(ops, 'set_environment_stack', { environments: [{}] })).rejects.toThrow(/"environments\[0\].name" is required/)
  })

  it('keeps open schemas open: a schema and plugin rules take any shape', async () => {
    const { ops } = both()
    const set = await runAction(ops, 'set_node_schema', { id: 'pg', schema: { kind: 'relational', tables: [{ name: 'users', columns: [{ name: 'id', pk: true }] }] } })
    expect(set).toMatchObject({ saved: { node: 'Postgres', tables: 1 } })
  })
})

describe('every action through run_action', () => {
  afterEach(() => vi.useRealTimers())
  it('works as its own tool did: the same answer or error, and the same changes', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-14T12:00:00Z'))
    for (const a of actions().filter((x) => !x.run)) {
      const args = HERE[a.name] ?? a.example
      expect(problems(a, args), a.name).toEqual([])
      const one = await seeded()
      const two = await seeded()
      const via = await outcome(() => runAction(one.ops, a.name, args))
      const was = await outcome(() => direct(two.ops, a.name, args))
      expect(JSON.stringify(via), a.name).toBe(JSON.stringify(was))
      expect(JSON.stringify(one.state), a.name).toBe(JSON.stringify(two.state))
      expect('ok' in (via as object), `${a.name}: ${JSON.stringify(via)}`).toBe(!NEEDS_DEVICE.includes(a.name))
    }
  })

  it('runs the map, node, link, group, deployment, environment and rescan actions', async () => {
    const { ops, state } = both()
    const run = (n: string, a: Record<string, unknown> = {}): Promise<unknown> => runAction(ops, n, a)
    expect(await run('get_map')).toHaveProperty('groups')
    expect(await run('get_node_types')).toHaveProperty('types')
    expect(await run('get_node', { id: 'orch', fields: ['links'] })).toMatchObject({ id: 'orch', name: 'Orchestrator' })
    const id = ((await run('create_node', { name: 'Billing API', group: 'interfaces', type: 'API' })) as { created: { id: string } }).created.id
    await run('update_node', { id, blurb: 'Bills.' })
    expect(state.project.sections.find((s) => s.id === id)?.blurb).toBe('Bills.')
    await run('link_nodes', { from: id, to: 'pg', kind: 'database' })
    expect(state.project.edges.some((e) => e.from === id && e.to === 'pg')).toBe(true)
    await run('unlink_nodes', { from: id, to: 'pg' })
    expect(state.project.edges.some((e) => e.from === id && e.to === 'pg')).toBe(false)
    const g = ((await run('create_group', { label: 'Storage', nodes: ['pg'] })) as { created: { id: string } }).created.id
    await run('update_group', { id: g, label: 'Data stores' })
    await run('delete_group', { id: g })
    expect(state.layout.groups).toEqual([])
    const d = ((await run('set_deployment', { name: 'Web', host: 'Vercel', urls: { default: 'https://app.acme.com' }, nodes: ['orch'] })) as { deployment: { id: string } }).deployment.id
    await run('set_environments', { id: 'orch', in: ['default'] })
    await run('set_environment_stack', { environments: [{ id: 'default', name: 'Production' }] })
    await run('remove_deployment', { id: d })
    expect(state.project.deployments ?? []).toEqual([])
    expect(await run('rescan')).toMatchObject({ nodes: 2 })
    await run('remove_node', { id })
    expect(state.project.sections.some((s) => s.id === id)).toBe(false)
  })
})
