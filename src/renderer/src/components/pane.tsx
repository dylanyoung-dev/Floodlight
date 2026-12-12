import type { ComponentProps, ReactNode } from 'react'
import { cn } from '@/lib/utils'

// The pieces of the right-hand pane (a node, a group, a link, a workflow), so they all read the same.

export function Pane({ className, children }: { className?: string; children: ReactNode }): JSX.Element {
  return (
    <aside className={cn('flex min-h-0 flex-col gap-5 overflow-auto border-l bg-[var(--c-101010)] px-5 pt-4 pb-8 max-wide:px-4', className)}>
      {children}
    </aside>
  )
}

// What's selected: "Selected · kind", its options, its name, then whatever describes it.
export function PaneHead({ eyebrow, action, title, children }: { eyebrow: ReactNode; action?: ReactNode; title: ReactNode; children?: ReactNode }): JSX.Element {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex min-h-8 items-center justify-between gap-2">
        <span className="text-[11px] font-semibold tracking-[0.08em] text-lime uppercase">{eyebrow}</span>
        {action}
      </div>
      {title}
      {children}
    </div>
  )
}

export function PaneTitle({ className, ...p }: ComponentProps<'h2'>): JSX.Element {
  return <h2 className={cn('text-[22px] leading-7 font-bold tracking-tight', className)} {...p} />
}

export function PaneSub({ className, ...p }: ComponentProps<'span'>): JSX.Element {
  return <span className={cn('text-xs leading-relaxed [overflow-wrap:anywhere] text-muted-foreground', className)} {...p} />
}

// A titled part of the pane, with a count or an action on the right.
export function PaneBlock({ title, meta, className, children }: { title: ReactNode; meta?: ReactNode; className?: string; children: ReactNode }): JSX.Element {
  return (
    <section className={cn('flex flex-col gap-2', className)}>
      <div className="flex min-h-6 items-center justify-between gap-3">
        <h3 className="text-[11px] font-semibold tracking-[0.08em] text-muted-foreground uppercase">{title}</h3>
        {meta && <span className="text-xs text-muted-foreground tabular-nums">{meta}</span>}
      </div>
      {children}
    </section>
  )
}

export function PaneNote({ className, ...p }: ComponentProps<'div'>): JSX.Element {
  return <div className={cn('rounded-lg border bg-[var(--c-070707)] px-3.5 py-3 text-xs leading-relaxed text-muted-foreground', className)} {...p} />
}

// Counts by kind of test, as tiles.
export function Tiles({ tiles }: { tiles: { label: string; value: ReactNode; sub: ReactNode }[] }): JSX.Element {
  return (
    <div className="grid grid-cols-3 gap-2">
      {tiles.map((t) => (
        <div key={t.label} className="flex flex-col gap-0.5 rounded-lg border bg-card px-3 py-2.5">
          <span className="text-xs text-muted-foreground">{t.label}</span>
          <span className="flex items-center gap-1.5 text-lg font-bold tabular-nums">{t.value}</span>
          <span className="text-[11px] text-muted-foreground">{t.sub}</span>
        </div>
      ))}
    </div>
  )
}

// A bar of segments in proportion: lime, dim lime, grey, dark.
export type Tier = 'regression' | 'smoke' | 'unit' | 'none'
const SEG: Record<Tier, string> = { regression: 'bg-lime', smoke: 'bg-[var(--c-6f8530)]', unit: 'bg-[var(--c-444444)]', none: 'bg-[var(--c-2c2c2c)]' }
export const LEGEND: Record<Tier, string> = { regression: 'text-lime', smoke: 'text-[var(--c-a9c65a)]', unit: 'text-[var(--c-9a9a95)]', none: 'text-foreground' }
export function Segments({ parts, height, label }: { parts: [Tier, number][]; height: number; label: string }): JSX.Element {
  return (
    <span role="img" aria-label={label} className="flex gap-0.5 overflow-hidden rounded-[3px]" style={{ height }}>
      {parts
        .filter(([, n]) => n > 0)
        .map(([t, n]) => (
          <span key={t} className={cn('rounded-[2px]', SEG[t])} style={{ flex: n }} />
        ))}
    </span>
  )
}

// A row in a list: a name and a count, optionally something under it. Buttons when it opens something.
export function ListRow({ onClick, title, children, className }: { onClick?: () => void; title?: string; children: ReactNode; className?: string }): JSX.Element {
  const cls = cn('flex w-full flex-col gap-1.5 border-b border-[var(--c-1e1e1e)] py-2 text-left last:border-b-0', onClick && 'group cursor-pointer outline-none focus-visible:bg-accent', className)
  return onClick ? (
    <button type="button" className={cls} onClick={onClick} title={title}>
      {children}
    </button>
  ) : (
    <div className={cls} title={title}>
      {children}
    </div>
  )
}

export function RowName({ name, count, mono }: { name: ReactNode; count?: ReactNode; mono?: boolean }): JSX.Element {
  return (
    <span className="flex min-w-0 items-baseline justify-between gap-3 text-[13px]">
      <span className={cn('min-w-0 truncate transition-colors group-hover:text-lime', mono && 'font-mono text-xs')}>{name}</span>
      {count != null && <span className="shrink-0 text-xs whitespace-nowrap text-muted-foreground tabular-nums">{count}</span>}
    </span>
  )
}

// Properties set by hand: a label, then its control.
export function Props({ children }: { children: ReactNode }): JSX.Element {
  return <div className="flex flex-col gap-3 rounded-lg border bg-card px-3.5 py-3">{children}</div>
}

export function Prop({ label, stacked, children }: { label: ReactNode; stacked?: boolean; children: ReactNode }): JSX.Element {
  return (
    <div className={cn('grid items-center gap-2', stacked ? 'grid-cols-1 gap-1.5' : 'grid-cols-[104px_1fr]')}>
      <span className="text-[11px] tracking-[0.06em] text-muted-foreground uppercase">{label}</span>
      {children}
    </div>
  )
}

// Pick one of a few (click again to clear), as pills. `implied` marks the one that follows from something
// else, dashed.
export function Pills<T extends string>({ options, value, implied, onPick, label }: { options: { id: T; label: string; hint?: string }[]; value?: T; implied?: T; onPick: (id: T) => void; label: string }): JSX.Element {
  return (
    <div className="flex flex-wrap gap-1" role="radiogroup" aria-label={label}>
      {options.map((o) => {
        const on = value === o.id
        return (
          <button
            key={o.id}
            type="button"
            role="radio"
            aria-checked={on}
            title={o.hint}
            onClick={() => onPick(o.id)}
            className={cn(
              'h-6 cursor-pointer rounded-full border border-[var(--c-333333)] px-2.5 text-xs text-muted-foreground transition-colors outline-none hover:border-[var(--c-4a4a4a)] hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50',
              on && 'border-lime bg-lime font-medium text-primary-foreground hover:border-lime hover:text-primary-foreground',
              !on && implied === o.id && 'border-dashed border-lime-dim text-lime'
            )}
          >
            {o.label}
          </button>
        )
      })}
    </div>
  )
}

// A small rounded tag: lime for what ships, blue for mocked.
export function Chip({ tone, className, ...p }: ComponentProps<'span'> & { tone?: 'lime' | 'mocked' }): JSX.Element {
  return (
    <span
      className={cn(
        'inline-flex h-5 items-center rounded-full border border-[var(--c-333333)] px-2 text-[11px] whitespace-nowrap text-muted-foreground',
        tone === 'lime' && 'border-lime-dim/70 text-lime',
        tone === 'mocked' && 'border-[var(--c-23314a)] text-mocked',
        className
      )}
      {...p}
    />
  )
}
