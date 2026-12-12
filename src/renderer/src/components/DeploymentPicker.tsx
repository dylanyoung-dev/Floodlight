import { useState } from 'react'
import { Plus, X } from 'lucide-react'
import type { Deployment } from '../../../shared/deployments'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import TechIcons from '../flow/TechIcons'

// The deployments a node ships in, as chips: add it to one (or a new one), or take it out. A shared package
// bundled into two apps is in both.
export default function DeploymentPicker({ all, value, onChange, onNew }: { all: Deployment[]; value: string[]; onChange: (ids: string[]) => void; onNew: (name: string) => void }): JSX.Element {
  const [naming, setNaming] = useState(false)
  const [name, setName] = useState('')
  const mine = value.flatMap((id) => all.filter((d) => d.id === id))
  const others = all.filter((d) => !value.includes(d.id))
  const create = (): void => {
    if (name.trim()) onNew(name.trim())
    setName('')
    setNaming(false)
  }
  if (naming)
    return (
      <Input
        autoFocus
        value={name}
        onChange={(e) => setName(e.target.value)}
        onBlur={create}
        onKeyDown={(e) => (e.key === 'Enter' ? create() : e.key === 'Escape' && (setName(''), setNaming(false)))}
        placeholder='Its name, e.g. "AmplifyUP app"'
        className="h-7 text-xs"
        aria-label="New deployment's name"
      />
    )
  return (
    <div className="flex flex-wrap items-center gap-1">
      {mine.map((d) => (
        <span key={d.id} className="flex h-6 items-center gap-1.5 rounded-full border border-[var(--c-333333)] pr-1 pl-2 text-xs" title={d.host ? `${d.name}, on ${d.host}` : d.name}>
          {d.host && <TechIcons tech={{ stack: [d.host] }} size={12} />}
          {d.name}
          <button type="button" className="grid size-4 cursor-pointer place-items-center rounded-full text-muted-foreground hover:bg-accent hover:text-foreground" onClick={() => onChange(value.filter((x) => x !== d.id))} aria-label={`Take it out of ${d.name}`}>
            <X className="size-3" />
          </button>
        </span>
      ))}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button type="button" className="flex h-6 cursor-pointer items-center gap-1 rounded-full border border-dashed border-[var(--c-333333)] px-2 text-xs text-muted-foreground hover:border-[var(--c-4a4a4a)] hover:text-foreground">
            <Plus className="size-3" />
            {mine.length ? 'Another' : 'Add to one'}
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          {others.length > 0 && (
            <>
              <DropdownMenuLabel>Ships in</DropdownMenuLabel>
              {others.map((d) => (
                <DropdownMenuItem key={d.id} onSelect={() => onChange([...value, d.id])}>
                  {d.host ? <TechIcons tech={{ stack: [d.host] }} size={14} /> : null}
                  {d.name}
                  {d.host && <span className="ml-auto text-xs text-muted-foreground">{d.host}</span>}
                </DropdownMenuItem>
              ))}
              <DropdownMenuSeparator />
            </>
          )}
          <DropdownMenuItem onSelect={() => setNaming(true)}>
            <Plus />
            New deployment…
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}
