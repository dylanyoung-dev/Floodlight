import { ChevronDown } from 'lucide-react'
import type { Environment } from '../../../shared/environments'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/utils'

// The environment stack: Production on top, down to Dev. Each environment is a wafer, a flat diamond
// seen edge-on (<>); the one picked is lit. The map shows what that environment has.

// One wafer: a flat diamond with a little depth under it.
export function Wafer({ on, width = 32, className }: { on: boolean; width?: number; className?: string }): JSX.Element {
  const h = width * 0.42
  return (
    <svg width={width} height={h + 3} viewBox={`0 0 ${width} ${h + 3}`} aria-hidden="true" className={cn('shrink-0', className)}>
      <path d={`M1 ${h / 2} L${width / 2} ${h / 2 + 3} L${width - 1} ${h / 2}`} fill="none" stroke={on ? 'var(--c-7d9a2a)' : 'var(--c-4a4a46)'} strokeWidth="1.3" className={on ? 'fl-wafer-on' : undefined} />
      <path d={`M1 ${h / 2} L${width / 2} 1 L${width - 1} ${h / 2} L${width / 2} ${h - 1} Z`} fill={on ? 'var(--c-c6f135)' : 'var(--c-232322)'} stroke={on ? 'var(--c-c6f135)' : 'var(--c-8a8a84)'} strokeWidth="1.3" strokeLinejoin="round" className={on ? 'fl-wafer-on' : undefined} />
    </svg>
  )
}

// The stack as an icon: one wafer per environment, top first, the picked one lit.
export function StackIcon({ count, at, size = 20 }: { count: number; at: number; size?: number }): JSX.Element {
  const n = Math.max(1, Math.min(count, 5))
  const step = n > 3 ? 3 : 4
  const h = size * 0.42
  const total = h + step * (n - 1) + 1
  return (
    <svg width={size} height={total} viewBox={`0 0 ${size} ${total}`} aria-hidden="true" className="shrink-0">
      {/* bottom first, so the upper ones sit over it */}
      {Array.from({ length: n }, (_, k) => n - 1 - k).map((i) => {
        const y = i * step
        const on = i === at
        return <path key={i} d={`M1 ${y + h / 2} L${size / 2} ${y + 1} L${size - 1} ${y + h / 2} L${size / 2} ${y + h - 1} Z`} fill={on ? 'var(--c-c6f135)' : 'var(--c-161616)'} stroke={on ? 'var(--c-c6f135)' : 'var(--c-8a8a84)'} strokeWidth="1.2" strokeLinejoin="round" className={on ? 'fl-wafer-on' : undefined} />
      })}
    </svg>
  )
}

interface Props {
  environments: Environment[] // top of the stack first
  current: Environment
  onPick: (id: string) => void
  leftOut?: (id: string) => number // how many nodes aren't in it, said beside its name
}

export function EnvironmentStack({ environments, current, onPick, leftOut }: Props): JSX.Element {
  const at = Math.max(0, environments.findIndex((e) => e.id === current.id))
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={`Environment: ${current.name}`}
          title="Which environment's flow to show"
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-sm whitespace-nowrap outline-none hover:text-foreground focus-visible:text-foreground data-[state=open]:text-foreground"
        >
          <StackIcon count={environments.length} at={at} />
          <b className="inline-flex items-center gap-0.5">
            {current.name}
            <ChevronDown className="size-3 text-muted-foreground" />
          </b>
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-56 p-1.5" onEscapeKeyDown={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
        <DropdownMenuLabel className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">Environment</DropdownMenuLabel>
        <DropdownMenuSeparator />
        <div className="flex flex-col gap-0.5" role="radiogroup" aria-label="Environments, top of the stack first">
          {environments.map((e) => {
            const on = e.id === current.id
            const out = leftOut?.(e.id) ?? 0
            return (
              <DropdownMenuItem
                key={e.id}
                role="radio"
                aria-checked={on}
                onSelect={() => onPick(e.id)}
                className={cn('flex cursor-pointer items-center gap-3 rounded-md px-2 py-2', on && 'bg-lime/10 text-foreground')}
              >
                <Wafer on={on} />
                <span className={cn('flex-1 text-[13px]', on ? 'font-semibold text-lime' : 'text-foreground')}>{e.name}</span>
                {out > 0 && <span className="text-[11px] text-muted-foreground" title={`${out} node${out === 1 ? ' isn’t' : 's aren’t'} in ${e.name}`}>−{out}</span>}
              </DropdownMenuItem>
            )
          })}
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

// A node's or a line's environments, as a row of wafers to turn each on or off, top of the stack first.
export function EnvironmentToggles({ environments, notIn = [], onChange }: { environments: Environment[]; notIn?: string[]; onChange: (notIn: string[]) => void }): JSX.Element {
  return (
    <div className="flex flex-col gap-0.5" role="group" aria-label="Environments it's in">
      {environments.map((e) => {
        const on = !notIn.includes(e.id)
        const only = on && environments.filter((x) => !notIn.includes(x.id)).length === 1
        return (
          <button
            key={e.id}
            type="button"
            aria-pressed={on}
            disabled={only}
            title={only ? 'It has to be in one environment at least: take it off the map instead' : on ? `In ${e.name}: press to leave it out` : `Not in ${e.name}: press to add it`}
            onClick={() => onChange(on ? [...notIn, e.id] : notIn.filter((x) => x !== e.id))}
            className="flex cursor-pointer items-center gap-2.5 rounded-md px-1.5 py-1 text-left text-[13px] outline-none hover:bg-white/5 focus-visible:bg-white/5 disabled:cursor-default"
          >
            <Wafer on={on} width={26} />
            <span className={on ? 'text-foreground' : 'text-muted-foreground line-through decoration-[var(--c-555555)]'}>{e.name}</span>
          </button>
        )
      })}
    </div>
  )
}
