import { useEffect, useState } from 'react'
import { BaseEdge, EdgeLabelRenderer, Handle, NodeResizer, Position, type Edge, type EdgeProps, type Node, type NodeProps } from '@xyflow/react'
import type { Counts, Kind, Surface } from '../../../shared/types'
import { total } from '../../../shared/types'
import { signed } from '../util'
import TechIcons from './TechIcons'
import { LANE, pathOf } from './route'
import { CARD_H, CARD_W, chipText, countsText, level, reachParts, techText, type Group } from './layout'

// Node and edge components for the canvas. Sizes and colours follow FlowMap.dc.html.

export interface Ctx {
  kind: Kind | 'all'
  selected: string | null
  onSelect: (id: string) => void
  onOpen: (id: string) => void // open the section's own map
  canOpen: (id: string) => boolean
  drift?: Record<string, Counts>
  // Editing on the map: off in a section's own map for lines and new things, on for moving.
  editable: boolean
  groupSel: string | null // the selected group
  onGroupSelect: (id: string | null) => void
  onResized: (groupId: string, box: { x: number; y: number; w: number; h: number }) => void
}

type Tone = 'real' | 'mocked'
export const SECTION_DRAG = 'application/x-floodlight-section' // a chip dragged out of its cluster
// inStub/outStub: how far the card sits from its group's top and bottom edges, for the line stubs.
export type SectionNodeT = Node<{ surface: Surface; ctx: Ctx; col: number; inTone?: Tone; outTone?: Tone; inStub: number; outStub: number }, 'section'>
export type ZoneNodeT = Node<{ group: Group; w: number; h: number; min: { w: number; h: number }; ctx: Ctx }, 'zone'>
export type ClusterNodeT = Node<{ group: Group; w: number; h: number; min: { w: number; h: number }; ctx: Ctx }, 'cluster'>
// points: the line's route around the groups (route.ts), from the source group's bottom edge to the
// target group's top edge. The short stubs inside the groups are drawn by the cards.
export type FlowEdgeT = Edge<{ tone: Tone; straight: boolean; label?: { text: string; tone: Tone }[]; points: XY[]; picked?: boolean; actions?: LineActions; faded?: boolean; bundle?: boolean; quiet?: boolean; mid?: boolean; endLabel?: 'RIGHT' | 'DOWN' }, 'flow'>
// What the toolbar of a selected line can do. Floodlight's own lines can only be hidden.
export interface LineActions {
  auto: boolean
  label?: string
  mocked?: boolean
  onLabel: (text: string) => void
  onMocked: (mocked: boolean) => void
  onDelete: () => void
}
type XY = { x: number; y: number }

// Two rings. Outer: the share of the section's source files a test reaches. Inner: four quarters, unit,
// smoke, regression and e2e, lit when the section has any of that kind.
export function KindRing({ counts, coverage, size = 36 }: { counts: Counts; coverage?: Surface['coverage']; size?: number }): JSX.Element {
  const outer = 2 * Math.PI * 16
  const inner = 2 * Math.PI * 10.5
  const share = coverage?.files ? coverage.tested / coverage.files : 0
  return (
    <svg width={size} height={size} viewBox="0 0 36 36" aria-hidden="true" className="cov-ring">
      <circle cx="18" cy="18" r="16" className="track" />
      {share > 0 && <circle cx="18" cy="18" r="16" className="share" strokeDasharray={`${Math.max(1.5, share * outer)} ${outer}`} transform="rotate(-90 18 18)" />}
      {(['unit', 'smoke', 'regression', 'e2e'] as Kind[]).map((k, i) => (
        <circle key={k} cx="18" cy="18" r="10.5" className={`kind ${counts[k] ? 'on' : 'off'}`} strokeDasharray={`${inner / 4 - 3} ${inner - (inner / 4 - 3)}`} transform={`rotate(${i * 90 - 90 + 6} 18 18)`} />
      ))}
    </svg>
  )
}

export const coverageText = (c?: Surface['coverage']): string | undefined =>
  c?.files ? `${Math.round((c.tested / c.files) * 100)}% of ${c.files.toLocaleString('en-US')} files tested` : undefined

export function SectionNode({ data }: NodeProps<SectionNodeT>): JSX.Element {
  const { surface: s, ctx } = data
  const selected = ctx.selected === s.id
  const moved = ctx.drift?.[s.id] ? total(ctx.drift[s.id]) : 0
  const tier = level(s, ctx.kind)
  const counts = countsText(s.tests) || 'no tests'
  return (
    <>
      {data.inTone && (
        <svg className={`stub in ${data.inTone}`} width="12" height={data.inStub} style={{ left: CARD_W / 2 - 6, top: -data.inStub }} aria-hidden="true">
          <line x1="6" y1="0" x2="6" y2={data.inStub - 4} />
          <path d={`M2 ${data.inStub - 7} L6 ${data.inStub - 1} L10 ${data.inStub - 7} Z`} />
        </svg>
      )}
      {data.outTone && (
        <svg className={`stub out ${data.outTone}`} width="12" height={data.outStub} style={{ left: CARD_W / 2 - 6, top: CARD_H }} aria-hidden="true">
          <line x1="6" y1="0" x2="6" y2={data.outStub} />
        </svg>
      )}
      <Handle type="target" position={Position.Top} className={`dot ${data.inTone ?? 'none'}`} isConnectable={ctx.editable} />
      <div className={`card ${tier}${selected ? ' selected' : ''}`} style={{ width: CARD_W, height: CARD_H }}>
        <span className="ring-wrap" title={[coverageText(s.coverage) ?? 'No source files found for this section', `Kinds: ${(['unit', 'smoke', 'regression', 'e2e'] as Kind[]).filter((k) => s.tests[k]).join(', ') || 'none'}`].join('\n')}>
          <KindRing counts={s.tests} coverage={s.coverage} />
        </span>
        <span className="card-text">
          <b>{s.name}</b>
          <span className="counts" title={counts}>
            {counts}
          </span>
          <span className="reach">
            {reachParts(s).map((p, i) => (
              <span key={p.tone + i}>
                {i > 0 && ' · '}
                <span className={`tone-${p.tone}`}>{p.text}</span>
              </span>
            ))}
          </span>
        </span>
        {s.tech && (
          <span className="tech">
            <TechIcons tech={s.tech} size={14} />
          </span>
        )}
        {moved !== 0 && (
          <span className={`drift ${moved > 0 ? 'up' : 'down'}`} title="Change since the previous read">
            {signed(moved)}
          </span>
        )}
      </div>
      <Handle type="source" position={Position.Bottom} className={`dot ${data.outTone ?? 'none'}`} isConnectable={ctx.editable} title="Drag to another section to draw a line" />
    </>
  )
}

function ZoneLabel({ group }: { group: Group }): JSX.Element {
  return (
    <div className="zone-label">
      <b>{group.label}</b>
      {group.hint && <> · {group.hint}</>}
    </div>
  )
}

// Corners and sides to resize a group by, shown when the pointer is over it.
function Resizer({ id, min, ctx, groupId }: { id: string; min: { w: number; h: number }; ctx: Ctx; groupId: string }): JSX.Element {
  return (
    <NodeResizer
      nodeId={id}
      minWidth={min.w}
      minHeight={min.h}
      isVisible
      color="#C8F250"
      handleClassName="resize-handle"
      lineClassName="resize-line"
      onResizeEnd={(_, b) => ctx.onResized(groupId, { x: b.x, y: b.y, w: b.width, h: b.height })}
    />
  )
}

export function ZoneNode({ id, data }: NodeProps<ZoneNodeT>): JSX.Element {
  const { group, ctx } = data
  return (
    <>
      <Resizer id={id} min={data.min} ctx={ctx} groupId={group.id} />
      <div className={`zone${group.custom ? ' custom' : ''}${ctx.groupSel === group.id ? ' picked' : ''}`} style={{ width: '100%', height: '100%' }}>
        <ZoneLabel group={group} />
      </div>
    </>
  )
}

export function ClusterNode({ id, data }: NodeProps<ClusterNodeT>): JSX.Element {
  const { ctx } = data
  return (
    <>
      <Resizer id={id} min={data.min} ctx={ctx} groupId={data.group.id} />
      <div className={`zone${ctx.groupSel === data.group.id ? ' picked' : ''}`} style={{ width: '100%', height: '100%' }}>
        <ZoneLabel group={data.group} />
        <div className="chips" style={{ width: data.w - 32 }}>
          {data.group.items.map((s) => (
            <button
              key={s.id}
              type="button"
              className={`chip nodrag ${level(s, ctx.kind)}${ctx.selected === s.id ? ' selected' : ''}`}
              onClick={(e) => (e.stopPropagation(), ctx.onSelect(s.id))}
              draggable={ctx.editable}
              onDragStart={(e) => {
                // Out of the cluster and into a group of cards, or onto the open canvas for a new group.
                e.dataTransfer.setData(SECTION_DRAG, s.id)
                e.dataTransfer.effectAllowed = 'move'
              }}
              title={[techText(s.tech), countsText(s.tests) || 'no tests'].filter(Boolean).join('\n')}
            >
              {s.tech && <TechIcons tech={{ stack: s.tech.stack }} size={11} />}
              {s.name} <span className="chip-count">{chipText(s)}</span>
            </button>
          ))}
        </div>
      </div>
    </>
  )
}

// The point halfway along a route, for the selected line's toolbar.
function midpoint(pts: XY[]): XY {
  const segs = pts.slice(1).map((p, i) => Math.hypot(p.x - pts[i].x, p.y - pts[i].y))
  let left = segs.reduce((a, b) => a + b, 0) / 2
  for (let i = 0; i < segs.length; i++) {
    if (left <= segs[i]) {
      const k = segs[i] ? left / segs[i] : 0
      return { x: pts[i].x + (pts[i + 1].x - pts[i].x) * k, y: pts[i].y + (pts[i + 1].y - pts[i].y) * k }
    }
    left -= segs[i]
  }
  return pts[0] ?? { x: 0, y: 0 }
}

function LineBar({ at, a }: { at: XY; a: LineActions }): JSX.Element {
  const [text, setText] = useState(a.label ?? '')
  useEffect(() => setText(a.label ?? ''), [a.label])
  return (
    <div className="line-bar nodrag nopan" style={{ transform: `translate(-50%, -50%) translate(${at.x}px, ${at.y}px)` }} onClick={(e) => e.stopPropagation()}>
      {a.auto ? (
        <>
          <span className="line-bar-note">Drawn by Floodlight from which tests use it</span>
          <button type="button" onClick={a.onDelete} title="Hide this line (Delete)">
            Hide
          </button>
        </>
      ) : (
        <>
          <input
            value={text}
            placeholder="Label"
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              e.stopPropagation()
              if (e.key === 'Enter') a.onLabel(text)
            }}
            onBlur={() => text !== (a.label ?? '') && a.onLabel(text)}
            aria-label="Line label"
          />
          <button type="button" className={a.mocked ? 'mocked' : 'real'} onClick={() => a.onMocked(!a.mocked)} title="Real: tests call it for real. Mocked: tests mock this hop.">
            {a.mocked ? 'Mocked' : 'Real'}
          </button>
          <button type="button" onClick={a.onDelete} title="Delete this line (Delete)">
            Delete
          </button>
        </>
      )}
    </div>
  )
}

// Flow view: where a label goes. The last straight stretch along the flow that's long enough to hold
// it, nearest the target (lines out of one node share a trunk, so labels at their middles would pile up,
// and the last stretch between two side-by-side nodes is often too short and would cover a node).
// Null when no stretch fits; the pane's Links list still names the link.
export function labelSpot(pts: XY[], dir: 'RIGHT' | 'DOWN', text: string): XY | null {
  const need = dir === 'RIGHT' ? text.length * 6.2 + 34 : 34
  for (let i = pts.length - 1; i > 0; i--) {
    const a = pts[i - 1]
    const b = pts[i]
    const along = dir === 'RIGHT' ? Math.abs(a.y - b.y) < 0.5 && b.x - a.x : Math.abs(a.x - b.x) < 0.5 && b.y - a.y
    if (typeof along === 'number' && along >= need) return b
  }
  return null
}
// Failing that, the middle of the longest stretch, if it's long enough to be worth it.
export function labelMid(pts: XY[]): XY | null {
  let best: XY | null = null
  let len = 60
  for (let i = 1; i < pts.length; i++) {
    const d = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y)
    if (d > len) (len = d), (best = { x: (pts[i].x + pts[i - 1].x) / 2, y: (pts[i].y + pts[i - 1].y) / 2 })
  }
  return best
}

// A line: 2px, lime when real and dashed blue when mocked, with a small arrowhead and a pill label.
export function FlowEdge({ id, data }: EdgeProps<FlowEdgeT>): JSX.Element {
  const pts = data?.points ?? []
  const tone = data?.tone ?? 'real'
  // The label sits on the last drop into the target group, or on the crossing just above it.
  const end = pts[pts.length - 1]
  const at = data?.mid ? midpoint(pts) : end ? { x: end.x, y: end.y - LANE } : { x: 0, y: 0 }
  const spot = data?.endLabel && data.label ? labelSpot(pts, data.endLabel, data.label.map((p) => p.text).join(' · ')) : null
  const fallback = data?.endLabel && data.label && !spot ? labelMid(pts) : null
  return (
    <>
      <BaseEdge id={id} path={pathOf(pts, data?.straight ? 0 : 14)} className={`flow-line ${tone}${data?.picked ? ' picked' : ''}${data?.faded ? ' faded' : ''}${data?.quiet ? ' quiet' : ''}${data?.bundle ? ' bundle' : ''}`} interactionWidth={16} />
      {data?.picked && data.actions && pts.length > 1 && (
        <EdgeLabelRenderer>
          <LineBar at={midpoint(pts)} a={data.actions} />
        </EdgeLabelRenderer>
      )}
      {data?.label && (!data.endLabel || spot || fallback) && (
        <EdgeLabelRenderer>
          <div
            className={`edge-label${data.bundle ? ' bundle' : ''}${data.endLabel ? ' at-end' : ''}`}
            style={{
              // Flow view: just before the line enters its target, so each label has a place of its own
              // (lines out of one node share a trunk, and labels at their middles would pile up).
              transform:
                data.endLabel === 'RIGHT' && spot
                  ? `translate(-100%, -50%) translate(${spot.x - 10}px, ${spot.y}px)`
                  : data.endLabel === 'DOWN' && spot
                    ? `translate(-50%, -100%) translate(${spot.x}px, ${spot.y - 8}px)`
                    : fallback
                      ? `translate(-50%, -50%) translate(${fallback.x}px, ${fallback.y}px)`
                      : `translate(-50%, -50%) translate(${at.x}px, ${at.y}px)`
            }}
          >
            {data.label.map((p, i) => (
              <span key={i}>
                {i > 0 && ' · '}
                <span className={p.tone}>{p.text}</span>
              </span>
            ))}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  )
}

// The arrowheads, once per document: M0 0 L4 2 L0 4 Z, 5×5, in stroke-width units, as in the design.
export function ArrowDefs(): JSX.Element {
  return (
    <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden="true">
      <defs>
        {[
          ['fl-arrow-real', '#C8F250'],
          ['fl-arrow-mocked', '#8AB4FF']
        ].map(([id, color]) => (
          <marker key={id} id={id} orient="auto" markerWidth="5" markerHeight="5" refX="2" refY="2" overflow="visible">
            <path d="M0 0 L4 2 L0 4 Z" fill={color} />
          </marker>
        ))}
      </defs>
    </svg>
  )
}

export const nodeTypes = { section: SectionNode, zone: ZoneNode, cluster: ClusterNode }
export const edgeTypes = { flow: FlowEdge }
