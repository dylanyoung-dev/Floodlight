import { Handle, Position, type Node, type NodeProps } from '@xyflow/react'
import type { Surface, Tech } from '../../../shared/types'
import { MainIcon } from './TechIcons'
import { KindRing } from './nodes'
import type { Direction } from './arch'

// The flow view's nodes: compact, icon and name, like a cloud architecture diagram.

export interface ArchCtx {
  dir: Direction
  selected: string | null
  canOpen: (id: string) => boolean
  onOpenGroup: (key: string) => void
  onCloseBox: (key: string) => void
}

// Lines leave and enter along the flow: right and left, or bottom and top. Hidden: ELK routes the lines.
function Ends({ dir }: { dir: Direction }): JSX.Element {
  return (
    <>
      <Handle type="target" position={dir === 'RIGHT' ? Position.Left : Position.Top} className="arch-end" isConnectable={false} />
      <Handle type="source" position={dir === 'RIGHT' ? Position.Right : Position.Bottom} className="arch-end" isConnectable={false} />
    </>
  )
}

export type ArchNodeT = Node<{ surface: Surface; ctx: ArchCtx }, 'archNode'>
export function ArchNode({ data }: NodeProps<ArchNodeT>): JSX.Element {
  const { surface: s, ctx } = data
  const kids = ctx.canOpen(s.id)
  if (s.id.startsWith('wf:'))
    return (
      <>
        <Ends dir={ctx.dir} />
        <div className={`arch-node arch-pipeline${ctx.selected === s.id ? ' selected' : ''}`} title={s.blurb}>
          <span className="arch-icon">
            <PipelineIcon kind={s.tech?.type} />
          </span>
          <span className="arch-text">
            <b>{s.name}</b>
            <span>{s.blurb}</span>
          </span>
        </div>
      </>
    )
  return (
    <>
      <Ends dir={ctx.dir} />
      <div className={`arch-node${ctx.selected === s.id ? ' selected' : ''}`} title={kids ? 'Double-click to open its map' : undefined}>
        <span className="arch-icon">
          <MainIcon tech={s.tech} size={26} />
        </span>
        <span className="arch-text">
          <b>{s.name}</b>
          <span>{[s.tech?.type, kids ? 'opens ⤢' : undefined].filter(Boolean).join(' · ') || ' '}</span>
        </span>
        <span className="arch-ring">
          <KindRing counts={s.tests} coverage={s.coverage} size={16} />
        </span>
      </div>
    </>
  )
}

// A workflow: a rocket-ish arrow when it deploys, a tick when it checks, a play button when it's run by hand.
export function PipelineIcon({ kind, size = 24 }: { kind?: string; size?: number }): JSX.Element {
  const stroke = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const }
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={`pipeline-icon ${kind === 'Deploys' ? 'deploy' : kind === 'Checks' ? 'checks' : 'manual'}`} aria-hidden="true">
      <rect x="2.5" y="2.5" width="19" height="19" rx="5" {...stroke} opacity="0.5" />
      {kind === 'Deploys' ? <path d="M12 17V7m0 0-4 4m4-4 4 4" {...stroke} /> : kind === 'Checks' ? <path d="m7.5 12.5 3 3 6-7" {...stroke} /> : <path d="M10 8.5v7l5.5-3.5z" {...stroke} />}
    </svg>
  )
}

// A collapsed group: every node sharing a platform or type, as one. Clicking it selects it, like any
// node; only its own button opens it.
export type ArchGroupT = Node<{ key: string; members: Surface[]; ctx: ArchCtx }, 'archGroup'>
export function ArchGroup({ data }: NodeProps<ArchGroupT>): JSX.Element {
  const { key, members, ctx } = data
  // The group's icon: the platform's logo, or the type's icon.
  const tech: Tech = members.every((m) => m.tech?.type === key) ? { type: key, stack: [] } : { stack: [key] }
  const workflows = members.every((m) => m.id.startsWith('wf:'))
  return (
    <>
      <Ends dir={ctx.dir} />
      <div className={`arch-node arch-group${ctx.selected === `group:${key}` ? ' selected' : ''}`} title={members.map((m) => m.name).join(', ')}>
        <span className="arch-icon">
          {workflows ? <PipelineIcon kind={key} /> : <MainIcon tech={tech} size={26} />}
        </span>
        <span className="arch-text">
          <b>{key}</b>
          <span>
            {members.length} {workflows ? 'workflows' : 'nodes'}
          </span>
        </span>
        <button
          type="button"
          className="arch-toggle nodrag"
          onClick={(e) => (e.stopPropagation(), ctx.onOpenGroup(key))}
          title={`Open ${key} into its ${members.length} ${workflows ? 'workflows' : 'nodes'}`}
          aria-label={`Open ${key}`}
        >
          <ToggleIcon open={false} />
        </button>
      </div>
    </>
  )
}

// Open (corners out) or close (corners in).
function ToggleIcon({ open }: { open: boolean }): JSX.Element {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {open ? <path d="M4 14h6v6M20 10h-6V4M14 10l7-7M3 21l7-7" /> : <path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7" />}
    </svg>
  )
}

// An open group: a box of its nodes. Its own button closes it again.
export type ArchBoxT = Node<{ key: string; label: string; ctx?: ArchCtx; loose?: boolean }, 'archBox'>
export function ArchBox({ data }: NodeProps<ArchBoxT>): JSX.Element {
  return (
    <div className={`arch-box${data.loose ? ' loose' : ''}`}>
      {data.loose || !data.ctx ? (
        <span className="arch-box-head">{data.label}</span>
      ) : (
        <span className="arch-box-head">
          {data.label}
          <button type="button" className="arch-toggle nodrag" onClick={(e) => (e.stopPropagation(), data.ctx!.onCloseBox(data.key))} title="Close it back into one node" aria-label={`Close ${data.key}`}>
            <ToggleIcon open />
          </button>
        </span>
      )}
    </div>
  )
}

export const archNodeTypes = { archNode: ArchNode, archGroup: ArchGroup, archBox: ArchBox }
