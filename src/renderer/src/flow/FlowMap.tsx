import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { applyNodeChanges, Background, BackgroundVariant, ConnectionMode, MiniMap, Panel, ReactFlow, ReactFlowProvider, useReactFlow, type Node, type NodeChange } from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import type { Drift, Kind, MapLayout, MapView, ProjectConfig, SectionConfig, Snapshot } from '../../../shared/types'
import { emptyLayout } from '../../../shared/types'
import { CARD_H, CARD_W, arrange, layoutInside, minSize, place, targetOf, visibleEdges, zoneHeight, zoneWidth, type GroupBy, type LineStyle, type Placed } from './layout'
import { route } from './route'
import ArchView from './ArchView'
import { bundleEnds, bundles, linkedTo, litNodes, type LineShow } from './focus'
import GroupPanel from '../components/GroupPanel'
import { ArrowDefs, KindRing, SECTION_DRAG, edgeTypes, nodeTypes, type Ctx, type FlowEdgeT, type LineActions } from './nodes'

interface Props {
  snapshot: Snapshot
  project: ProjectConfig
  drift: Drift | null
  kind: Kind | 'all'
  selected: string | null
  onSelect: (id: string | null) => void
  focus: string | null // a section whose own map is open
  onFocus: (id: string | null) => void
  onConfig: (change: (c: ProjectConfig) => ProjectConfig) => void // save a change to the project's configuration
  onAdded: (sectionId: string) => void // a section was just added: its pane opens with the name ready to type
}

// Room for the bar at the top, the controls at the bottom left and the minimap at the bottom right.
// The design's margins: 48px above (under the bar), 32px left, 12px right, 152px below for the controls and minimap.
// Up to 150%, so the map fills a wide screen instead of sitting small in the middle.
const FIT = { padding: { top: '48px', left: '32px', right: '12px', bottom: '152px' }, maxZoom: 1.5 } as const

type Adding = 'group' | 'section'
const DRAG_TYPE = 'application/x-floodlight-add'
const newId = (prefix: string): string => `${prefix}-${Math.random().toString(36).slice(2, 8)}`
const lineId = (e: { from: string; to: string }): string => `${e.from}>${e.to}`
type Line = ProjectConfig['edges'][number]

export default function FlowMap(props: Props): JSX.Element {
  return (
    <ReactFlowProvider>
      <Canvas {...props} />
    </ReactFlowProvider>
  )
}

function Canvas({ snapshot, project, drift, kind, selected, onSelect, focus, onFocus, onConfig, onAdded }: Props): JSX.Element {
  // The flow view is the main map; the layer views are the other choices. (A new key, so everyone starts on Flow.)
  const [groupBy, setGroupBy] = useState<GroupBy>(() => {
    const v = localStorage.getItem('floodlight.view')
    return v === 'layer' || v === 'reach' ? v : 'flow'
  })
  useEffect(() => localStorage.setItem('floodlight.view', groupBy), [groupBy])
  const [lines, setLines] = useState<LineStyle>('curved')
  // Every line, or only the ones around what's picked (one line per pair of groups when nothing is).
  const [show, setShow] = useState<LineShow>(() => {
    const v = localStorage.getItem('floodlight.lines')
    return v === 'all' || v === 'groups' ? v : 'focus'
  })
  useEffect(() => localStorage.setItem('floodlight.lines', show), [show])
  const [hover, setHover] = useState<string | null>(null) // a card under the pointer: its lines show while it's there
  const dragging = useRef(false)
  const flow = useReactFlow()
  // Fit again when the window changes size, until the person pans or zooms themselves.
  const box = useRef<HTMLDivElement>(null)
  const touched = useRef(false)
  useEffect(() => {
    touched.current = false
  }, [focus, groupBy])
  useEffect(() => {
    if (!box.current) return
    const ro = new ResizeObserver(() => !touched.current && void flow.fitView(FIT))
    ro.observe(box.current)
    return () => ro.disconnect()
  }, [flow])

  // ---- the person's arrangement, kept in layout.json; changing it never starts a read ----
  const [saved, setSaved] = useState<MapLayout>(emptyLayout())
  useEffect(() => {
    void window.floodlight.getLayout().then(setSaved)
    return window.floodlight.onLayout(setSaved) // Claude changed it over MCP
  }, [project.id])
  const keep = useCallback((change: (l: MapLayout) => MapLayout) => {
    setSaved((l) => {
      const next = change(l)
      void window.floodlight.saveLayout(next)
      return next
    })
  }, [])
  const viewKey = focus ? `inside:${focus}` : groupBy
  const editView = useCallback(
    (l: MapLayout, change: (v: MapView) => MapView): MapLayout => ({ ...l, views: { ...l.views, [viewKey]: change(l.views[viewKey] ?? { groups: {}, cards: {} }) } }),
    [viewKey]
  )

  const [editing, setEditing] = useState<string | null>(null) // a group just added: its pane opens with the name ready to type
  const [line, setLine] = useState<string | null>(null) // the selected line
  const [groupSel, setGroupSel] = useState<string | null>(null) // the selected group: its pane shows on the right
  const [adding, setAdding] = useState<Adding | null>(null) // placing a new group or section: the next click puts it there
  const [menu, setMenu] = useState(false)
  const editable = !focus
  // Picking a section anywhere (the map, the Tests page, a group's pane) lets go of the group.
  useEffect(() => {
    if (selected) setGroupSel(null)
  }, [selected])

  const parent = focus ? snapshot.surfaces.find((s) => s.id === focus) : undefined
  const kids = useMemo(() => (parent && snapshot.children?.[parent.id]) || [], [parent, snapshot])
  const placed: Placed[] = useMemo(
    () => (parent ? place(layoutInside(parent, kids), saved.views[viewKey]) : arrange(snapshot.surfaces, snapshot.edges, groupBy, saved)),
    [snapshot, groupBy, parent, kids, saved, viewKey]
  )
  const hidden = useMemo(() => new Set(saved.hidden), [saved.hidden])
  const shown = useMemo(() => (parent ? [] : visibleEdges(snapshot.edges, placed).filter((e) => !(e.auto && hidden.has(lineId(e))))), [parent, snapshot, placed, hidden])
  const hiddenCount = useMemo(() => snapshot.edges.filter((e) => e.auto && hidden.has(lineId(e))).length, [snapshot, hidden])

  const resized = useCallback((groupId: string, b: { x: number; y: number; w: number; h: number }) => keep((l) => editView(l, (v) => ({ ...v, groups: { ...v.groups, [groupId]: b } }))), [keep, editView])

  const ctx: Ctx = useMemo(
    () => ({
      kind,
      selected,
      onSelect: (id) => (setLine(null), setGroupSel(null), onSelect(id)),
      onOpen: onFocus,
      canOpen: (id) => !focus && (snapshot.children?.[id]?.length ?? 0) > 0,
      drift: drift ?? undefined,
      editable,
      groupSel,
      onGroupSelect: setGroupSel,
      onResized: resized
    }),
    [kind, selected, onSelect, onFocus, focus, snapshot, drift, editable, groupSel, resized]
  )

  const base: Node[] = useMemo(() => {
    // Which cards have a line in or out, so their dots show, blue when the line is mocked.
    const tone = (e: { mocked?: boolean }): 'real' | 'mocked' => (e.mocked ? 'mocked' : 'real')
    const ins = new Map(shown.map((e) => [e.to, tone(e)]))
    const outs = new Map(shown.map((e) => [e.from, tone(e)]))
    const out: Node[] = []
    for (const p of placed) {
      const zoneId = `zone:${p.group.id}`
      // Groups sit over the lines (zIndex 1 over 0), so a line passes behind a group instead of across it.
      const box = { position: { x: p.box.x, y: p.box.y }, width: p.box.w, height: p.box.h, selectable: false, zIndex: 1 }
      const data = { group: p.group, w: p.box.w, h: p.box.h, min: minSize(p), ctx }
      if (p.group.chips) {
        out.push({ id: zoneId, type: 'cluster', ...box, data })
        continue
      }
      out.push({ id: zoneId, type: 'zone', ...box, data })
      for (const c of p.cards)
        out.push({
          id: c.surface.id,
          type: 'section',
          parentId: zoneId,
          position: { x: c.x, y: c.y },
          width: CARD_W,
          height: CARD_H,
          zIndex: 2,
          data: { surface: c.surface, ctx, col: c.col, inTone: ins.get(c.surface.id), outTone: outs.get(c.surface.id), inStub: c.y, outStub: p.box.h - c.y - CARD_H }
        })
    }
    return out
  }, [placed, shown, ctx])

  // The nodes as they are while something is dragged or resized; back to the arrangement when it changes.
  const [nodes, setNodes] = useState<Node[]>(base)
  useEffect(() => setNodes(base), [base])
  const onNodesChange = useCallback((changes: NodeChange[]) => setNodes((n) => applyNodeChanges(changes, n)), [])

  // Groups, and where each card's line leaves and enters its group, from the nodes as they are now, so
  // lines follow a drag.
  const { boxes, ends, zones } = useMemo(() => {
    const zones = new Map(nodes.filter((n) => n.type !== 'section').map((n) => [n.id, { x: n.position.x, y: n.position.y, w: n.width ?? 0, h: n.height ?? 0 }]))
    const ends = new Map<string, { out: { x: number; y: number }; in: { x: number; y: number } }>()
    for (const n of nodes) {
      const z = n.type === 'section' && n.parentId ? zones.get(n.parentId) : undefined
      if (!z) continue
      const x = z.x + n.position.x + CARD_W / 2
      ends.set(n.id, { out: { x, y: Math.max(z.y + z.h, z.y + n.position.y + CARD_H) }, in: { x, y: Math.min(z.y, z.y + n.position.y) } })
    }
    return { boxes: [...zones.values()], ends, zones }
  }, [nodes])

  // ---- lines ----
  const removeLine = useCallback(
    (id: string) => {
      setLine(null)
      // A line the person drew is deleted; one of Floodlight's own is hidden, since the next read draws it again.
      if (project.edges.some((e) => lineId(e) === id)) onConfig((c) => ({ ...c, edges: c.edges.filter((e) => lineId(e) !== id) }))
      else keep((l) => ({ ...l, hidden: [...new Set([...l.hidden, id])] }))
    },
    [project.edges, onConfig, keep]
  )
  const changeLine = useCallback(
    (id: string, change: Partial<Line>) => onConfig((c) => ({ ...c, edges: c.edges.map((e) => (lineId(e) === id ? { ...e, ...change, label: ('label' in change ? change.label : e.label) || undefined } : e)) })),
    [onConfig]
  )

  // What's in focus: the hovered or selected card, or the selected group's cards; and what they link to.
  const lit = useMemo(() => (parent ? null : litNodes(placed, { selected, hover, group: groupSel })), [parent, placed, selected, hover, groupSel])
  const bright = useMemo(() => (lit ? linkedTo(lit, shown) : null), [lit, shown])
  const touches = useCallback((e: { from: string; to: string }): boolean => !!lit && (lit.has(e.from) || lit.has(e.to)), [lit])
  const drawn = useMemo(() => (show !== 'groups' ? shown : lit ? shown.filter((e) => touches(e) || lineId(e) === line) : []), [show, shown, lit, touches, line])
  // The lines in colour, with labels: the ones touching what's picked, or all of them in "All".
  const active = useMemo(() => new Set(drawn.filter((e) => show === 'all' ? !lit || touches(e) : show === 'groups' || touches(e)).map(lineId)), [drawn, show, lit, touches])
  // Nothing picked, focused: a line per pair of groups, labelled with how many links it stands for.
  const bundled: FlowEdgeT[] = useMemo(() => {
    if (show !== 'groups' || lit || parent) return []
    const list = bundles(shown, placed)
    const at = bundleEnds(list, new Map([...zones].map(([id, z]) => [id.slice('zone:'.length), z])))
    return list.flatMap((b) => {
      const end = at.get(b)
      if (!end) return []
      const tone = b.mocked ? ('mocked' as const) : ('real' as const)
      // React Flow only draws a line between cards with a dot, so it's hung on one of the links it stands
      // for; where it's drawn comes from its own points.
      const { from: source, to: target } = b.via
      return [
        {
          id: `bundle:${b.from}>${b.to}`,
          source,
          target,
          type: 'flow' as const,
          zIndex: 0,
          data: { tone, straight: lines === 'straight', label: [{ text: b.count === 1 ? '1 link' : `${b.count} links`, tone }], points: route(end.out, end.in, boxes), bundle: true }
        }
      ]
    })
  }, [show, lit, parent, shown, placed, zones, boxes, lines])

  const edges: FlowEdgeT[] = useMemo(
    () => [
      ...bundled,
      ...drawn.map((e) => {
        const id = lineId(e)
        const tone = e.mocked ? ('mocked' as const) : ('real' as const)
        // Floodlight's own lines colour each part of the label; a drawn line's label takes the line's colour.
        const label: { text: string; tone: 'real' | 'mocked' }[] | undefined = e.auto
          ? [
              ...(e.mockedFiles ? [{ text: e.real ? `mocked ${e.mockedFiles}` : `mocked · ${e.mockedFiles} files`, tone: 'mocked' as const }] : []),
              ...(e.real ? [{ text: e.mockedFiles ? `real ${e.real}` : `real · ${e.real} files`, tone: 'real' as const }] : [])
            ]
          : e.label
            ? [{ text: e.label, tone }]
            : undefined
        const from = ends.get(e.from)?.out ?? { x: 0, y: 0 }
        const to = ends.get(e.to)?.in ?? { x: 0, y: 0 }
        const points = route(from, to, boxes)
        const picked = line === id
        const actions: LineActions | undefined = picked
          ? {
              auto: !!e.auto,
              label: e.label,
              mocked: e.mocked,
              onLabel: (text) => changeLine(id, { label: text }),
              onMocked: (mocked) => changeLine(id, { mocked: mocked || undefined }),
              onDelete: () => removeLine(id)
            }
          : undefined
        // Away from what's picked: grey with no label (focused), or faded (all).
        const on = active.has(id) || picked
        const quiet = !on && show === 'focus'
        const faded = !on && show === 'all'
        return { id, source: e.from, target: e.to, type: 'flow' as const, zIndex: picked ? 3 : on ? 1 : 0, data: { tone, straight: lines === 'straight', label: on ? label : undefined, points, picked, actions, faded, quiet } }
      })
    ],
    [bundled, drawn, active, show, lines, ends, boxes, line, changeLine, removeLine]
  )
  // Cards not linked to what's picked fade (by CSS on the node's data-id, so the nodes themselves don't change).
  const dimCss = useMemo(() => {
    if (!bright) return ''
    const sel = (ids: Iterable<string>): string => [...ids].map((id) => `[data-id="${CSS.escape(id)}"]`).join(',') || '[data-id=""]'
    // Focused, a card's stubs (its line inside its group) show only for the lines drawn now.
    return [
      `.flow.lit .react-flow__node-section .card { opacity: 0.32; }`,
      `.flow.lit .react-flow__node-section:is(${sel(bright)}) .card { opacity: 1; }`,
      `.flow.group-links .react-flow__node-section:is(${sel(drawn.map((e) => e.from))}) .stub.out { display: block; }`,
      `.flow.group-links .react-flow__node-section:is(${sel(drawn.map((e) => e.to))}) .stub.in { display: block; }`,
      // Focused: the stubs of the lit lines take their colour back.
      ...(['out', 'in'] as const).map((dir) => {
        const ids = sel(drawn.filter((e) => active.has(lineId(e))).map((e) => (dir === 'out' ? e.from : e.to)))
        const at = `.flow.focus-links .react-flow__node-section:is(${ids}) .stub.${dir}`
        const dot = `.flow.focus-links .react-flow__node-section:is(${ids}) .react-flow__handle.dot.${dir === 'out' ? 'source' : 'target'}`
        return `${at}.real line { stroke: var(--lime); stroke-width: 2; } ${at}.real path { fill: var(--lime); } ${at}.mocked line { stroke: #8ab4ff; stroke-width: 2; stroke-dasharray: 5 4; } ${at}.mocked path { fill: #8ab4ff; } ${dot}.real { border-color: var(--lime); } ${dot}.mocked { border-color: var(--mocked); }`
      })
    ].join(' ')
  }, [bright, drawn, active])

  // ---- moving things ----
  // The group under a point on the canvas, if any: the smallest, so a group drawn inside another wins.
  const groupAt = (pt: { x: number; y: number }): Node | undefined =>
    nodes
      .filter((n) => n.type !== 'section')
      .filter((n) => pt.x >= n.position.x && pt.x <= n.position.x + (n.width ?? 0) && pt.y >= n.position.y && pt.y <= n.position.y + (n.height ?? 0))
      .sort((a, b) => (a.width ?? 0) * (a.height ?? 0) - (b.width ?? 0) * (b.height ?? 0))[0]
  const groupIdOf = (n: Node): string => n.id.slice('zone:'.length)

  // A new added group with its box centred on a point.
  // It steps down past any group it would cover.
  const addGroup = (l: MapLayout, at: { x: number; y: number }, id: string): MapLayout => {
    const b = { x: Math.round(at.x - zoneWidth(2) / 2), y: Math.round(at.y - 24), w: zoneWidth(2), h: zoneHeight(1) }
    const covers = (): typeof boxes[number] | undefined => boxes.find((z) => b.x < z.x + z.w && b.x + b.w > z.x && b.y < z.y + z.h && b.y + b.h > z.y)
    for (let hit = covers(); hit; hit = covers()) b.y = Math.round(hit.y + hit.h + 20)
    return editView({ ...l, groups: [...l.groups, { id, label: 'New group' }] }, (v) => ({ ...v, groups: { ...v.groups, [id]: b } }))
  }

  // Puts a section in a group. For one of Floodlight's groups that's its layer (and who reaches it, for
  // the top row), saved in the configuration; for one the person added, it's kept in layout.json.
  // rel: where in the group, from its top left corner.
  const putIn = (sectionId: string, groupId: string, rel: { x: number; y: number } | undefined, layoutChange?: (l: MapLayout) => MapLayout): void => {
    const t = targetOf(groupId)
    if (!t) return
    keep((l0) => {
      const l = layoutChange ? layoutChange(l0) : l0
      const members = { ...l.members }
      if ('custom' in t) members[sectionId] = t.custom
      else delete members[sectionId]
      return editView({ ...l, members }, (v) => {
        const cards = { ...v.cards }
        if (rel) cards[sectionId] = { x: Math.round(rel.x), y: Math.round(rel.y) }
        else delete cards[sectionId] // the group's next free place
        return { ...v, cards }
      })
    })
    if ('custom' in t) return
    const s = project.sections.find((x) => x.id === sectionId)
    const sameLayer = !!s && (s.layer === t.layer || (groupId === 'shared' && s.layer === 'tooling'))
    if (s && !(sameLayer && (!t.audience || s.audience === t.audience)))
      onConfig((c) => ({ ...c, sections: c.sections.map((x) => (x.id === sectionId ? { ...x, layer: sameLayer ? x.layer : t.layer, ...(t.audience && { audience: t.audience }) } : x)) }))
  }

  // A section let go with its top left corner at a point on the canvas (from somewhere other than its own
  // group): into the group under its centre, or a new group there when it's over open canvas.
  const drop = (id: string, abs: { x: number; y: number }): void => {
    const centre = { x: abs.x + CARD_W / 2, y: abs.y + CARD_H / 2 }
    const into = groupAt(centre)
    if (into) return putIn(id, groupIdOf(into), { x: abs.x - into.position.x, y: abs.y - into.position.y })
    const g = newId('g')
    putIn(id, g, { x: 16, y: 48 }, (l) => addGroup(l, { x: centre.x, y: abs.y - 24 }, g))
    setEditing(g)
  }

  const onNodeDragStop = (_: unknown, n: Node): void => {
    if (n.type !== 'section') {
      const id = groupIdOf(n)
      keep((l) => editView(l, (v) => ({ ...v, groups: { ...v.groups, [id]: { ...v.groups[id], x: Math.round(n.position.x), y: Math.round(n.position.y) } } })))
      return
    }
    const home = nodes.find((z) => z.id === n.parentId)
    if (!home) return
    const abs = { x: home.position.x + n.position.x, y: home.position.y + n.position.y }
    const centre = { x: abs.x + CARD_W / 2, y: abs.y + CARD_H / 2 }
    const inHome = centre.x >= home.position.x && centre.x <= home.position.x + (home.width ?? 0) && centre.y >= home.position.y && centre.y <= home.position.y + (home.height ?? 0)
    if (inHome) {
      keep((l) => editView(l, (v) => ({ ...v, cards: { ...v.cards, [n.id]: { x: Math.round(n.position.x), y: Math.round(n.position.y) } } })))
      return
    }
    if (focus) return setNodes(base) // a section's own map has one group
    drop(n.id, abs)
  }

  // ---- adding things ----
  const add = (what: Adding, screen: { x: number; y: number }): void => {
    setAdding(null)
    setMenu(false)
    const at = flow.screenToFlowPosition(screen)
    if (what === 'group') {
      const g = newId('g')
      keep((l) => addGroup(l, at, g))
      onSelect(null)
      setGroupSel(g)
      setEditing(g)
      return
    }
    const id = newId('s')
    const into = groupAt(at)
    const groupId = into ? groupIdOf(into) : newId('g')
    const t = targetOf(groupId)
    const layer = t && 'layer' in t ? t : undefined
    const section: SectionConfig = { id, name: 'New section', layer: layer?.layer ?? 'internal', ...(layer?.audience && { audience: layer.audience }), enabled: true, source: 'user' }
    onConfig((c) => ({ ...c, sections: [...c.sections, section] }))
    const rel = into ? { x: at.x - into.position.x - CARD_W / 2, y: at.y - into.position.y - CARD_H / 2 } : { x: 16, y: 48 }
    putIn(id, groupId, rel, into ? undefined : (l) => addGroup(l, at, groupId))
    onSelect(id)
    onAdded(id)
  }

  // Delete or Backspace: the selected line, or the selected added group (its sections go back to
  // Floodlight's groups). Escape: stop placing, let go of what's selected.
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if ((e.target as HTMLElement)?.closest?.('input, textarea, select')) return
      if (e.key === 'Escape') {
        setAdding(null)
        setMenu(false)
        setLine(null)
        setGroupSel(null)
        return
      }
      if (e.key !== 'Delete' && e.key !== 'Backspace') return
      if (line) removeLine(line)
      else if (groupSel && saved.groups.some((x) => x.id === groupSel)) {
        const g = groupSel
        setGroupSel(null)
        keep((l) => ({ ...l, groups: l.groups.filter((x) => x.id !== g), members: Object.fromEntries(Object.entries(l.members).filter(([, v]) => v !== g)) }))
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [line, groupSel, removeLine, keep, saved.groups])

  // ---- the selected group's pane ----
  const pickedGroup = groupSel ? placed.find((p) => p.group.id === groupSel) : undefined
  const LAYER_NOTE: Record<string, string> = { public: 'the top row', interfaces: 'a front door', internal: 'inside', data: 'a datastore', outside: 'an outside service', shared: 'shared code', tooling: 'tooling' }
  const groupPane = (() => {
    if (!pickedGroup) return null
    const g = pickedGroup.group
    const id = g.id
    const t = targetOf(id)
    const custom = !!g.custom
    const view = saved.views[viewKey]
    const moved = !!view?.groups[id] || g.items.some((s) => view?.cards[s.id])
    const node = nodes.find((n) => n.id === `zone:${id}`)
    const layerNote = t && 'layer' in t ? `Dropping a section here makes it ${t.audience ? `reached by ${g.label.toLowerCase()}` : LAYER_NOTE[t.layer]}, in the project configuration.` : custom ? 'Your own group: it only changes the map, not what each section is.' : undefined
    return (
      <GroupPanel
        group={g}
        layerNote={layerNote}
        moved={moved}
        onSelect={(sid) => onSelect(sid)}
        onRename={custom ? (label) => keep((l) => ({ ...l, groups: l.groups.map((x) => (x.id === id ? { ...x, label } : x)) })) : undefined}
        onHint={custom ? (hint) => keep((l) => ({ ...l, groups: l.groups.map((x) => (x.id === id ? { ...x, hint: hint || undefined } : x)) })) : undefined}
        onDelete={
          custom
            ? () => {
                setGroupSel(null)
                keep((l) => ({ ...l, groups: l.groups.filter((x) => x.id !== id), members: Object.fromEntries(Object.entries(l.members).filter(([, v]) => v !== id)) }))
              }
            : undefined
        }
        onAddSection={
          editable && t && !g.chips
            ? () => {
                const sid = newId('s')
                const layer = 'layer' in t ? t : undefined
                onConfig((c) => ({ ...c, sections: [...c.sections, { id: sid, name: 'New section', layer: layer?.layer ?? 'internal', ...(layer?.audience && { audience: layer.audience }), enabled: true, source: 'user' as const }] }))
                putIn(sid, id, undefined)
                onSelect(sid)
                onAdded(sid)
              }
            : undefined
        }
        startRename={editing === id}
        onRenameStarted={() => setEditing(null)}
        onZoom={() => node && void flow.fitBounds({ x: node.position.x, y: node.position.y, width: node.width ?? 0, height: node.height ?? 0 }, { padding: 0.25, duration: 300 })}
        onReset={() =>
          keep((l) =>
            editView(l, (v) => {
              const groups = { ...v.groups }
              const cards = { ...v.cards }
              // An added group keeps a place of its own; a size or card moves go back.
              if (custom && groups[id]) groups[id] = { x: groups[id].x, y: groups[id].y }
              else delete groups[id]
              for (const s of g.items) delete cards[s.id]
              return { groups, cards }
            })
          )
        }
      />
    )
  })()

  // The flow view (the main map) lays itself out from the links; a node's own map still opens here.
  if (groupBy === 'flow' && !focus)
    return (
      <ArchView
        snapshot={snapshot}
        project={project}
        links={snapshot.edges.filter((e) => !(e.auto && hidden.has(lineId(e))))}
        selected={selected}
        onSelect={onSelect}
        onFocus={(id) => onFocus(id)}
        groupBy={groupBy}
        onGroupBy={setGroupBy}
      />
    )

  return (
    <>
    <div
      className={`flow${editable ? ' editable' : ''}${adding ? ' adding' : ''}${bright ? ' lit' : ''}${show === 'focus' && !parent ? ' focus-links' : ''}${show === 'groups' && !parent ? ' group-links' : ''}`}
      ref={box}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes(DRAG_TYPE) || e.dataTransfer.types.includes(SECTION_DRAG)) e.preventDefault()
      }}
      onDrop={(e) => {
        const what = e.dataTransfer.getData(DRAG_TYPE) as Adding
        const chip = e.dataTransfer.getData(SECTION_DRAG)
        if (!what && !chip) return
        e.preventDefault()
        if (what) return add(what, { x: e.clientX, y: e.clientY })
        const at = flow.screenToFlowPosition({ x: e.clientX, y: e.clientY })
        const home = nodes.find((n) => n.type === 'cluster' && (n.data.group as { items: { id: string }[] }).items.some((s) => s.id === chip))
        const over = groupAt(at)
        if (over && over === home) return // let go where it was
        drop(chip, { x: at.x - CARD_W / 2, y: at.y - CARD_H / 2 })
      }}
      onClickCapture={(e) => {
        // Placing: the click puts the new thing there, wherever it lands.
        if (!adding || (e.target as HTMLElement).closest('.react-flow__panel')) return
        e.stopPropagation()
        add(adding, { x: e.clientX, y: e.clientY })
      }}
    >
      <ArrowDefs />
      {dimCss && <style>{dimCss}</style>}
      <ReactFlow
        key={`${focus ?? 'all'}|${groupBy}`}
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        onNodesChange={onNodesChange}
        onNodeDragStop={(e, n) => {
          dragging.current = false
          onNodeDragStop(e, n)
        }}
        onNodeDragStart={() => {
          dragging.current = true
          setHover(null)
        }}
        onNodeMouseEnter={(_, n) => n.type === 'section' && !dragging.current && setHover(n.id)}
        onNodeMouseLeave={(_, n) => setHover((h) => (h === n.id ? null : h))}
        fitView
        fitViewOptions={FIT}
        minZoom={0.15}
        maxZoom={2}
        nodesDraggable
        nodesConnectable={editable}
        connectionMode={ConnectionMode.Loose}
        connectionLineStyle={{ stroke: '#C8F250', strokeWidth: 2, strokeDasharray: '4 4' }}
        onConnect={({ source, target }) => {
          if (!source || !target || source === target) return
          const id = `${source}>${target}`
          if (!project.edges.some((e) => lineId(e) === id)) onConfig((c) => ({ ...c, edges: [...c.edges, { from: source, to: target }] }))
          keep((l) => ({ ...l, hidden: l.hidden.filter((h) => h !== id) }))
          setLine(id)
        }}
        elementsSelectable={false}
        onNodeClick={(_, n) => {
          setLine(null)
          if (n.type === 'section') {
            setGroupSel(null)
            onSelect(n.id)
            return
          }
          onSelect(null)
          setGroupSel((n.data.group as { id: string }).id)
        }}
        onNodeDoubleClick={(_, n) => n.type === 'section' && ctx.canOpen(n.id) && onFocus(n.id)}
        onEdgeClick={(e, edge) => {
          e.stopPropagation()
          // A group-to-group line: pick the group it leaves, which shows its links one by one.
          if (edge.id.startsWith('bundle:')) {
            onSelect(null)
            setLine(null)
            setGroupSel(edge.id.slice('bundle:'.length).split('>')[0])
            return
          }
          setGroupSel(null)
          setLine(edge.id)
        }}
        onPaneClick={() => {
          onSelect(null)
          setLine(null)
          setGroupSel(null)
        }}
        zoomOnDoubleClick={false}
        zIndexMode="manual"
        onMoveStart={(e) => {
          if (e) touched.current = true
        }}
        proOptions={{ hideAttribution: true }}
        colorMode="dark"
      >
        <Background variant={BackgroundVariant.Dots} gap={22} size={1.2} color="#242424" bgColor="#0A0A0A" />

        <Panel position="top-left" className="flow-bar">
          {parent ? (
            <>
              <button type="button" className="crumb" onClick={() => onFocus(null)}>
                Whole platform
              </button>
              <span aria-hidden="true">›</span>
              <b>{parent.name}</b>
              <span aria-hidden="true">·</span>
              <span>{kids.length} inside</span>
            </>
          ) : (
            <>
              <label className="bar-pick">
                View
                <span className="bar-value">
                  {groupBy === 'reach' ? 'Who reaches it' : 'Layers'} ▾
                  <select value={groupBy} onChange={(e) => setGroupBy(e.target.value as GroupBy)} aria-label="View">
                    <option value="flow">Flow</option>
                    <option value="reach">Who reaches it</option>
                    <option value="layer">Layers</option>
                  </select>
                </span>
              </label>
              <span aria-hidden="true">·</span>
              <label className="bar-pick">
                Lines
                <span className="bar-value">
                  {lines === 'curved' ? 'Curved' : 'Straight'} ▾
                  <select value={lines} onChange={(e) => setLines(e.target.value as LineStyle)} aria-label="Lines">
                    <option value="curved">Curved</option>
                    <option value="straight">Straight</option>
                  </select>
                </span>
              </label>
              <span aria-hidden="true">·</span>
              <label className="bar-pick" title="Links on hover: every line grey, a node's own light up when you hover or select it. Links between groups: one line per pair of groups until you pick something. All links: every line in colour.">
                Show
                <span className="bar-value">
                  {show === 'focus' ? 'Links on hover' : show === 'groups' ? 'Links between groups' : 'All links'} ▾
                  <select value={show} onChange={(e) => setShow(e.target.value as LineShow)} aria-label="Show links">
                    <option value="focus">Links on hover</option>
                    <option value="groups">Links between groups</option>
                    <option value="all">All links</option>
                  </select>
                </span>
              </label>
              <span aria-hidden="true">·</span>
              <span className="bar-key">
                <i className="key-line real" />
                real
              </span>
              <span className="bar-key">
                <i className="key-line mocked" />
                mocked
              </span>
              <span aria-hidden="true">·</span>
              <span className="bar-key" title="Outer ring: the share of a section's source files that a test imports or is named after. Inner ring: a quarter each for unit, smoke, regression and e2e.">
                <KindRing counts={{ unit: 1, regression: 1 }} coverage={{ files: 3, tested: 2 }} size={16} />
                files tested · kinds
              </span>
              {hiddenCount > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <button type="button" className="crumb" onClick={() => keep((l) => ({ ...l, hidden: [] }))}>
                    Show {hiddenCount} hidden {hiddenCount === 1 ? 'line' : 'lines'}
                  </button>
                </>
              )}
            </>
          )}
        </Panel>

        <Panel position="bottom-left" className="flow-controls">
          <div className="map-tools">
            {editable && (
              <div className="add-wrap">
                <button
                  type="button"
                  className={`add-btn${menu || adding ? ' on' : ''}`}
                  onClick={() => {
                    setMenu((m) => !m)
                    setAdding(null)
                  }}
                  aria-label="Add a group or section"
                  aria-expanded={menu}
                  title="Add a group or section"
                >
                  +
                </button>
                {menu && (
                  <div className="add-menu" role="menu">
                    {(
                      [
                        ['group', 'Group', 'A box to gather sections in'],
                        ['section', 'Section', 'A node; give it folders in Project configuration']
                      ] as [Adding, string, string][]
                    ).map(([what, label, hint]) => (
                      <button
                        key={what}
                        type="button"
                        role="menuitem"
                        draggable
                        title="Click, then click on the map, or drag it onto the map"
                        onDragStart={(e) => {
                          e.dataTransfer.setData(DRAG_TYPE, what)
                          e.dataTransfer.effectAllowed = 'copy'
                        }}
                        onClick={() => {
                          setAdding(what)
                          setMenu(false)
                        }}
                      >
                        <i className={`add-icon ${what}`} aria-hidden="true" />
                        <span>
                          <b>{label}</b>
                          <small>{hint}</small>
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
            <button type="button" onClick={() => flow.fitView({ ...FIT, duration: 300 })} aria-label="Fit to screen" title="Fit to screen">
              ⤢
            </button>
            <button
              type="button"
              onClick={() => (focus ? onFocus(null) : keep((l) => ({ ...l, views: { ...l.views, [viewKey]: { groups: {}, cards: {} } } })))}
              aria-label={focus ? 'Back to the whole platform' : 'Back to the automatic layout'}
              title={focus ? 'Back to the whole platform' : 'Back to the automatic layout (keeps your groups and lines)'}
            >
              ↻
            </button>
          </div>
          <span className="flow-hint">
            {adding
              ? `Click where the ${adding} goes · Esc to cancel`
              : editable
                ? `${show !== 'all' ? 'Hover or select a node to light up its links · ' : ''}Drag to move · drop a card in a group to move it there · drag from a card’s dot to draw a line · scroll to zoom`
                : 'Drag to move · scroll to zoom'}
          </span>
        </Panel>

        <MiniMap
          className="minimap"
          pannable
          zoomable
          nodeColor={(n) => (n.type === 'section' ? (n.id === selected ? '#C8F250' : '#3A3A3A') : n.type === 'cluster' ? '#2C2C2C' : '#3A3A3A')}
          nodeBorderRadius={2}
          bgColor="#101010"
          maskColor="rgba(16,16,16,0)"
          maskStrokeColor="#3A3A3A"
          maskStrokeWidth={2}
          style={{ width: 200, height: 128 }}
        />
      </ReactFlow>
    </div>
    {groupPane}
    </>
  )
}
