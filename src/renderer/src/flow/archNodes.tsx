import { Handle, Position, type Node, type NodeProps } from '@xyflow/react'
import type { Surface, Tech } from '../../../shared/types'
import { MainIcon } from './TechIcons'
import type { ExtensionView, Slot } from '../extensions/types'
import { slotOf } from '../extensions'
import { CircleAlert } from 'lucide-react'
import type { Status } from '../../../shared/extensions'
import type { Direction } from './arch'
import { cn } from '@/lib/utils'
import { toggleClass } from './chrome'

// The flow view's nodes: icon, name and type, like a cloud architecture diagram, then a row for each
// extension that ran (tests, later cost, performance, quality), the same rows on every node.

export interface ArchCtx {
  dir: Direction
  selected: string | null
  slots: ExtensionView[] // the extensions with a row on each node, in order (none: a plain diagram)
  canOpen: (id: string) => boolean
  onOpenGroup: (key: string) => void
  onCloseBox: (key: string) => void
  groupIcon?: (key: string) => Tech | undefined // a group whose key isn't a platform or type (a deployment): its icon
  onOpenLinks?: (id: string) => void // a link group: show its links one by one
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

const NODE =
  'box-border flex size-full cursor-pointer flex-col rounded-[9px] border border-[var(--c-2c2c2c)] bg-[var(--c-121212)] text-left text-foreground transition-[opacity,border-color,box-shadow] hover:border-[var(--c-4a4a4a)]'
const HEAD = 'flex h-[76px] flex-none items-center gap-3 px-3.5'
const TONE: Record<Status, string> = { good: 'text-lime', fair: 'text-[var(--c-a9c65a)]', poor: 'text-bad', none: 'text-muted-foreground' }

// The extensions' rows under a node's header: what each says about it, in a line.
function Slots({ rows }: { rows: Slot[] }): JSX.Element | null {
  if (!rows.length) return null
  return (
    <div className="mx-3.5 flex flex-col border-t border-[var(--c-232323)] pt-[3px] pb-[2px]">
      {rows.map((r) => (
        <div key={r.label} className="flex h-[30px] min-w-0 items-center gap-2.5 text-[13px]" title={r.title}>
          <span className="w-14 flex-none text-[11.5px] font-medium tracking-[0.04em] text-muted-foreground uppercase">{r.label}</span>
          {r.setup ? <CircleAlert className="size-3.5 flex-none text-warn" aria-hidden="true" /> : r.badge && <span className="flex flex-none">{r.badge}</span>}
          <span className={cn('truncate', r.setup ? 'text-warn' : TONE[r.status])}>{r.text}</span>
        </div>
      ))}
    </div>
  )
}
const PICKED = 'border-lime shadow-[0_0_0_1px_var(--c-c8f250)] hover:border-lime'
const ICON = 'grid size-[44px] flex-none place-items-center rounded-[9px] bg-[var(--c-1a1a1a)] text-[var(--c-d8d8d3)]'

function Text({ name, sub, className }: { name: string; sub: string; className?: string }): JSX.Element {
  return (
    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
      <b className={cn('truncate text-[16px] font-semibold', className)}>{name}</b>
      <span className="truncate text-[13px] text-muted-foreground">{sub}</span>
    </span>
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
        <div className={cn(NODE, 'bg-[var(--c-111a10)]', ctx.selected === s.id && PICKED)} title={s.blurb}>
          <span className={HEAD}>
            <span className={ICON}>
              <PipelineIcon kind={s.tech?.type} size={30} />
            </span>
            <Text name={s.name} sub={s.blurb ?? ''} />
          </span>
        </div>
      </>
    )
  return (
    <>
      <Ends dir={ctx.dir} />
      <div className={cn(NODE, ctx.selected === s.id && PICKED)} title={kids ? 'Double-click to open its map' : undefined}>
        <span className={HEAD}>
          <span className={ICON}>
            <MainIcon tech={s.tech} size={34} />
          </span>
          <Text name={s.name} sub={[s.tech?.type, kids ? 'opens ⤢' : undefined].filter(Boolean).join(' · ') || ' '} />
        </span>
        <Slots rows={ctx.slots.flatMap((v) => slotOf(v, s) ?? [])} />
      </div>
    </>
  )
}

// A workflow: a rocket-ish arrow when it deploys, a tick when it checks, a play button when it's run by hand.
export function PipelineIcon({ kind, size = 24 }: { kind?: string; size?: number }): JSX.Element {
  const stroke = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const }
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={kind === 'Deploys' ? 'text-lime' : kind === 'Checks' ? 'text-mocked' : 'text-muted-foreground'} aria-hidden="true">
      <rect x="2.5" y="2.5" width="19" height="19" rx="5" {...stroke} opacity="0.5" />
      {kind === 'Deploys' ? <path d="M12 17V7m0 0-4 4m4-4 4 4" {...stroke} /> : kind === 'Checks' ? <path d="m7.5 12.5 3 3 6-7" {...stroke} /> : <path d="M10 8.5v7l5.5-3.5z" {...stroke} />}
    </svg>
  )
}

// A collapsed group: every node sharing a platform or type, as one. Clicking it selects it, like any
// node; only its own button opens it.
export type ArchGroupT = Node<{ key: string; openKey?: string; members: Surface[]; ctx: ArchCtx }, 'archGroup'>
export function ArchGroup({ data }: NodeProps<ArchGroupT>): JSX.Element {
  const { key, members, ctx } = data
  const openKey = data.openKey ?? key
  // The group's icon: the platform's logo, or the type's icon.
  const tech: Tech = ctx.groupIcon?.(key) ?? (members.every((m) => m.tech?.type === key) ? { type: key, stack: [] } : { stack: [key] })
  const workflows = members.every((m) => m.id.startsWith('wf:'))
  return (
    <>
      <Ends dir={ctx.dir} />
      <div className={cn(NODE, 'border-dashed border-[var(--c-4f6020)] bg-[var(--c-13170b)] hover:border-lime', ctx.selected === `group:${openKey}` && PICKED)} title={members.map((m) => m.name).join(', ')}>
        <span className={HEAD}>
          <span className={ICON}>{workflows ? <PipelineIcon kind={key} size={30} /> : <MainIcon tech={tech} size={34} />}</span>
          <Text name={key} sub={`${members.length} ${workflows ? 'workflows' : 'nodes'}`} className="text-lime" />
          <button
            type="button"
            className={cn(toggleClass, 'nodrag ml-auto')}
            onClick={(e) => (e.stopPropagation(), ctx.onOpenGroup(openKey))}
            title={`Open ${key} into its ${members.length} ${workflows ? 'workflows' : 'nodes'}`}
            aria-label={`Open ${key}`}
          >
            <ToggleIcon open={false} />
          </button>
        </span>
        {!workflows && <Slots rows={ctx.slots.flatMap((v) => (v.groupSlot ? [v.groupSlot(members)] : []))} />}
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
export type ArchBoxT = Node<{ key: string; openKey?: string; label: string; ctx?: ArchCtx; loose?: boolean }, 'archBox'>
export function ArchBox({ data }: NodeProps<ArchBoxT>): JSX.Element {
  const loose = data.loose || !data.ctx
  return (
    <div className={cn('relative box-border size-full rounded-xl', data.loose ? 'border border-dashed border-[var(--c-333333)]' : 'border border-[var(--c-4f6020)] bg-lime/[0.025]')}>
      {data.ctx && !data.loose && <Ends dir={data.ctx.dir} />}
      <span className={cn('absolute top-[7px] left-3.5 flex items-center gap-2 text-xs font-semibold', data.loose ? 'cursor-default text-muted-foreground' : 'text-lime')}>
        {data.label}
        {!loose && (
          <button type="button" className={cn(toggleClass, 'nodrag size-5')} onClick={(e) => (e.stopPropagation(), data.ctx!.onCloseBox(data.openKey ?? data.key))} title="Close it back into one node" aria-label={`Close ${data.key}`}>
            <ToggleIcon open />
          </button>
        )}
      </span>
    </div>
  )
}

// A group of links: a node's links to several nodes of one kind, as one chip with their icons. Its open
// button gives the links back one by one.
export type ArchLinksT = Node<{ id: string; key: string; members: Surface[]; ctx: ArchCtx }, 'archLinks'>
export function ArchLinks({ data }: NodeProps<ArchLinksT>): JSX.Element {
  const { id, key, members, ctx } = data
  const shown = members.slice(0, 3)
  return (
    <>
      <Ends dir={ctx.dir} />
      <div className="flex size-full items-center gap-2 rounded-full border border-dashed border-[var(--c-4f6020)] bg-[var(--c-13170b)] pr-1.5 pl-2.5 hover:border-lime" title={members.map((m) => m.name).join(', ')}>
        <span className="flex shrink-0 -space-x-1">
          {shown.map((m) => (
            <span key={m.id} className="grid size-5 place-items-center rounded-full border border-[var(--c-13170b)] bg-[var(--c-1a1a1a)]">
              <MainIcon tech={m.tech} size={12} />
            </span>
          ))}
        </span>
        <span className="min-w-0 flex-1 truncate text-[11px] font-semibold text-lime">
          {key} <span className="font-normal text-muted-foreground">· {members.length}</span>
        </span>
        {ctx.onOpenLinks && (
          <button type="button" className={cn(toggleClass, 'nodrag size-5 shrink-0')} onClick={(e) => (e.stopPropagation(), ctx.onOpenLinks!(id))} title={`Show these ${members.length} links one by one`} aria-label={`Open the ${key} links`}>
            <ToggleIcon open={false} />
          </button>
        )}
      </div>
    </>
  )
}

export const archNodeTypes = { archNode: ArchNode, archGroup: ArchGroup, archBox: ArchBox, archLinks: ArchLinks }
