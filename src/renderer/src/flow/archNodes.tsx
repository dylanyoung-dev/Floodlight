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

// A collapsed group: every node sharing a platform or type, as one. Click to open it.
export type ArchGroupT = Node<{ key: string; members: Surface[]; ctx: ArchCtx }, 'archGroup'>
export function ArchGroup({ data }: NodeProps<ArchGroupT>): JSX.Element {
  const { key, members, ctx } = data
  // The group's icon: the platform's logo, or the type's icon.
  const tech: Tech = members.every((m) => m.tech?.type === key) ? { type: key, stack: [] } : { stack: [key] }
  return (
    <>
      <Ends dir={ctx.dir} />
      <button type="button" className="arch-node arch-group" onClick={() => ctx.onOpenGroup(key)} title={`Open: ${members.map((m) => m.name).join(', ')}`}>
        <span className="arch-icon">
          <MainIcon tech={tech} size={26} />
        </span>
        <span className="arch-text">
          <b>{key}</b>
          <span>{members.length} nodes · open ⤢</span>
        </span>
      </button>
    </>
  )
}

// An open group: a box of its nodes. Its header closes it again.
export type ArchBoxT = Node<{ key: string; label: string; ctx?: ArchCtx; loose?: boolean }, 'archBox'>
export function ArchBox({ data }: NodeProps<ArchBoxT>): JSX.Element {
  return (
    <div className={`arch-box${data.loose ? ' loose' : ''}`}>
      {data.loose || !data.ctx ? (
        <span className="arch-box-head">{data.label}</span>
      ) : (
        <button type="button" className="arch-box-head" onClick={() => data.ctx!.onCloseBox(data.key)} title="Close it back into one node">
          {data.label} <span className="muted">· close ⤡</span>
        </button>
      )}
    </div>
  )
}

export const archNodeTypes = { archNode: ArchNode, archGroup: ArchGroup, archBox: ArchBox }
