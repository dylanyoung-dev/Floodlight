import type { ReactNode } from 'react'
import type { Status } from '../../../shared/extensions'
import { Badge } from '@/components/ui/badge'
import { cn } from '@/lib/utils'
import type { CardPart } from './types'

// Pieces the extensions share: number formats, the change since the window before, and the small parts
// pages and panes draw with.

export const usd = (n: number): string =>
  n >= 10_000 ? `$${(n / 1000).toFixed(0)}k` : n >= 1000 ? `$${(n / 1000).toFixed(1)}k` : `$${n.toLocaleString('en-US', { maximumFractionDigits: n < 10 ? 2 : 0 })}`
export const ms = (n: number): string => (n >= 10_000 ? `${(n / 1000).toFixed(0)} s` : n >= 1000 ? `${(n / 1000).toFixed(1)} s` : `${Math.round(n)} ms`)
export const count = (n: number): string => (n >= 10_000 ? `${(n / 1000).toFixed(0)}k` : n >= 1000 ? `${(n / 1000).toFixed(1)}k` : `${Math.round(n)}`)
export const change = (now: number, before: number): number => (before ? Math.round(((now - before) / before) * 100) : 0)

// "+18% on last month" (or just "+18%" with no since): up is bad for cost, latency and errors, so up reads red and down green.
export function changePart(now: number, before: number, since: string): CardPart | undefined {
  const c = change(now, before)
  const on = since ? ` on ${since}` : ''
  if (Math.abs(c) < 3) return { text: `steady${on}`, tone: 'muted' }
  return { text: `${c > 0 ? '+' : ''}${c}%${on}`, tone: c >= 10 ? 'bad' : c > 0 ? 'accent' : 'real' }
}
export function Change({ now, before, since }: { now: number; before: number; since: string }): JSX.Element | null {
  const p = changePart(now, before, since)
  if (!p) return null
  return <span className={cn('text-xs font-semibold', TONE_TEXT[p.tone])}>{p.text}</span>
}
const TONE_TEXT: Record<CardPart['tone'], string> = { real: 'text-lime', mocked: 'text-mocked', accent: 'text-[var(--c-a9c65a)]', muted: 'text-muted-foreground', bad: 'text-bad' }

export const STATUS_COLOR: Record<Status, string> = { good: 'var(--c-c8f250)', fair: 'var(--c-a9c65a)', poor: 'var(--c-ff7a6b)', none: 'var(--c-4a4a4a)' }

// Made-up numbers say so wherever they show.
export function SampleBadge(): JSX.Element {
  return (
    <Badge variant="warn" title="Made-up numbers, to try out how this extension looks. A real collector replaces them.">
      Sample data
    </Badge>
  )
}

// A bar for a share: of the bill, of the target, of the biggest.
export function Bar({ value, of, status = 'good', className }: { value: number; of: number; status?: Status; className?: string }): JSX.Element {
  const share = of > 0 ? Math.min(1, value / of) : 0
  return (
    <span className={cn('relative block h-1.5 w-full overflow-hidden rounded-full bg-[var(--c-262626)]', className)}>
      <span className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${Math.max(share > 0 ? 2 : 0, share * 100)}%`, background: STATUS_COLOR[status] }} />
    </span>
  )
}

// A plain table for an extension's page.
export function Table({ head, rows, onPick }: { head: { label: string; className?: string }[]; rows: { id: string; cells: ReactNode[]; node?: string }[]; onPick?: (id: string) => void }): JSX.Element {
  const grid = { gridTemplateColumns: head.map((h) => (h.className?.includes('grow') ? 'minmax(0,2fr)' : 'minmax(0,1fr)')).join(' ') }
  return (
    <div className="overflow-hidden rounded-lg border bg-card text-[13px]">
      <div className="grid gap-4 border-b px-4 py-2 text-[11px] font-semibold tracking-[0.04em] text-muted-foreground uppercase" style={grid}>
        {head.map((h) => (
          <span key={h.label} className={cn('truncate', h.className?.includes('num') && 'text-right')}>
            {h.label}
          </span>
        ))}
      </div>
      {rows.map((r) => (
        <div
          key={r.id}
          role={r.node && onPick ? 'button' : undefined}
          tabIndex={r.node && onPick ? 0 : undefined}
          onClick={r.node && onPick ? () => onPick(r.node!) : undefined}
          className={cn('grid items-center gap-4 border-b px-4 py-2.5 last:border-b-0', r.node && onPick && 'cursor-pointer outline-none hover:bg-accent focus-visible:bg-accent')}
          style={grid}
        >
          {r.cells.map((c, i) => (
            <span key={i} className={cn('min-w-0 truncate', head[i]?.className?.includes('num') && 'text-right tabular-nums')}>
              {c}
            </span>
          ))}
        </div>
      ))}
    </div>
  )
}
