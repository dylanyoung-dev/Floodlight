import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

// The bar across the top of every page: its title, what it's about, and actions on the right. It's the
// window's drag area too (the window has no title bar), and leaves room for the window buttons (--wco).
export default function PageHeader({ title, children, actions, className }: { title?: ReactNode; children?: ReactNode; actions?: ReactNode; className?: string }): JSX.Element {
  return (
    <header
      data-tw
      className={cn(
        'flex h-14 shrink-0 items-center gap-3.5 border-b bg-background pr-[calc(20px+var(--wco))] pl-5 [-webkit-app-region:drag] [&>*]:[-webkit-app-region:no-drag]',
        className
      )}
    >
      <div className="flex min-w-0 flex-1 items-center gap-3.5 overflow-hidden whitespace-nowrap [-webkit-app-region:drag]">
        {title && <h1 className="text-base font-bold tracking-tight">{title}</h1>}
        {children}
      </div>
      {actions}
    </header>
  )
}
