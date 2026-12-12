import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

// The building blocks of Floodlight's settings-style pages (Settings, a workspace's configuration, New
// workspace), so they share one rhythm: a scrolling body with a readable column, titled sections, and
// rows of label and control on a card.

// A page: the header above, this scrolling below. The column hugs the left on ordinary screens and
// centres, a little wider, on wide ones (the scrollbar stays at the window's edge either way).
export function PageBody({ width = 'narrow', className, children }: { width?: 'narrow' | 'wide'; className?: string; children: ReactNode }): JSX.Element {
  return (
    <div data-tw className="min-h-0 flex-1 overflow-auto">
      <div
        className={cn(
          'flex w-full flex-col gap-9 px-6 pt-7 pb-16',
          width === 'narrow' ? 'max-w-[800px] min-[1600px]:mx-auto min-[1600px]:max-w-[920px]' : 'max-w-[1100px] min-[1600px]:mx-auto min-[1600px]:max-w-[1240px]',
          className
        )}
      >
        {children}
      </div>
    </div>
  )
}

// A titled part of a page, with a line on what it's for, and an action on the right if it has one.
export function Section({ title, description, action, className, children }: { title: ReactNode; description?: ReactNode; action?: ReactNode; className?: string; children?: ReactNode }): JSX.Element {
  return (
    <section className={cn('flex flex-col gap-3', className)}>
      <div className="flex items-start gap-4">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <h2 className="text-sm font-semibold tracking-tight text-foreground">{title}</h2>
          {description && <p className="max-w-[68ch] text-[12.5px] leading-relaxed text-muted-foreground">{description}</p>}
        </div>
        {action && <div className="flex shrink-0 items-center gap-2">{action}</div>}
      </div>
      {children}
    </section>
  )
}

// Rows on one card, divided by hairlines.
export function Rows({ className, children }: { className?: string; children: ReactNode }): JSX.Element {
  return <div className={cn('divide-y overflow-hidden rounded-lg border bg-card', className)}>{children}</div>
}

// One setting: what it is (and a hint) on the left, its control on the right.
export function Row({ label, hint, className, children }: { label: ReactNode; hint?: ReactNode; className?: string; children?: ReactNode }): JSX.Element {
  return (
    <div className={cn('flex min-h-12 items-center justify-between gap-4 px-4 py-2.5', className)}>
      <div className="flex min-w-0 flex-col gap-0.5">
        <div className="text-[13px] text-foreground">{label}</div>
        {hint && <div className="text-xs text-muted-foreground">{hint}</div>}
      </div>
      {children !== undefined && <div className="flex min-w-0 shrink-0 items-center gap-2">{children}</div>}
    </div>
  )
}

// A short note under a section: muted, small.
export function Note({ className, children }: { className?: string; children: ReactNode }): JSX.Element {
  return <p className={cn('text-xs leading-relaxed text-muted-foreground', className)}>{children}</p>
}
