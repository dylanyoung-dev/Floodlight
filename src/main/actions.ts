import { MAP_TOOLS, callMapTool, type MapOps } from './mapTools'
import { WORKSPACE_TOOLS, WORKSPACE_TOOL_NAMES, callWorkspaceTool, type WorkspaceOps } from './workspaceTools'

// Floodlight's actions, behind four MCP tools that never change (get_map, search_actions,
// describe_action, run_action). A client loads its tool list once, when its session starts; the
// actions live here, in the app, so one added in an update is found and run by a session that started
// before it, without a restart. Each action has a kind, keywords for search, what it returns and an
// example call; run_action checks its arguments strictly against its schema.

type Args = Record<string, unknown>
type Schema = Record<string, unknown>
export type ActionOps = MapOps & WorkspaceOps

export const KINDS = ['map', 'nodes', 'links', 'groups', 'deployments', 'environments', 'rescan', 'CI/CD', 'schemas', 'flows', 'workspace', 'repos', 'configuration'] as const
export type ActionKind = (typeof KINDS)[number]

export interface Action {
  name: string
  kind: ActionKind
  summary: string
  description: string
  keywords: string[]
  inputSchema: Schema
  returns: string
  example: Args
  run?: (ops: ActionOps, a: Args) => unknown // its own; else the map or workspace tool of the same name
}

// Words that should find the deployment and environment actions, whichever is asked about.
const SHIPPING = ['deployment', 'deploy', 'hosting', 'host', 'environment', 'env', 'ship', 'release', 'production', 'staging', 'uat', 'dev', 'vercel', 'aws', 'cloudflare']

type Meta = Pick<Action, 'kind' | 'summary' | 'keywords' | 'returns' | 'example'>
const META: Record<string, Meta> = {
  get_map: { kind: 'map', summary: 'The whole map: groups, nodes, lines, environments, deployments, and where it was read from.', keywords: ['map', 'overview', 'architecture', 'diagram', 'everything', 'nodes', 'lines'], returns: '{ groups, nodes, lines, environments, deployments, source, offMap }', example: {} },
  get_node_types: { kind: 'map', summary: 'The node types and services a node can be, the layers, and what each group means.', keywords: ['type', 'types', 'stack', 'catalog', 'services', 'layers', 'icons'], returns: '{ types, services, layers, groups }', example: {} },
  get_guidance: { kind: 'map', summary: 'How to map repos into Floodlight (the mapping skill), with the current settings.', keywords: ['guidance', 'skill', 'onboard', 'onboarding', 'how', 'steps', 'instructions', 'help', 'refresh'], returns: 'Markdown: your task, the settings, then the skill.', example: { task: 'onboard' } },

  get_node: { kind: 'nodes', summary: 'One node in full, or only the fields asked for.', keywords: ['node', 'details', 'inspect', 'read', 'section', 'component', 'service', 'address'], returns: '{ id, name, type, stack, address, addresses, …fields }', example: { id: 'web', fields: ['links', 'deployments'] } },
  create_node: { kind: 'nodes', summary: 'Add a node to the map.', keywords: ['node', 'add', 'new', 'create', 'section', 'component', 'service', 'app', 'database'], returns: '{ created: node }', example: { name: 'Billing API', group: 'interfaces', type: 'API', stack: ['Cloudflare Workers'], repo: 'main' } },
  update_node: { kind: 'nodes', summary: 'Change a node: name, group, type, stack, blurb, folders, imports, role.', keywords: ['node', 'edit', 'change', 'rename', 'move', 'update', 'stack', 'type', 'blurb'], returns: '{ updated: node }', example: { id: 'web', blurb: 'The customer site.', stack: ['Next.js', 'Vercel'] } },
  remove_node: { kind: 'nodes', summary: 'Take a node off the map, or delete it when it is gone from the code.', keywords: ['node', 'remove', 'delete', 'hide', 'drop'], returns: '{ removed, how }', example: { id: 'legacy-api' } },
  set_node_url: { kind: 'nodes', summary: "A node's address in an environment, or its path under its deployment's address.", keywords: ['url', 'address', 'path', 'link', ...SHIPPING], returns: '{ node, environment, url } or { node, path }', example: { id: 'api', path: '/api' } },
  take_screenshots: { kind: 'nodes', summary: "Take a picture of each of a web app's pages.", keywords: ['screenshot', 'screenshots', 'pages', 'picture', 'image', 'browser'], returns: 'The pages and their pictures.', example: { id: 'web' } },
  link_node_to_sentry: { kind: 'nodes', summary: 'Link a node to its Sentry project, for the Errors extension.', keywords: ['sentry', 'errors', 'monitoring', 'project'], returns: '{ node, project, filter? }', example: { id: 'api', project: 'acme-api' } },

  link_nodes: { kind: 'links', summary: 'Draw a line from one node to another, or describe one (kind, timing, endpoints, spec).', keywords: ['link', 'connect', 'edge', 'line', 'arrow', 'depends', 'dependency', 'calls', 'uses', 'relationship', 'api', 'queue', 'event'], returns: '{ linked } or { updated }: the line with its details.', example: { from: 'web', to: 'api', kind: 'api', label: 'REST' } },
  unlink_nodes: { kind: 'links', summary: 'Remove a line between two nodes (one found from tests is hidden).', keywords: ['unlink', 'disconnect', 'edge', 'line', 'link', 'remove', 'delete'], returns: '{ unlinked } or { hidden, note }', example: { from: 'web', to: 'api' } },

  create_group: { kind: 'groups', summary: 'Add a group of your own to the map, optionally moving nodes in.', keywords: ['group', 'add', 'new', 'cluster', 'box', 'organize'], returns: '{ created: { id, label, nodes } }', example: { label: 'Storage', nodes: ['pg'] } },
  update_group: { kind: 'groups', summary: 'Rename a group you added, or change its description.', keywords: ['group', 'rename', 'edit', 'change'], returns: '{ updated: group }', example: { id: 'g-storage', label: 'Data stores' } },
  delete_group: { kind: 'groups', summary: "Delete a group you added; its nodes go back to Floodlight's groups.", keywords: ['group', 'delete', 'remove'], returns: '{ deleted, nodesBack }', example: { id: 'g-storage' } },

  set_deployment: { kind: 'deployments', summary: 'Add or change a deployment: its host, base address per environment, and nodes.', keywords: SHIPPING, returns: '{ deployment, nodes }', example: { name: 'Web app', host: 'Vercel', urls: { default: 'https://app.acme.com' }, nodes: ['web'] } },
  remove_deployment: { kind: 'deployments', summary: 'Remove a deployment; its nodes stay on the map.', keywords: [...SHIPPING, 'remove', 'delete'], returns: '{ removed }', example: { id: 'web-app' } },

  set_environment_stack: { kind: 'environments', summary: "Define the workspace's environments, the whole list, top of the stack first.", keywords: [...SHIPPING, 'stack', 'stages'], returns: '{ environments, dropped? }', example: { environments: [{ name: 'Production', sentry: 'production' }, { name: 'Dev' }] } },
  set_environments: { kind: 'environments', summary: 'Say which environments a node or a line is in.', keywords: SHIPPING, returns: '{ node, in } or { line, in }', example: { id: 'web', in: ['default'] } },

  rescan: { kind: 'rescan', summary: "Read the workspace's repos again now and wait for it.", keywords: ['rescan', 'refresh', 'reload', 'reread', 'scan', 'sync', 'latest', 'reindex'], returns: '{ commit, branch, repos?, readAt, nodes, movedToLatest?, unchanged? }', example: { latest: true } },

  get_pipelines: { kind: 'CI/CD', summary: 'The CI/CD: workflows read from the repos and pipelines added by hand.', keywords: ['pipeline', 'pipelines', 'ci', 'cd', 'cicd', 'workflow', 'workflows', 'github', 'actions', 'build', ...SHIPPING], returns: '{ pipelines }', example: {} },
  set_pipeline: { kind: 'CI/CD', summary: 'Say what a pipeline ships (deployments, environments, nodes), or add one with no workflow file.', keywords: ['pipeline', 'ci', 'cd', 'cicd', 'workflow', 'build', ...SHIPPING], returns: '{ pipeline }', example: { name: 'Vercel git', trigger: 'Push → main', deployments: ['web-app'], environments: ['default'] } },
  remove_pipeline: { kind: 'CI/CD', summary: 'Remove a pipeline added by hand, or what was said about a workflow.', keywords: ['pipeline', 'ci', 'cd', 'workflow', 'remove', 'delete'], returns: '{ removed }', example: { id: 'wf:vercel-git' } },

  set_node_schema: { kind: 'schemas', summary: 'Give a node (a database) its schema: relational, document or key-value.', keywords: ['schema', 'database', 'tables', 'erd', 'columns', 'dynamodb', 'collections', 'model'], returns: '{ saved, warnings? }', example: { id: 'pg', schema: { kind: 'relational', tables: [{ name: 'users', columns: [{ name: 'id', type: 'uuid', pk: true }] }] } } },
  group_schema: { kind: 'schemas', summary: "Put a schema's tables in groups without sending it again.", keywords: ['schema', 'group', 'tables', 'domains', 'organize'], returns: '{ moved, notInSchema?, ungrouped, groups }', example: { id: 'pg', groups: { Billing: ['plans', 'invoices'] } } },
  get_node_schema: { kind: 'schemas', summary: "A node's schema.", keywords: ['schema', 'database', 'tables', 'read'], returns: 'The schema, or null.', example: { id: 'pg' } },
  clear_node_schema: { kind: 'schemas', summary: "Remove a node's schema.", keywords: ['schema', 'clear', 'remove', 'delete'], returns: '{ cleared }', example: { id: 'pg' } },

  save_flow: { kind: 'flows', summary: 'Save a flow: a question about the platform answered as numbered steps across the map.', keywords: ['flow', 'flows', 'sequence', 'steps', 'journey', 'question', 'save'], returns: '{ saved, replaced, warnings? }', example: { title: 'How data is ingested', steps: [{ from: 'web', to: 'api', label: 'POST /events' }] } },
  show_flow: { kind: 'flows', summary: 'Show a flow in the window at once, without saving it.', keywords: ['flow', 'show', 'draft', 'steps', 'sequence', 'answer'], returns: '{ shown, saved: false, warnings? }', example: { title: 'How a form is submitted', steps: [{ from: 'web', to: 'api', label: 'POST /forms' }] } },
  get_flows: { kind: 'flows', summary: 'The saved flows, or one in full.', keywords: ['flow', 'flows', 'list', 'read'], returns: '{ flows, shownNotSaved? } or one flow', example: {} },
  delete_flow: { kind: 'flows', summary: 'Delete a saved flow.', keywords: ['flow', 'delete', 'remove'], returns: '{ deleted }', example: { id: 'how-data-is-ingested' } },

  list_workspaces: { kind: 'workspace', summary: 'Every workspace this device knows, and which is open.', keywords: ['workspace', 'workspaces', 'list', 'projects'], returns: '{ workspaces }', example: {} },
  open_workspace: { kind: 'workspace', summary: 'Open another workspace (by id or name).', keywords: ['workspace', 'open', 'switch', 'project'], returns: '{ opened }', example: { id: 'AmplifyUP' } },
  create_workspace: { kind: 'workspace', summary: 'Make a new workspace, optionally mapping a repo from its URL.', keywords: ['workspace', 'new', 'create', 'project', 'repo'], returns: '{ created, repo?, tree?, next? }', example: { name: 'Acme', repo_url: 'https://github.com/acme/shop' } },
  get_settings: { kind: 'workspace', summary: "The open workspace, its repos and where they're cloned, its environments.", keywords: ['settings', 'workspace', 'repos', 'clone', 'info'], returns: '{ workspace, repos, environments, device, knownWorkspaces }', example: {} },
  rename_workspace: { kind: 'workspace', summary: 'Rename the open workspace.', keywords: ['workspace', 'rename', 'name'], returns: '{ renamed }', example: { name: 'Acme platform' } },
  save_changes: { kind: 'workspace', summary: 'Save the changes since the last save as one workspace version, with a note.', keywords: ['save', 'commit', 'version', 'changes', 'persist'], returns: '{ saved } or { unchanged }', example: { note: 'Mapped billing and linked it to the web app' } },
  save_map: { kind: 'workspace', summary: 'Save the map changes as one version, stamped with the commit of each read only repo.', keywords: ['save', 'commit', 'version', 'map', 'persist'], returns: '{ saved, commits }', example: { note: 'Mapped acme/shop' } },

  add_repository: { kind: 'repos', summary: 'Add a repo to the open workspace.', keywords: ['repo', 'repository', 'add', 'git', 'github', 'clone'], returns: '{ added, commit?, branch?, tree? }', example: { url: 'https://github.com/acme/billing', mode: 'readonly' } },
  set_repository: { kind: 'repos', summary: "Change a repo's name, branch, mode, or where it's cloned here.", keywords: ['repo', 'repository', 'branch', 'mode', 'clone', 'change'], returns: '{ updated }', example: { repo: 'billing', branch: 'main' } },
  repo_tree: { kind: 'repos', summary: "A repo's files and folders at the commit the workspace reads.", keywords: ['repo', 'tree', 'files', 'folders', 'list', 'browse', 'code'], returns: '{ repo, commit, path, entries, page, pages }', example: { repo: 'main', path: 'apps', depth: 2 } },
  read_file: { kind: 'repos', summary: "A file's text at the commit the workspace reads.", keywords: ['file', 'read', 'code', 'source', 'open'], returns: '{ repo, commit, path, lines, cut?, text }', example: { repo: 'main', path: 'package.json' } },
  record_read: { kind: 'repos', summary: "Record which commit a read only repo's snapshot was mapped from.", keywords: ['commit', 'record', 'snapshot', 'sha'], returns: '{ recorded }', example: { repo: 'main', commit: 'a1b2c3d' } },
  open_pull_request: { kind: 'repos', summary: "Open a watched repo's structure changes as a pull request.", keywords: ['pull', 'request', 'pr', 'github', 'watched'], returns: '{ pullRequest } or { nothing }', example: { repo: 'main', title: 'Update the Floodlight map' } },
  set_plugin_rules: { kind: 'repos', summary: "Store a plugin's rules for one repo (code paths, test kinds, page routes) and read again.", keywords: ['rules', 'plugin', 'paths', 'pages', 'routes', 'testing', 'owners'], returns: '{ saved, …what the runners found }', example: { repo: 'main', plugin: 'code', rules: { web: ['apps/web/'] } } },

  get_configuration: { kind: 'configuration', summary: "The workspace's configuration: name, environments, extensions, test-kind rules, Sentry.", keywords: ['configuration', 'config', 'settings', 'extensions', 'plugins', 'environment', 'environments'], returns: '{ name, environments, extensions, testKindRules, sentry }', example: {} },
  set_extensions: { kind: 'configuration', summary: 'Turn extensions on or off for the workspace.', keywords: ['extension', 'extensions', 'plugin', 'plugins', 'enable', 'disable'], returns: '{ on, off }', example: { on: ['screenshots'] } },
  set_test_kind_rule: { kind: 'configuration', summary: 'Say what kind of tests are under a folder.', keywords: ['test', 'tests', 'kind', 'rule', 'unit', 'e2e', 'smoke', 'regression'], returns: '{ rule, note }', example: { path: 'tests/smoke', kind: 'smoke' } },
  remove_test_kind_rule: { kind: 'configuration', summary: 'Remove the test-kind rule for a folder.', keywords: ['test', 'kind', 'rule', 'remove', 'delete'], returns: '{ removed }', example: { path: 'tests/smoke' } },
  connect_service: { kind: 'configuration', summary: "Ask the person to connect a plugin's outside service (Sentry) on this device.", keywords: ['connect', 'sentry', 'token', 'service', 'integration', 'credentials'], returns: '{ plugin, connected }', example: { plugin: 'sentry' } }
}

const registry = new Map<string, Action>()

export function addAction(a: Action): void {
  registry.set(a.name, a)
}

for (const t of [...MAP_TOOLS, ...WORKSPACE_TOOLS]) {
  const m = META[t.name]
  if (!m) throw new Error(`The action ${t.name} has no kind, keywords or example.`)
  addAction({ name: t.name, description: t.description, inputSchema: t.inputSchema as Schema, ...m })
}

export const actions = (): Action[] => [...registry.values()]

// ---- search ----

const STOP = new Set(['a', 'an', 'the', 'to', 'of', 'for', 'and', 'or', 'in', 'on', 'how', 'do', 'i', 'can', 'is', 'it', 'my', 'with', 'what', 'set'])
const words = (s: string): string[] => s.toLowerCase().split(/[^a-z0-9/]+/).filter((w) => w && !STOP.has(w))
const stem = (w: string): string => w.replace(/(ments?|ing|ed|es|s)$/, '') || w
const hits = (q: string, t: string): boolean => {
  if (q === t) return true
  const a = stem(q)
  const b = stem(t)
  if (a === b) return true
  return Math.min(a.length, b.length) >= 4 && (a.startsWith(b) || b.startsWith(a))
}

export function searchActions(query: string): unknown {
  const all = actions()
  const qs = words(query)
  if (!qs.length) return { kinds: KINDS.map((kind) => ({ kind, actions: all.filter((a) => a.kind === kind).map((a) => ({ name: a.name, summary: a.summary })) })).filter((k) => k.actions.length) }
  const scored = all
    .map((a) => {
      const name = a.name.split('_')
      const kind = words(a.kind)
      const summary = words(a.summary)
      let score = 0
      for (const q of qs) {
        if (a.name === q) score += 10
        if (name.some((t) => hits(q, t))) score += 4
        if (kind.some((t) => hits(q, t))) score += 3
        if (a.keywords.some((t) => hits(q, t))) score += 3
        if (summary.some((t) => hits(q, t))) score += 1
      }
      return { a, score }
    })
    .filter((x) => x.score > 0)
    .sort((x, y) => y.score - x.score)
  if (!scored.length) return { query, actions: [], note: 'Nothing matches. search_actions with an empty query lists every action.' }
  return { query, actions: scored.map(({ a }) => ({ name: a.name, summary: a.summary, kind: a.kind })) }
}

// ---- describe ----

// The schema as run_action enforces it: an object with named fields takes no others.
function strict(s: Schema): Schema {
  const out: Schema = { ...s }
  if (s.properties && typeof s.properties === 'object') {
    out.properties = Object.fromEntries(Object.entries(s.properties as Record<string, Schema>).map(([k, v]) => [k, strict(v)]))
    if (s.additionalProperties === undefined) out.additionalProperties = false
  }
  if (s.items && typeof s.items === 'object') out.items = strict(s.items as Schema)
  return out
}

function find(name: string): Action {
  const a = registry.get(name.trim())
  if (a) return a
  const like = (searchActions(name.replace(/_/g, ' ')) as { actions: { name: string }[] }).actions.slice(0, 5).map((x) => x.name)
  throw new Error(`No action "${name}".${like.length ? ` Did you mean: ${like.join(', ')}?` : ''} search_actions finds them.`)
}

export function describeAction(name: string): unknown {
  const a = find(name)
  return {
    name: a.name,
    kind: a.kind,
    summary: a.summary,
    description: a.description,
    arguments: strict(a.inputSchema),
    returns: a.returns,
    example: { tool: 'run_action', arguments: { name: a.name, arguments: a.example } }
  }
}

// ---- strict argument checks ----

const typeOf = (v: unknown): string => (v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v)
const fits = (v: unknown, t: string): boolean =>
  t === 'integer' ? Number.isInteger(v) : t === 'number' ? typeof v === 'number' && Number.isFinite(v) : t === 'object' ? typeOf(v) === 'object' : typeOf(v) === t

export function check(s: Schema, v: unknown, at: string, out: string[]): void {
  const types = s.type === undefined ? null : ([] as string[]).concat(s.type as string | string[])
  if (types && !types.some((t) => fits(v, t))) {
    const items = s.items as Schema | undefined
    const want = types.map((t) => (t === 'array' && items?.type ? `an array of ${items.type}s` : t === 'object' ? 'an object' : t === 'array' ? 'an array' : t)).join(' or ')
    out.push(`"${at}" should be ${want}, not ${typeOf(v)}.`)
    return
  }
  if (Array.isArray(s.enum) && !s.enum.includes(v as never)) {
    out.push(`"${at}" can't be ${JSON.stringify(v)}. It is one of: ${s.enum.map((x) => JSON.stringify(x)).join(', ')}.`)
    return
  }
  if (Array.isArray(v) && s.items) v.forEach((x, i) => check(s.items as Schema, x, `${at}[${i}]`, out))
  if (typeOf(v) === 'object' && (s.properties || s.additionalProperties !== undefined || s.required)) {
    const o = v as Args
    const props = (s.properties ?? {}) as Record<string, Schema>
    for (const k of (s.required as string[] | undefined) ?? []) if (o[k] === undefined) out.push(`"${at ? `${at}.` : ''}${k}" is required.`)
    for (const [k, x] of Object.entries(o)) {
      const path = at ? `${at}.${k}` : k
      if (x === undefined) continue
      if (props[k]) check(props[k], x, path, out)
      else if (s.additionalProperties && typeof s.additionalProperties === 'object') check(s.additionalProperties as Schema, x, path, out)
      else if (s.additionalProperties !== true && s.properties) out.push(`"${path}" isn't a field ${at ? `of ${at}` : 'it takes'}. Fields: ${Object.keys(props).join(', ') || 'none'}.`)
    }
  }
}

export function problems(a: Action, args: unknown): string[] {
  if (typeOf(args) !== 'object') return [`arguments should be an object, not ${typeOf(args)}.`]
  const out: string[] = []
  check(a.inputSchema, args, '', out)
  return out
}

// ---- run ----

export async function runAction(ops: ActionOps, name: string, args: unknown): Promise<unknown> {
  const a = find(name)
  const bad = problems(a, args ?? {})
  if (bad.length) throw new Error(`${a.name} wasn't run: ${bad.join(' ')} describe_action { name: "${a.name}" } has its arguments.`)
  const given = (args ?? {}) as Args
  if (a.run) return a.run(ops, given)
  return WORKSPACE_TOOL_NAMES.has(a.name) ? callWorkspaceTool(ops, a.name, given) : callMapTool(ops, a.name, given)
}

// ---- the tools a client sees ----

const getMap = MAP_TOOLS.find((t) => t.name === 'get_map')!

export const TOOLS = [
  getMap,
  {
    name: 'search_actions',
    description: `Find Floodlight's actions: everything beyond get_map (nodes, links, groups, deployments, environments, rescan, CI/CD, schemas, flows, workspaces, repos, configuration). Matches names, summaries and keywords; an empty query lists every action by kind. Search before deciding something can't be done.`,
    inputSchema: { type: 'object', properties: { query: { type: 'string', description: 'What you want to do, e.g. "deploy", "link two nodes", "rescan". Empty: list them all.' } }, additionalProperties: false }
  },
  {
    name: 'describe_action',
    description: "An action's full JSON schema for its arguments, what it returns, and an example call. Read it before run_action.",
    inputSchema: { type: 'object', properties: { name: { type: 'string' } }, required: ['name'], additionalProperties: false }
  },
  {
    name: 'run_action',
    description: "Run an action with its arguments. They're checked strictly against its schema (describe_action): unknown fields, wrong types and missing required fields are refused, and nothing changes.",
    inputSchema: { type: 'object', properties: { name: { type: 'string' }, arguments: { type: 'object', description: "The action's arguments." } }, required: ['name'], additionalProperties: false }
  }
]

export const INSTRUCTIONS = [
  "Floodlight's architectural map of the open workspace: its repos, and the nodes (apps, services, functions, datastores, outside services) and lines between them, each with a type and a stack, test counts and coverage.",
  'Start with get_map. Everything else is an action: search_actions { query } finds it, describe_action { name } gives its arguments, what it returns and an example, and run_action { name, arguments } runs it. New actions appear here without restarting your session.',
  `Kinds of actions: ${KINDS.join(', ')}.`,
  "Search before deciding something can't be done: the action you need probably exists.",
  "You build the map by reading the code: before mapping a repo (onboarding, adding a repository, refreshing a read only repo, a watched repo's change), run get_guidance, which has the steps (the floodlight-mapping skill) and the current settings; the prompts onboard, add_repository and refresh start those tasks.",
  'Structure (nodes, lines inside a repo, schemas) goes to the repo’s snapshot (read only repos) or to a pull request (watched repos: open_pull_request); names, groups, labels and lines between repos go to the workspace. Run save_changes with a note when a piece of work is done. The Floodlight window shows changes at once.'
].join('\n\n')
