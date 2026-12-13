import { useState } from 'react'
import { Ellipsis, Plus, Search, Settings2, Star, Trash2, X } from 'lucide-react'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import type { ProjectSummary } from '../../../shared/types'
import PageHeader from './PageHeader'
import { PageBody } from './page'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'
import { workspaceDot } from './Sidebar'

const MAX_FAVORITES = 5
export const DELETE_ASK = (name: string): string => `Delete "${name}"? Floodlight forgets it on this device; its workspace file isn't touched, so you can open it again.`
export const DESTROY_ASK = (name: string, file: string): string => `Destroy "${name}"? Floodlight forgets it and deletes its workspace file:\n\n${file}\n\nAnyone else opening that file loses it too. This can't be undone.`
const plural = (n: number, one: string): string => `${n} ${one}${n === 1 ? '' : 's'}`
const day = (t: number): string => new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: new Date(t).getFullYear() === new Date().getFullYear() ? undefined : 'numeric' })

// Every workspace this device knows, as cards: starred ones first, then by name. Starring (up to five)
// keeps a workspace in the sidebar.
export default function WorkspacesPage({
  projects,
  activeId,
  onOpen,
  onConfigure,
  onNew,
  onFavorite,
  onRemoved
}: {
  projects: ProjectSummary[]
  activeId: string | null
  onOpen: (id: string) => void
  onConfigure: (id: string) => void
  onNew: () => void
  onFavorite: (id: string, on: boolean) => void
  onRemoved: () => void
}): JSX.Element {
  const [q, setQ] = useState('')
  const [notice, setNotice] = useState<string | null>(null)
  const remove = async (p: ProjectSummary, destroy: boolean): Promise<void> => {
    setNotice(null)
    if (!destroy) {
      if (!window.confirm(DELETE_ASK(p.name))) return
      await window.floodlight.deleteProject(p.id)
    } else {
      if (!window.confirm(DESTROY_ASK(p.name, p.path))) return
      const r = await window.floodlight.destroyWorkspace(p.id)
      if ('error' in r && r.error) setNotice(r.error)
    }
    onRemoved()
  }
  const words = q.toLowerCase().split(/\s+/).filter(Boolean)
  const favorites = projects.filter((p) => p.favorite).length
  const shown = projects
    .map((p, i) => ({ p, i }))
    .filter(({ p }) => words.every((w) => p.name.toLowerCase().includes(w)))
    .sort((a, b) => Number(!!b.p.favorite) - Number(!!a.p.favorite) || a.p.name.localeCompare(b.p.name, undefined, { sensitivity: 'base' }))
  return (
    <main className="flex min-h-0 min-w-0 flex-col">
      <PageHeader
        title="Workspaces"
        actions={
          <Button size="sm" onClick={onNew}>
            <Plus />
            New workspace
          </Button>
        }
      >
        <span className="text-[13px] text-muted-foreground">
          {projects.length} on this device · star up to {MAX_FAVORITES} to keep them in the sidebar
        </span>
      </PageHeader>
      <div className="min-h-0 flex-1 overflow-auto">
        <PageBody width="wide">
          <div className="relative max-w-md">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input className="pl-8" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a workspace" autoFocus />
          </div>
          {notice && <div className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">{notice}</div>}
          <div className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-3">
            {shown.map(({ p, i }) => {
              const active = p.id === activeId
              const full = !p.favorite && favorites >= MAX_FAVORITES
              const s = p.stats
              return (
                <article key={p.id} className={cn('group relative flex flex-col rounded-xl border bg-card transition-colors hover:border-lime-dim/70 hover:bg-[var(--c-141414)]', active && 'border-lime-dim/60')}>
                  <button type="button" className="flex min-w-0 flex-1 cursor-pointer flex-col gap-3 rounded-xl py-4 pr-28 pl-4 text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50" onClick={() => onOpen(p.id)}>
                    <span className="flex min-w-0 items-center gap-2.5">
                      <span className="size-2.5 shrink-0 rounded-[3px]" style={{ background: workspaceDot(i) }} aria-hidden="true" />
                      <span className="truncate text-[15px] font-semibold tracking-tight">{p.name}</span>
                      {active && <span className="shrink-0 rounded-full border border-lime-dim/60 px-1.5 text-[10.5px] font-medium text-lime">Open</span>}
                    </span>
                    {p.missing ? (
                      <span className="flex flex-col gap-1 text-[12.5px]">
                        <span className="text-warn">Its workspace file isn’t there</span>
                        <span className="text-[11.5px] text-muted-foreground">Moved, or not synced here yet. Delete it from ⋯ if it’s gone.</span>
                      </span>
                    ) : s ? (
                      <span className="flex flex-col gap-1">
                        <span className="flex flex-wrap gap-x-3 text-[12.5px] text-text-2">
                          <span>{plural(s.nodes, 'node')}</span>
                          <span>{plural(s.repos, 'repo')}</span>
                          <span>{plural(s.lines, 'line')}</span>
                        </span>
                        {s.savedAt ? <span className="text-[11.5px] text-muted-foreground">Saved {day(s.savedAt)}</span> : null}
                      </span>
                    ) : (
                      <span className="text-[12.5px] text-muted-foreground">Not read on this device yet</span>
                    )}
                  </button>
                  <div className="absolute top-2.5 right-2.5 flex gap-0.5">
                    <Button
                      variant="ghost"
                      size="icon"
                      className={cn('size-8', p.favorite ? 'text-lime' : 'text-muted-foreground')}
                      onClick={() => onFavorite(p.id, !p.favorite)}
                      disabled={full}
                      aria-pressed={!!p.favorite}
                      aria-label={p.favorite ? `Unstar ${p.name}` : `Star ${p.name}`}
                      title={p.favorite ? 'Unstar: it leaves the sidebar unless there’s room' : full ? `Up to ${MAX_FAVORITES} favorites: unstar one first` : 'Star: keep it in the sidebar'}
                    >
                      <Star className={cn(p.favorite && 'fill-current')} />
                    </Button>
                    <Button variant="ghost" size="icon" className="size-8 text-muted-foreground" onClick={() => onConfigure(p.id)} aria-label={`${p.name} configuration`} title="Workspace configuration">
                      <Settings2 />
                    </Button>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="icon" className="size-8 text-muted-foreground" aria-label={`More for ${p.name}`} title="Delete or destroy">
                          <Ellipsis />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem onSelect={() => void remove(p, false)}>
                          <X />
                          Delete: remove from Floodlight, keep the file
                        </DropdownMenuItem>
                        <DropdownMenuItem variant="destructive" onSelect={() => void remove(p, true)}>
                          <Trash2 />
                          Destroy: remove and delete the file
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                </article>
              )
            })}
          </div>
          {!shown.length && <p className="py-6 text-center text-[13px] text-muted-foreground">No workspace matches “{q}”.</p>}
        </PageBody>
      </div>
    </main>
  )
}
