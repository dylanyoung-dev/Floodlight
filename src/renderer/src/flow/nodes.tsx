import { type Coverage } from '../../../shared/extensions'
import type { MapLens } from '../extensions/types'
import { cardOf } from '../extensions'
import { useEffect, useState } from 'react'
import { EyeOff, Trash2 } from 'lucide-react'
import { BaseEdge, EdgeLabelRenderer, Handle, NodeResizer, Position, type Edge, type EdgeProps, type Node, type NodeProps } from '@xyflow/react'
import type { Counts, Kind, Surface } from '../../../shared/types'
import { signed } from '../util'
import TechIcons from './TechIcons'
import { LANE, pathOf } from './route'
import { CARD_H, CARD_W, chipText, techText, type Group } from './layout'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'

// Node and edge components for the canvas. Sizes and colours follow FlowMap.dc.html.

export interface Ctx {
  lens: MapLens // what colours the cards (one extension's view, or none)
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
const LIME = 'var(--c-c8f250)'
const OFF = 'var(--c-2c2c2c)'
const MOCKED = 'var(--c-8ab4ff)'
export function KindRing({ counts, coverage, size = 36, className }: { counts: Counts; coverage?: Coverage; size?: number; className?: string }): JSX.Element {
  const outer = 2 * Math.PI * 16
  const inner = 2 * Math.PI * 10.5
  const share = coverage?.files ? coverage.tested / coverage.files : 0
  return (
    <svg width={size} height={size} viewBox="0 0 36 36" aria-hidden="true" className={cn('flex-none', className)} fill="none">
      <circle cx="18" cy="18" r="16" stroke={OFF} strokeWidth={3} />
      {share > 0 && <circle cx="18" cy="18" r="16" stroke={LIME} strokeWidth={3} strokeLinecap="round" strokeDasharray={`${Math.max(1.5, share * outer)} ${outer}`} transform="rotate(-90 18 18)" />}
      {(['unit', 'smoke', 'regression', 'e2e'] as Kind[]).map((k, i) => (
        <circle key={k} cx="18" cy="18" r="10.5" stroke={counts[k] ? LIME : OFF} strokeWidth={3.5} strokeDasharray={`${inner / 4 - 3} ${inner - (inner / 4 - 3)}`} transform={`rotate(${i * 90 - 90 + 6} 18 18)`} />
      ))}
    </svg>
  )
}

export const coverageText = (c?: Coverage): string | undefined =>
  c?.files ? `${Math.round((c.tested / c.files) * 100)}% of ${c.files.toLocaleString('en-US')} files tested` : undefined

export function SectionNode({ data }: NodeProps<SectionNodeT>): JSX.Element {
  const { surface: s, ctx } = data
  const selected = ctx.selected === s.id
  const face = cardOf(ctx.lens, s, { drift: ctx.drift })
  const moved = face.moved ?? 0
  const dim = !!face.dim
  const stub = (t: Tone): string => (t === 'mocked' ? MOCKED : LIME)
  return (
    <>
      {data.inTone && (
        <svg className={`stub in ${data.inTone} pointer-events-none absolute overflow-visible`} width="12" height={data.inStub} style={{ left: CARD_W / 2 - 6, top: -data.inStub }} aria-hidden="true">
          <line x1="6" y1="0" x2="6" y2={data.inStub - 4} stroke={stub(data.inTone)} strokeWidth={2} strokeDasharray={data.inTone === 'mocked' ? '5 4' : undefined} />
          <path d={`M2 ${data.inStub - 7} L6 ${data.inStub - 1} L10 ${data.inStub - 7} Z`} fill={stub(data.inTone)} />
        </svg>
      )}
      {data.outTone && (
        <svg className={`stub out ${data.outTone} pointer-events-none absolute overflow-visible`} width="12" height={data.outStub} style={{ left: CARD_W / 2 - 6, top: CARD_H }} aria-hidden="true">
          <line x1="6" y1="0" x2="6" y2={data.outStub} stroke={stub(data.outTone)} strokeWidth={2} strokeDasharray={data.outTone === 'mocked' ? '5 4' : undefined} />
        </svg>
      )}
      <Handle type="target" position={Position.Top} className={`dot ${data.inTone ?? 'none'}`} isConnectable={ctx.editable} />
      <div
       
        className={cn(
          'section-card relative box-border flex cursor-pointer items-center gap-2.5 rounded-lg border-2 border-[var(--c-2c2c2c)] bg-[var(--c-121212)] px-3 py-2 leading-4 text-foreground transition-[opacity,border-color,box-shadow]',
          face.status === 'good' && 'border-lime bg-lime-bg',
          face.status === 'fair' && 'border-lime-dim bg-[var(--c-10130a)]',
          face.status === 'poor' && 'border-bad/70 bg-[var(--c-170d0c)]',
          selected && 'border-lime shadow-[0_0_0_4px_rgba(200,242,80,0.14),0_0_34px_rgba(200,242,80,0.4)]'
        )}
        style={{ width: CARD_W, height: CARD_H }}
      >
        {face.badge && (
          <span className={cn('flex flex-none', dim && 'opacity-50')} title={face.badgeTitle}>
            {face.badge}
          </span>
        )}
        <span className={cn('flex min-w-0 flex-col [&>*]:truncate', dim && 'opacity-50')}>
          <b className="text-sm font-bold">{s.name}</b>
          {face.line !== undefined && (
            <span className={cn('font-mono text-[11px] text-text-2', face.setup && 'font-sans text-warn')} title={face.line}>
              {face.line}
            </span>
          )}
          {face.parts && face.parts.length > 0 && (
            <span className="text-xs">
              {face.parts.map((p, i) => (
                <span key={p.tone + i}>
                  {i > 0 && ' · '}
                  <span className={p.tone === 'mocked' ? 'text-mocked' : p.tone === 'accent' ? 'text-[var(--c-a9c65a)]' : p.tone === 'muted' ? 'text-muted-foreground' : p.tone === 'bad' ? 'text-bad' : 'text-lime'}>{p.text}</span>
                </span>
              ))}
            </span>
          )}
        </span>
        {s.tech && (
          <span className={cn('absolute -top-3 left-2.5 flex h-[23px] items-center rounded-full border border-[var(--c-3a3a3a)] bg-background px-2 text-[var(--c-c9c9c4)]', dim && 'border-[var(--c-2c2c2c)] text-[var(--c-77776f)]')}>
            <TechIcons tech={s.tech} size={14} className={dim ? 'opacity-55' : undefined} />
          </span>
        )}
        {moved !== 0 && (
          <span className={cn('absolute -top-[9px] right-2.5 h-4 rounded-full border border-current bg-background px-[5px] font-mono text-[10px] leading-[14px]', moved > 0 ? 'text-lime' : 'text-bad')} title="Change since the previous read">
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
    <div className="absolute top-3 right-4 left-4 truncate text-xs leading-4 text-muted-foreground">
      <b className="text-[13px] font-bold text-foreground">{group.label}</b>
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
      color="var(--c-c8f250)"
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
      <div className={cn('zone relative box-border size-full rounded-[10px] border border-dashed border-[var(--c-444444)] bg-[var(--c-121212)]', group.custom && 'border-[var(--c-4a4a4a)]', ctx.groupSel === group.id && 'border-solid border-lime shadow-[0_0_0_3px_rgba(200,242,80,0.12)]')}>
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
      <div className={cn('zone relative box-border size-full rounded-[10px] border border-dashed border-[var(--c-444444)] bg-[var(--c-121212)]', ctx.groupSel === data.group.id && 'border-solid border-lime shadow-[0_0_0_3px_rgba(200,242,80,0.12)]')}>
        <ZoneLabel group={data.group} />
        <div className="absolute top-11 left-4 flex flex-wrap gap-1.5" style={{ width: data.w - 32 }}>
          {data.group.items.map((s) => (
            <button
              key={s.id}
              type="button"
              className={cn(
                'nodrag inline-flex cursor-pointer items-center rounded-full border border-[var(--c-3a3a3a)] bg-[var(--c-161616)] px-[9px] py-[3px] text-xs leading-4 whitespace-nowrap text-foreground transition-colors hover:border-lime-dim',
                cardOf(ctx.lens, s, {}).dim && 'text-muted-foreground',
                ctx.selected === s.id && 'border-lime shadow-[0_0_0_3px_rgba(200,242,80,0.14)] hover:border-lime'
              )}
              onClick={(e) => (e.stopPropagation(), ctx.onSelect(s.id))}
              draggable={ctx.editable}
              onDragStart={(e) => {
                // Out of the cluster and into a group of cards, or onto the open canvas for a new group.
                e.dataTransfer.setData(SECTION_DRAG, s.id)
                e.dataTransfer.effectAllowed = 'move'
              }}
              title={[techText(s.tech), cardOf(ctx.lens, s, {}).chipTitle].filter(Boolean).join('\n')}
            >
              {s.tech && <TechIcons tech={{ stack: s.tech.stack }} size={11} className="mr-[5px]" />}
              {s.name}&nbsp;<span className="font-mono text-[11px] text-muted-foreground">{chipText(s)}</span>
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
    <div
     
      className="nodrag nopan pointer-events-auto absolute z-[5] flex items-center gap-1 rounded-lg border border-[var(--c-2c2c2c)] bg-popover p-1 shadow-[0_8px_24px_rgba(0,0,0,0.5)]"
      style={{ transform: `translate(-50%, -50%) translate(${at.x}px, ${at.y}px)` }}
      onClick={(e) => e.stopPropagation()}
    >
      {a.auto ? (
        <>
          <span className="px-1.5 text-xs whitespace-nowrap text-muted-foreground">Drawn by Floodlight from which tests use it</span>
          <Button size="sm" variant="outline" className="h-[26px]" onClick={a.onDelete} title="Hide this line (Delete)">
            <EyeOff /> Hide
          </Button>
        </>
      ) : (
        <>
          <Input
            className="h-[26px] w-[120px] bg-background text-xs"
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
          <Button size="sm" variant="outline" className={cn('h-[26px]', a.mocked ? 'text-mocked' : 'text-lime')} onClick={() => a.onMocked(!a.mocked)} title="Real: tests call it for real. Mocked: tests mock this hop.">
            {a.mocked ? 'Mocked' : 'Real'}
          </Button>
          <Button size="sm" variant="ghost" className="h-[26px] text-muted-foreground hover:text-destructive" onClick={a.onDelete} title="Delete this line (Delete)">
            <Trash2 /> Delete
          </Button>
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
           
            className={cn(
              'pointer-events-none absolute box-border h-[22px] rounded-full border bg-background px-2.5 text-[11px] leading-5 whitespace-nowrap text-muted-foreground',
              data.bundle && 'font-semibold',
              data.endLabel && 'h-5 border-[var(--c-2c2c2c)] px-2 leading-[18px] shadow-[0_0_0_3px_var(--c-0a0a0a)]'
            )}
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
                <span className={p.tone === 'mocked' ? 'text-mocked' : 'text-lime'}>{p.text}</span>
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
          ['fl-arrow-real', 'var(--c-c8f250)'],
          ['fl-arrow-mocked', 'var(--c-8ab4ff)']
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
