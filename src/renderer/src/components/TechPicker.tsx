import { useEffect, useRef, useState } from 'react'
import type { Tech } from '../../../shared/types'
import { TECH_SERVICES, TECH_TYPES } from '../../../shared/types'
import TechIcons from '../flow/TechIcons'
import { ChevronDown, Sparkles, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { NativeSelect } from '@/components/ui/native-select'
import { cn } from '@/lib/utils'

// What a section is: one type and any number of services, chosen here; the map shows their icons.
// The read's guess is offered, never applied by itself.
// `inline`: opens in place, pushing what's below it down (in the right pane); otherwise it floats.
export default function TechPicker({ value, guess, onChange, inline }: { value?: Tech; guess?: Tech; onChange: (t: Tech | undefined) => void; inline?: boolean }): JSX.Element {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent): void => {
      if (!box.current?.contains(e.target as Node)) setOpen(false)
    }
    const esc = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', esc)
    return () => (document.removeEventListener('mousedown', close), document.removeEventListener('keydown', esc))
  }, [open])

  const stack = value?.stack ?? []
  const set = (t: Tech): void => onChange(t.type || t.stack.length ? t : undefined)
  const toggle = (s: string): void => set({ ...value, stack: stack.includes(s) ? stack.filter((x) => x !== s) : [...stack, s] })
  const same = (a?: Tech, b?: Tech): boolean => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)
  const offer = guess && !same(guess, value) ? guess : undefined
  // Services the catalog doesn't list (Vercel, EventBridge, Contentful…): kept, shown and typed in by name.
  const listed = new Set(TECH_SERVICES.flatMap((g) => g.items))
  const other = stack.filter((x) => !listed.has(x))
  const [typed, setTyped] = useState('')
  const addTyped = (): void => {
    const name = typed.trim()
    if (name && !stack.includes(name)) set({ ...value, stack: [...stack, name] })
    setTyped('')
  }

  const option = (on: boolean): string =>
    cn(
      'inline-flex h-6 cursor-pointer items-center gap-1.5 rounded-full border border-[var(--c-2f2f2f)] pr-2.5 pl-2 text-xs text-[var(--c-b8b8b2)] transition-colors outline-none hover:border-[var(--c-555555)] hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50',
      on && 'border-lime-dim bg-[var(--c-1b2010)] text-foreground'
    )
  const label = 'pt-1 text-[11px] tracking-[0.06em] text-muted-foreground uppercase'

  return (
    <div className={cn('min-w-0', !inline && 'relative')} ref={box}>
      <button
        type="button"
        className={cn(
          'flex h-8 w-full cursor-pointer items-center gap-2 rounded-md border border-input bg-[var(--c-0e0e0e)] px-2.5 text-left text-xs shadow-xs transition-[color,box-shadow,border-color] outline-none hover:border-[var(--c-444444)] focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50',
          !value && 'text-[var(--c-77776f)]',
          open && 'border-ring'
        )}
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
      >
        {value ? <TechIcons tech={value} size={14} /> : <span>Choose…</span>}
        {value?.type && <span className="truncate text-muted-2">{value.type}</span>}
        {offer && !value && <span className="size-1.5 rounded-full bg-lime" title="Floodlight has a suggestion" />}
        <ChevronDown className={cn('ml-auto size-3.5 shrink-0 text-muted-foreground transition-transform', open && 'rotate-180')} />
      </button>
      {open && (
        <div
          role="dialog"
          aria-label="What it is"
          className={cn(
            'flex flex-col gap-3 rounded-xl border border-[var(--c-333333)] bg-popover p-3.5',
            inline ? 'mt-2' : 'absolute top-9 right-0 z-50 max-h-[70vh] w-[460px] overflow-auto shadow-[0_16px_40px_rgba(0,0,0,0.6)] animate-in fade-in zoom-in-95'
          )}
        >
          {offer && (
            <div className="flex flex-wrap items-center gap-2 rounded-lg border border-[var(--c-3a4a1a)] bg-[var(--c-1b2010)] px-2.5 py-2">
              <Sparkles className="size-3.5 text-lime" />
              <span className="text-[11px] text-muted-foreground">Looks like</span>
              <TechIcons tech={offer} size={13} labels />
              <Button size="sm" variant="outline" className="ml-auto" onClick={() => set(offer)}>
                Use this
              </Button>
            </div>
          )}
          <label className="grid grid-cols-[84px_1fr] items-start gap-2.5">
            <span className={label}>Type</span>
            <NativeSelect className="w-full" value={value?.type ?? ''} onChange={(e) => set({ stack, ...(e.target.value ? { type: e.target.value } : {}) })}>
              <option value="">None</option>
              {TECH_TYPES.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </NativeSelect>
          </label>
          {TECH_SERVICES.map((g) => (
            <div key={g.group} className="grid grid-cols-[84px_1fr] items-start gap-2.5">
              <span className={label}>{g.group}</span>
              <div className="flex flex-wrap gap-1.5">
                {g.items.map((s) => (
                  <button key={s} type="button" className={option(stack.includes(s))} onClick={() => toggle(s)} aria-pressed={stack.includes(s)}>
                    <TechIcons tech={{ stack: [s] }} size={13} className="empty:hidden" />
                    {s}
                  </button>
                ))}
              </div>
            </div>
          ))}
          <div className="grid grid-cols-[84px_1fr] items-start gap-2.5">
            <span className={label}>Other</span>
            <div className="flex flex-wrap items-center gap-1.5">
              {other.map((x) => (
                <button key={x} type="button" className={option(true)} onClick={() => toggle(x)} aria-pressed title="Click to remove">
                  <TechIcons tech={{ stack: [x] }} size={13} className="empty:hidden" />
                  {x}
                  <X className="size-3 text-muted-foreground" />
                </button>
              ))}
              <Input
                className="h-6 w-[150px] rounded-full px-2.5 text-xs"
                placeholder="Add a service…"
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                onKeyDown={(e) => {
                  e.stopPropagation()
                  if (e.key === 'Enter') addTyped()
                }}
                onBlur={addTyped}
                aria-label="Add a service by name"
              />
            </div>
          </div>
          <div className="flex items-center justify-between border-t border-[var(--c-262626)] pt-3">
            <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={() => onChange(undefined)} disabled={!value}>
              Clear
            </Button>
            <Button size="sm" variant="outline" onClick={() => setOpen(false)}>
              Done
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}
