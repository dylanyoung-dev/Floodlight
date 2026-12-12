import { useRef, useState } from 'react'
import { Settings } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/utils'

export interface GearItem {
  label: string
  onClick: () => void
  danger?: boolean
  disabled?: boolean
  title?: string
}

// The options for what's selected, behind a gear in the right pane's header. The canvas stays for
// arranging; changing things happens here. (Dangerous ones go last, after a line.)
export default function GearMenu({ items, label = 'Options' }: { items: (GearItem | false | undefined)[]; label?: string }): JSX.Element {
  const shown = items.filter((i): i is GearItem => !!i)
  const safe = shown.filter((i) => !i.danger)
  const danger = shown.filter((i) => i.danger)
  const item = (i: GearItem): JSX.Element => (
    <DropdownMenuItem key={i.label} variant={i.danger ? 'destructive' : 'default'} disabled={i.disabled} title={i.title} onSelect={() => i.onClick()}>
      {i.label}
    </DropdownMenuItem>
  )
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon-sm" className="text-muted-foreground data-[state=open]:bg-accent data-[state=open]:text-lime" aria-label={label} title={label}>
          <Settings strokeWidth={1.8} />
        </Button>
      </DropdownMenuTrigger>
      {/* Escape closes the menu only, not the selection behind it. */}
      <DropdownMenuContent align="end" className="min-w-44" onEscapeKeyDown={(e) => e.stopPropagation()}>
        {safe.map(item)}
        {safe.length > 0 && danger.length > 0 && <DropdownMenuSeparator />}
        {danger.map(item)}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

// A name or a line of text being changed: Enter or leaving the field keeps it, Escape doesn't.
export function EditField({ value, placeholder, onDone, className }: { value: string; placeholder: string; onDone: (v: string | null) => void; className?: string }): JSX.Element {
  const [text, setText] = useState(value)
  const done = useRef(false)
  const finish = (v: string | null): void => {
    if (done.current) return
    done.current = true
    onDone(v === null ? null : v.trim())
  }
  return (
    <input
      className={cn(
        'h-9 w-full min-w-0 rounded-md border border-ring bg-[var(--c-0e0e0e)] px-2.5 text-[15px] font-semibold ring-[3px] ring-ring/40 outline-none placeholder:font-normal placeholder:text-muted-foreground',
        className
      )}
      autoFocus
      value={text}
      placeholder={placeholder}
      onFocus={(e) => e.target.select()}
      onChange={(e) => setText(e.target.value)}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.key === 'Enter') finish(text)
        if (e.key === 'Escape') finish(null)
      }}
      onBlur={() => finish(text)}
      aria-label={placeholder}
    />
  )
}
