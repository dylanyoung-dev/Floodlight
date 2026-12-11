import { useEffect, useMemo, useState } from 'react'
import { Background, BackgroundVariant, MiniMap, Panel, ReactFlow, useReactFlow, type Edge as RFEdge, type Node } from '@xyflow/react'
import type { Edge, NodeRole, ProjectConfig, Snapshot } from '../../../shared/types'
import { NODE_H, NODE_W, place, plan, type ArchItem, type ArchLine, type CollapseBy, type Direction } from './arch'
import { archNodeTypes, type ArchCtx } from './archNodes'
import { edgeTypes, type FlowEdgeT } from './nodes'
import type { GroupBy } from './layout'

interface Props {
  snapshot: Snapshot
  project: ProjectConfig
  links: Edge[] // the lines to lay out (hidden ones left out)
  selected: string | null
  onSelect: (id: string | null) => void
  onFocus: (id: string) => void // open a node's own map
  groupBy: GroupBy
  onGroupBy: (g: GroupBy) => void
}

const FIT = { padding: 0.08, maxZoom: 1.4 } as const
const stored = <T extends string>(key: string, ok: readonly T[], fallback: T): T => {
  const v = localStorage.getItem(key) as T | null
  return v && ok.includes(v) ? v : fallback
}

// The flow view, the main map: laid out from its links by ELK, nodes collapsed by provider or type.
export default function ArchView({ snapshot, project, links, selected, onSelect, onFocus, groupBy, onGroupBy }: Props): JSX.Element {
  const flow = useReactFlow()
  const [dir, setDir] = useState<Direction>(() => stored('floodlight.flow.dir', ['RIGHT', 'DOWN'] as const, 'RIGHT'))
  const [by, setBy] = useState<CollapseBy>(() => stored('floodlight.flow.collapse', ['platform', 'type', 'none'] as const, 'platform'))
  const [open, setOpen] = useState<Set<string>>(new Set())
  // Shared code and tooling (libraries, test suites, scripts) aren't parts of the running system, and they
  // link to everything; left out of the flow unless asked for.
  const [code, setCode] = useState(() => localStorage.getItem('floodlight.flow.code') === 'shown')
  useEffect(() => localStorage.setItem('floodlight.flow.code', code ? 'shown' : 'hidden'), [code])
  const [hover, setHover] = useState<string | null>(null)
  const [laid, setLaid] = useState<{ items: ArchItem[]; lines: ArchLine[] } | null>(null)
  useEffect(() => localStorage.setItem('floodlight.flow.dir', dir), [dir])
  useEffect(() => {
    localStorage.setItem('floodlight.flow.collapse', by)
    setOpen(new Set())
  }, [by])

  const roles = useMemo(() => new Map(project.sections.flatMap((c) => (c.role ? [[c.id, c.role] as [string, NodeRole]] : []))), [project.sections])
  const surfaces = useMemo(() => (code ? snapshot.surfaces : snapshot.surfaces.filter((x) => x.layer !== 'shared' && x.layer !== 'tooling')), [snapshot.surfaces, code])
  const hiddenCode = snapshot.surfaces.length - surfaces.length
  const p = useMemo(() => plan(surfaces, links, by, open), [surfaces, links, by, open])
  useEffect(() => {
    let live = true
    place(p, roles, dir).then((r) => live && setLaid(r), (err) => console.error('Floodlight: flow layout failed', err))
    return () => {
      live = false
    }
  }, [p, roles, dir])
  // Fit when the layout's shape changes (not on every hover).
  // (After React Flow has measured the new nodes, hence the short wait.)
  const shape = laid ? `${dir}|${by}|${code}|${[...open].join(',')}|${laid.items.length}` : ''
  useEffect(() => {
    if (!shape) return
    const t = setTimeout(() => void flow.fitView({ ...FIT, duration: 250 }), 80)
    return () => clearTimeout(t)
  }, [shape]) // eslint-disable-line react-hooks/exhaustive-deps

  const ctx: ArchCtx = useMemo(
    () => ({
      dir,
      selected,
      canOpen: (id) => (snapshot.children?.[id]?.length ?? 0) > 0,
      onOpenGroup: (key) => setOpen((o) => new Set([...o, key])),
      onCloseBox: (key) => setOpen((o) => new Set([...o].filter((k) => k !== key)))
    }),
    [dir, selected, snapshot.children]
  )

  const nodes: Node[] = useMemo(
    () =>
      (laid?.items ?? []).map((i): Node => {
        const base = { id: i.id, position: { x: i.x, y: i.y }, ...(i.parent ? { parentId: i.parent } : {}), draggable: false, selectable: false }
        if (i.kind === 'box' || i.kind === 'loose')
          return { ...base, type: 'archBox', width: i.w, height: i.h, zIndex: 0, data: { key: i.key ?? '', label: i.kind === 'loose' ? 'Not linked yet' : `${i.key} · ${i.members?.length}`, ctx, loose: i.kind === 'loose' } }
        if (i.kind === 'group') return { ...base, type: 'archGroup', width: NODE_W, height: NODE_H, zIndex: 2, data: { key: i.key, members: i.members, ctx } }
        return { ...base, type: 'archNode', width: NODE_W, height: NODE_H, zIndex: 2, data: { surface: i.surface, ctx } }
      }),
    [laid, ctx]
  )

  // What's in focus: the hovered or selected node (or the group it's collapsed into), and its neighbours.
  const lit = useMemo(() => new Set([selected, hover].flatMap((id) => (id ? [p.rep.get(id) ?? id] : []))), [selected, hover, p.rep])
  const bright = useMemo(() => {
    const b = new Set(lit)
    for (const l of laid?.lines ?? []) {
      if (lit.has(l.from)) b.add(l.to)
      if (lit.has(l.to)) b.add(l.from)
    }
    return b
  }, [lit, laid])
  const edges: RFEdge[] = useMemo(
    () =>
      (laid?.lines ?? []).map((l): FlowEdgeT => {
        const on = lit.has(l.from) || lit.has(l.to)
        const tone = l.mocked ? ('mocked' as const) : ('real' as const)
        const text = l.count > 1 ? `${l.count} links` : l.label
        return {
          id: l.id,
          source: l.from,
          target: l.to,
          type: 'flow',
          zIndex: on ? 1 : 0,
          data: { tone, straight: true, points: l.points, quiet: !on, mid: true, label: on && text ? [{ text, tone }] : undefined }
        }
      }),
    [laid, lit]
  )
  const dimCss = useMemo(() => {
    if (!lit.size) return ''
    const ids = [...bright].map((id) => `[data-id="${CSS.escape(id)}"]`).join(',')
    return `.arch.lit :is(.react-flow__node-archNode, .react-flow__node-archGroup) { opacity: 0.3; } .arch.lit :is(.react-flow__node-archNode, .react-flow__node-archGroup):is(${ids}) { opacity: 1; }`
  }, [lit, bright])

  return (
    <div className={`flow arch${lit.size ? ' lit' : ''}`}>
      {dimCss && <style>{dimCss}</style>}
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={archNodeTypes}
        edgeTypes={edgeTypes}
        nodesDraggable={false}
        nodesConnectable={false}
        elementsSelectable={false}
        minZoom={0.1}
        maxZoom={2}
        proOptions={{ hideAttribution: true }}
        onNodeClick={(_, n) => n.type === 'archNode' && onSelect(n.id)}
        onNodeDoubleClick={(_, n) => n.type === 'archNode' && ctx.canOpen(n.id) && onFocus(n.id)}
        onNodeMouseEnter={(_, n) => (n.type === 'archNode' || n.type === 'archGroup') && setHover(n.id)}
        onNodeMouseLeave={(_, n) => setHover((h) => (h === n.id ? null : h))}
        onPaneClick={() => onSelect(null)}
      >
        <Background variant={BackgroundVariant.Dots} gap={24} size={1} color="#222" />
        <Panel position="top-left" className="flow-bar">
          <label className="bar-pick">
            View
            <span className="bar-value">
              Flow ▾
              <select value={groupBy} onChange={(e) => onGroupBy(e.target.value as GroupBy)} aria-label="View">
                <option value="flow">Flow</option>
                <option value="reach">Who reaches it</option>
                <option value="layer">Layers</option>
              </select>
            </span>
          </label>
          <span aria-hidden="true">·</span>
          <label className="bar-pick">
            Flow
            <span className="bar-value">
              {dir === 'RIGHT' ? 'Left to right' : 'Top to bottom'} ▾
              <select value={dir} onChange={(e) => setDir(e.target.value as Direction)} aria-label="Flow direction">
                <option value="RIGHT">Left to right</option>
                <option value="DOWN">Top to bottom</option>
              </select>
            </span>
          </label>
          <span aria-hidden="true">·</span>
          <label className="bar-pick">
            Collapse
            <span className="bar-value">
              {by === 'platform' ? 'Providers' : by === 'type' ? 'Types' : 'Nothing'} ▾
              <select value={by} onChange={(e) => setBy(e.target.value as CollapseBy)} aria-label="Collapse">
                <option value="platform">Providers (AWS, Cloudflare, Vercel)</option>
                <option value="type">Types (Functions, Database…)</option>
                <option value="none">Nothing</option>
              </select>
            </span>
          </label>
          <span aria-hidden="true">·</span>
          <label className="bar-pick" title="Shared libraries, test suites and scripts: part of the code, not the running system">
            Code &amp; tooling
            <span className="bar-value">
              {code ? 'Shown' : `Hidden${hiddenCode ? ` (${hiddenCode})` : ''}`} ▾
              <select value={code ? 'shown' : 'hidden'} onChange={(e) => setCode(e.target.value === 'shown')} aria-label="Code and tooling">
                <option value="hidden">Hidden</option>
                <option value="shown">Shown</option>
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
        </Panel>
        <Panel position="bottom-left" className="flow-controls">
          <div className="map-tools">
            <button type="button" onClick={() => void flow.fitView({ ...FIT, duration: 300 })} aria-label="Fit to screen" title="Fit to screen">
              ⤢
            </button>
          </div>
          <span className="flow-hint">Hover or select a node to light up its links · click a provider or type to open it · double-click a node to open its own map</span>
        </Panel>
        <MiniMap className="minimap" pannable zoomable nodeColor={(n) => (n.type === 'archBox' ? '#1c1c1c' : n.id === selected ? '#C8F250' : '#3A3A3A')} nodeBorderRadius={2} bgColor="#101010" maskColor="rgba(16,16,16,0)" maskStrokeColor="#3A3A3A" maskStrokeWidth={2} style={{ width: 200, height: 128 }} />
      </ReactFlow>
      {!laid && <div className="arch-wait muted">Laying out…</div>}
    </div>
  )
}
