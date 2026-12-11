import type { Audience, MapLayout, NodeRole, ProjectConfig, SectionConfig, Snapshot, Surface, Tech } from '../shared/types'
import { LAYERS, TECH_SERVICES, TECH_TYPES, total } from '../shared/types'
import { BUILTIN_GROUPS, builtinGroupOf, targetOf } from '../shared/map'

// The map's groups and nodes as tools for Claude (see mcpServer.ts). A node is a section of the project
// configuration; a group is one of Floodlight's (from a node's layer) or one the person added (layout.json).
// Changes go through the same saves as the app, so the window shows them at once.

export interface MapOps {
  project(): ProjectConfig | null
  snapshot(): Snapshot | null
  layout(): MapLayout
  saveProject(c: ProjectConfig): { ok: true; config: ProjectConfig } | { error: string }
  saveLayout(l: MapLayout): void
}

type Args = Record<string, unknown>
const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '')
const list = (v: unknown): string[] | undefined => (Array.isArray(v) ? v.map(str).filter(Boolean) : undefined)
const has = (a: Args, k: string): boolean => Object.prototype.hasOwnProperty.call(a, k) && a[k] !== undefined
const TYPES = new Set<string>(TECH_TYPES)
const SERVICES = new Set(TECH_SERVICES.flatMap((g) => g.items))

const GROUP_PROP = {
  type: 'string',
  description: "A group id from get_map: one of Floodlight's (who-team, who-public, who-customers, who-ai, interfaces, internal, data, outside, shared, tooling), which sets the node's layer, or one you added (g-…), which only changes the map."
}
const TECH_PROPS = {
  type: { type: ['string', 'null'], enum: [...TECH_TYPES, null], description: 'The broad kind of node (get_node_types). null clears it.' },
  stack: { type: 'array', items: { type: 'string' }, description: 'What it is built on, specific first-class names (Next.js, Cloudflare Workers, Neon, DynamoDB…), shown as icons. Replaces the whole list; [] clears it.' },
  role: {
    type: ['string', 'null'],
    enum: ['entry', 'service', 'end', null],
    description: "Its place in the flow view: entry (where people, sites or other systems come in; laid out first), service (does the work for others), end (where things end up, e.g. data stores and outside services; laid out last). null clears it. Only set it when you're sure; the person sets most by hand."
  }
}

export const MAP_TOOLS = [
  {
    name: 'get_map',
    description:
      "The active project's architectural map: every group (Floodlight's, from the nodes' layers, and the ones added by hand) with the nodes in it, and each node's id, name, type, stack, layer, test counts and share of files with a test. Start here.",
    inputSchema: { type: 'object', properties: {} }
  },
  {
    name: 'get_node_types',
    description: 'The node types and services a node can be (its type and stack), the layers, and what each of Floodlight’s groups means.',
    inputSchema: { type: 'object', properties: {} }
  },
  {
    name: 'get_node',
    description: 'One node in full: its configuration (folders, imports, type, stack), its group, tests by kind, the files without a test, and its lines in and out.',
    inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] }
  },
  {
    name: 'create_node',
    description: 'Add a node (a section) to the map. With no folders or imports it counts no tests until it gets some.',
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string' },
        group: { ...GROUP_PROP, description: `${GROUP_PROP.description} Default internal.` },
        ...TECH_PROPS,
        blurb: { type: 'string', description: 'One line shown when it is selected.' },
        paths: { type: 'array', items: { type: 'string' }, description: 'Repo folders whose test files count toward it, e.g. apps/billing.' },
        imports: { type: 'array', items: { type: 'string' }, description: 'Modules whose importing test files count toward it, e.g. @aws-sdk/client-s3.' }
      },
      required: ['name']
    }
  },
  {
    name: 'update_node',
    description: "Change a node: rename it, move it to another group, set its type and stack, its blurb, folders or imports. Leave out what shouldn't change.",
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        name: { type: 'string' },
        group: GROUP_PROP,
        ...TECH_PROPS,
        blurb: { type: 'string' },
        paths: { type: 'array', items: { type: 'string' } },
        imports: { type: 'array', items: { type: 'string' } }
      },
      required: ['id']
    }
  },
  {
    name: 'remove_node',
    description: 'Take a node off the map. One added by hand with no folders or imports is deleted; any other is turned off (it can be turned back on in Project configuration).',
    inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] }
  },
  {
    name: 'create_group',
    description: "Add a group of your own to the map, optionally moving nodes into it. It only changes the map, not the nodes' layers.",
    inputSchema: {
      type: 'object',
      properties: { label: { type: 'string' }, hint: { type: 'string', description: 'A short description shown after the name.' }, nodes: { type: 'array', items: { type: 'string' }, description: 'Node ids to move into it.' } },
      required: ['label']
    }
  },
  {
    name: 'update_group',
    description: "Rename a group you added, or change its description. Floodlight's own groups can't be renamed.",
    inputSchema: { type: 'object', properties: { id: { type: 'string' }, label: { type: 'string' }, hint: { type: 'string' } }, required: ['id'] }
  },
  {
    name: 'link_nodes',
    description:
      'Link two nodes, which draws a line on the map from one to the other: "from" uses, calls or depends on "to". Linking an already linked pair changes its label or mocked flag. Lines Floodlight found from tests (fromTests in get_map) are already there.',
    inputSchema: {
      type: 'object',
      properties: {
        from: { type: 'string', description: 'The node that uses the other.' },
        to: { type: 'string', description: 'The node it uses.' },
        label: { type: 'string', description: 'Shown on the line, e.g. "REST", "queue", "reads".' },
        mocked: { type: 'boolean', description: 'A dashed line: this hop is mocked in tests.' }
      },
      required: ['from', 'to']
    }
  },
  {
    name: 'unlink_nodes',
    description: "Remove a link between two nodes that was added by hand or with link_nodes. Lines Floodlight found from tests can't be removed here (hide them on the map).",
    inputSchema: { type: 'object', properties: { from: { type: 'string' }, to: { type: 'string' } }, required: ['from', 'to'] }
  },
  {
    name: 'delete_group',
    description: "Delete a group you added. Its nodes go back to Floodlight's groups (by their layer).",
    inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] }
  }
]

const pct = (c?: Surface['coverage']): number | null => (c?.files ? Math.round((c.tested / c.files) * 100) : null)

export function callMapTool(ops: MapOps, name: string, a: Args): unknown {
  const project = ops.project()
  if (!project) throw new Error('Floodlight has no project open. Create one in the app first.')
  const snap = ops.snapshot()
  const layout = ops.layout()
  const counted = new Map<string, Surface>([...Object.values(snap?.children ?? {}).flat(), ...(snap?.surfaces ?? [])].map((s) => [s.id, s]))
  const custom = new Map(layout.groups.map((g) => [g.id, g]))
  // Who reaches a top-row node: as configured, or as the read worked it out from its name.
  const audienceOf = (c: SectionConfig): Audience | undefined => c.audience ?? counted.get(c.id)?.audience
  const groupOf = (c: SectionConfig): string => (custom.has(layout.members[c.id] ?? '') ? layout.members[c.id] : builtinGroupOf(c.layer, audienceOf(c)))
  const onMap = project.sections.filter((c) => c.enabled)
  const node = (c: SectionConfig): Record<string, unknown> => {
    const s = counted.get(c.id)
    return {
      id: c.id,
      name: c.name,
      group: groupOf(c),
      layer: c.layer,
      ...(c.layer === 'public' ? { audience: audienceOf(c) ?? 'team' } : {}),
      type: c.tech?.type ?? null,
      stack: c.tech?.stack ?? [],
      ...(c.blurb ? { blurb: c.blurb } : {}),
      ...(c.role ? { role: c.role } : {}),
      tests: s ? total(s.tests) : 0,
      filesTestedPct: pct(s?.coverage),
      ...(c.source === 'user' ? { addedByHand: true } : {})
    }
  }
  const find = (id: string): SectionConfig => {
    const c = project.sections.find((x) => x.id === id)
    if (!c) throw new Error(`No node "${id}". Use get_map for the ids.`)
    return c
  }
  const groupCheck = (id: string): void => {
    if (!targetOf(id) || (!BUILTIN_GROUPS.some((g) => g.id === id) && !custom.has(id) && !LAYERS.some((l) => l.id === id))) throw new Error(`No group "${id}". Use get_map for the ids.`)
  }
  const techOf = (prev: Tech | undefined): Tech | undefined => {
    if (!has(a, 'type') && !has(a, 'stack')) return prev
    const type = has(a, 'type') ? (a.type === null ? undefined : str(a.type) || undefined) : prev?.type
    if (type && !TYPES.has(type)) throw new Error(`"${type}" isn't a node type. Types: ${TECH_TYPES.join(', ')}.`)
    const stack = has(a, 'stack') ? (list(a.stack) ?? []) : (prev?.stack ?? [])
    return type || stack.length ? { ...(type ? { type } : {}), stack } : undefined
  }
  const roleOf = (): NodeRole | undefined => {
    if (a.role === null || a.role === undefined || a.role === '') return undefined
    if (!['entry', 'service', 'end'].includes(str(a.role))) throw new Error(`"${str(a.role)}" isn't a role. Roles: entry, service, end.`)
    return str(a.role) as NodeRole
  }
  const unknownStack = (t?: Tech): string[] => (t?.stack ?? []).filter((x) => !SERVICES.has(x))
  // Puts a node in a group: a layer in the configuration for Floodlight's groups, a place in layout.json
  // for the person's own. Either way its card goes to the group's next free place.
  const place = (c: SectionConfig, groupId: string, l: MapLayout): { c: SectionConfig; l: MapLayout } => {
    groupCheck(groupId)
    const t = targetOf(groupId)!
    const members = { ...l.members }
    const views = Object.fromEntries(Object.entries(l.views).map(([k, v]) => [k, { ...v, cards: Object.fromEntries(Object.entries(v.cards).filter(([id]) => id !== c.id)) }]))
    if ('custom' in t) return { c, l: { ...l, views, members: { ...members, [c.id]: t.custom } } }
    delete members[c.id]
    return { c: { ...c, layer: t.layer, ...(t.audience ? { audience: t.audience } : {}) }, l: { ...l, views, members } }
  }
  const save = (sections: SectionConfig[]): void => {
    const r = ops.saveProject({ ...project, sections })
    if ('error' in r) throw new Error(r.error)
  }
  const slug = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'node'
  const freeId = (base: string, taken: Set<string>): string => {
    let id = base
    for (let i = 2; taken.has(id); i++) id = `${base}-${i}`
    return id
  }

  switch (name) {
    case 'get_map': {
      const nodes = onMap.map(node)
      const groups = [
        ...BUILTIN_GROUPS.map((g) => ({ id: g.id, label: g.label, hint: g.hint, kind: 'floodlight', layer: g.layer, ...(g.audience ? { audience: g.audience } : {}) })),
        ...layout.groups.map((g) => ({ id: g.id, label: g.label, ...(g.hint ? { hint: g.hint } : {}), kind: 'yours' }))
      ]
        .map((g) => ({ ...g, nodes: nodes.filter((n) => n.group === g.id).map((n) => n.id) }))
        .filter((g) => g.kind === 'yours' || g.nodes.length)
      const lines = (snap?.edges ?? []).map((e) => ({ from: e.from, to: e.to, ...(e.label ? { label: e.label } : {}), ...(e.mocked ? { mocked: true } : {}), ...(e.auto ? { fromTests: true } : {}) }))
      const off = project.sections.filter((c) => !c.enabled)
      return {
        project: { id: project.id, name: project.name, commit: snap?.commit ?? null, branch: snap?.branch ?? null },
        groups,
        nodes,
        lines,
        offMap: { count: off.length, note: "Smaller sections inside nodes and ones turned off; they're not on the map." }
      }
    }
    case 'get_node_types':
      return {
        types: TECH_TYPES,
        services: TECH_SERVICES,
        note: 'A node has one type (broad) and a stack (specific). Services in this list show their logo; others show as text.',
        layers: LAYERS.map((l) => ({ id: l.id, label: l.label })),
        floodlightGroups: BUILTIN_GROUPS.map((g) => ({ id: g.id, label: g.label, hint: g.hint, puts: g.audience ? `layer public, reached by ${g.audience}` : `layer ${g.layer}` }))
      }
    case 'get_node': {
      const c = find(str(a.id))
      const s = counted.get(c.id)
      return {
        ...node(c),
        onMap: c.enabled,
        paths: c.paths ?? [],
        imports: c.imports ?? [],
        ...(c.note ? { foundBy: c.note } : {}),
        testsByKind: s?.tests ?? {},
        testFilesByKind: s?.files ?? {},
        coverage: s?.coverage ? { files: s.coverage.files, tested: s.coverage.tested, untestedSample: (s.coverage.untested ?? []).slice(0, 20) } : null,
        linesOut: (snap?.edges ?? []).filter((e) => e.from === c.id).map((e) => e.to),
        linesIn: (snap?.edges ?? []).filter((e) => e.to === c.id).map((e) => e.from),
        inside: (snap?.children?.[c.id] ?? []).map((k) => ({ id: k.id, name: k.name, tests: total(k.tests) }))
      }
    }
    case 'create_node': {
      const label = str(a.name)
      if (!label) throw new Error('Give the node a name.')
      const tech = techOf(undefined)
      const id = freeId(`s-${slug(label)}`, new Set(project.sections.map((x) => x.id)))
      let c: SectionConfig = { id, name: label, layer: 'internal', enabled: true, source: 'user', ...(tech ? { tech } : {}), ...(str(a.blurb) ? { blurb: str(a.blurb) } : {}), ...(roleOf() ? { role: roleOf() } : {}) }
      if (list(a.paths)?.length) c.paths = list(a.paths)
      if (list(a.imports)?.length) c.imports = list(a.imports)
      const placed = place(c, str(a.group) || 'internal', layout)
      c = placed.c
      save([...project.sections, c])
      ops.saveLayout(placed.l)
      const odd = unknownStack(tech)
      return { created: node(c), ...(odd.length ? { note: `No logo for ${odd.join(', ')}; shown as text.` } : {}) }
    }
    case 'update_node': {
      let c = find(str(a.id))
      const tech = techOf(c.tech)
      c = { ...c, ...(str(a.name) ? { name: str(a.name) } : {}), ...(has(a, 'blurb') ? { blurb: str(a.blurb) || undefined } : {}) }
      if (has(a, 'type') || has(a, 'stack')) c.tech = tech
      if (has(a, 'role')) c.role = roleOf()
      if (has(a, 'paths')) c.paths = list(a.paths)?.length ? list(a.paths) : undefined
      if (has(a, 'imports')) c.imports = list(a.imports)?.length ? list(a.imports) : undefined
      let l = layout
      if (str(a.group)) ({ c, l } = place(c, str(a.group), layout))
      save(project.sections.map((x) => (x.id === c.id ? c : x)))
      if (l !== layout) ops.saveLayout(l)
      const odd = unknownStack(c.tech)
      return { updated: node(c), ...(odd.length ? { note: `No logo for ${odd.join(', ')}; shown as text.` } : {}) }
    }
    case 'remove_node': {
      const c = find(str(a.id))
      const drop = c.source === 'user' && !c.paths?.length && !c.imports?.length
      const r = ops.saveProject({
        ...project,
        sections: project.sections.flatMap((x) => (x.id !== c.id ? [x] : drop ? [] : [{ ...x, enabled: false }])),
        edges: project.edges.filter((e) => e.from !== c.id && e.to !== c.id)
      })
      if ('error' in r) throw new Error(r.error)
      if (layout.members[c.id]) ops.saveLayout({ ...layout, members: Object.fromEntries(Object.entries(layout.members).filter(([k]) => k !== c.id)) })
      return { removed: c.name, how: drop ? 'deleted' : 'turned off (Project configuration → Sections turns it back on)' }
    }
    case 'link_nodes': {
      const from = find(str(a.from))
      const to = find(str(a.to))
      if (from.id === to.id) throw new Error("A node can't link to itself.")
      const had = project.edges.find((e) => e.from === from.id && e.to === to.id)
      const line = {
        ...(had ?? { from: from.id, to: to.id }),
        ...(has(a, 'label') ? { label: str(a.label) || undefined } : {}),
        ...(has(a, 'mocked') ? { mocked: a.mocked === true || undefined } : {})
      }
      const r = ops.saveProject({ ...project, edges: had ? project.edges.map((e) => (e === had ? line : e)) : [...project.edges, line] })
      if ('error' in r) throw new Error(r.error)
      return { [had ? 'updated' : 'linked']: { from: from.name, to: to.name, ...(line.label ? { label: line.label } : {}), ...(line.mocked ? { mocked: true } : {}) } }
    }
    case 'unlink_nodes': {
      const from = str(a.from)
      const to = str(a.to)
      if (!project.edges.some((e) => e.from === from && e.to === to)) {
        const auto = snap?.edges.some((e) => e.auto && e.from === from && e.to === to)
        throw new Error(auto ? 'That line was found from tests, not added by hand; hide it on the map instead.' : `No link from "${from}" to "${to}".`)
      }
      const r = ops.saveProject({ ...project, edges: project.edges.filter((e) => !(e.from === from && e.to === to)) })
      if ('error' in r) throw new Error(r.error)
      return { unlinked: { from, to } }
    }
    case 'create_group': {
      const label = str(a.label)
      if (!label) throw new Error('Give the group a label.')
      const id = freeId(`g-${slug(label)}`, new Set([...layout.groups.map((g) => g.id), ...BUILTIN_GROUPS.map((g) => g.id)]))
      let l: MapLayout = { ...layout, groups: [...layout.groups, { id, label, ...(str(a.hint) ? { hint: str(a.hint) } : {}) }] }
      const moved: string[] = []
      for (const nid of list(a.nodes) ?? []) {
        const c = find(nid)
        l = { ...l, members: { ...l.members, [c.id]: id }, views: Object.fromEntries(Object.entries(l.views).map(([k, v]) => [k, { ...v, cards: Object.fromEntries(Object.entries(v.cards).filter(([x]) => x !== c.id)) }])) }
        moved.push(c.id)
      }
      ops.saveLayout(l)
      return { created: { id, label, nodes: moved } }
    }
    case 'update_group': {
      const id = str(a.id)
      const g = custom.get(id)
      if (!g) throw new Error(BUILTIN_GROUPS.some((b) => b.id === id) ? `"${id}" is one of Floodlight's groups; its name comes from the layer and can't change.` : `No group "${id}". Use get_map for the ids.`)
      const next = { ...g, ...(str(a.label) ? { label: str(a.label) } : {}), ...(has(a, 'hint') ? { hint: str(a.hint) || undefined } : {}) }
      ops.saveLayout({ ...layout, groups: layout.groups.map((x) => (x.id === id ? next : x)) })
      return { updated: next }
    }
    case 'delete_group': {
      const id = str(a.id)
      if (!custom.has(id)) throw new Error(BUILTIN_GROUPS.some((b) => b.id === id) ? `"${id}" is one of Floodlight's groups; it shows whenever a node has its layer.` : `No group "${id}".`)
      const back = Object.entries(layout.members).filter(([, v]) => v === id).map(([k]) => k)
      const views = Object.fromEntries(Object.entries(layout.views).map(([k, v]) => [k, { ...v, groups: Object.fromEntries(Object.entries(v.groups).filter(([x]) => x !== id)) }]))
      ops.saveLayout({ ...layout, views, groups: layout.groups.filter((g) => g.id !== id), members: Object.fromEntries(Object.entries(layout.members).filter(([, v]) => v !== id)) })
      return { deleted: custom.get(id)!.label, nodesBack: back }
    }
    default:
      throw new Error(`Unknown tool: ${name}`)
  }
}
