import { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronRight, Plus, Search, X } from 'lucide-react'
import type { Edge } from '../../../shared/types'
import { Chip, PaneBlock } from './pane'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'

export interface LinkNode {
  id: string
  name: string
  where: string // its group, to tell nodes with similar names apart
}

interface Props {
  id: string // the selected node
  lines: Edge[] // every line on the map; the ones touching this node are shown
  drawn: Set<string> // `from>to` of the lines in the configuration (added by hand), which can be removed here
  nodes: LinkNode[] // what it can link to
  picking: boolean // the gear menu asked for the picker
  onPicked: () => void
  onLink: (from: string, to: string) => void
  onUnlink: (from: string, to: string) => void
  onMocked: (from: string, to: string, mocked: boolean) => void
  onDetails?: (from: string, to: string) => void // open the link's own pane: how, when, what it uses
  onSelect: (id: string) => void
}

type Dir = 'uses' | 'usedBy'

// The lines to and from a node, as a list: link it to another node by picking it (the line is then drawn
// on the map), mark a hop mocked, or remove a link. Lines Floodlight found from tests show but stay.
export default function Links(p: Props): JSX.Element {
  const [open, setOpen] = useState(false)
  const [dir, setDir] = useState<Dir>('uses')
  const [q, setQ] = useState('')
  const search = useRef<HTMLInputElement>(null)
  const name = useMemo(() => new Map(p.nodes.map((n) => [n.id, n.name])), [p.nodes])

  useEffect(() => {
    setOpen(false)
    setQ('')
  }, [p.id])
  useEffect(() => {
    if (!p.picking) return
    setOpen(true)
    p.onPicked()
  }, [p.picking]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (open) search.current?.focus()
  }, [open, dir])

  const uses = p.lines.filter((e) => e.from === p.id && name.has(e.to))
  const usedBy = p.lines.filter((e) => e.to === p.id && name.has(e.from))
  const linked = new Set((dir === 'uses' ? uses.map((e) => e.to) : usedBy.map((e) => e.from)).filter((x) => p.drawn.has(dir === 'uses' ? `${p.id}>${x}` : `${x}>${p.id}`)))
  const needle = q.trim().toLowerCase()
  const choices = p.nodes.filter((n) => n.id !== p.id && !linked.has(n.id) && (!needle || n.name.toLowerCase().includes(needle) || n.where.toLowerCase().includes(needle)))

  const pick = (other: string): void => {
    if (dir === 'uses') p.onLink(p.id, other)
    else p.onLink(other, p.id)
    setQ('')
    search.current?.focus()
  }

  const row = (e: Edge, other: string): JSX.Element => {
    const key = `${e.from}>${e.to}`
    const mine = p.drawn.has(key)
    return (
      <div key={key} className="group/l flex items-center gap-1.5 border-b border-[var(--c-1e1e1e)] py-1.5 last:border-b-0">
        <button type="button" className="flex min-w-0 flex-1 cursor-pointer items-baseline gap-2 truncate text-left text-[13px] outline-none hover:text-lime focus-visible:text-lime" onClick={() => p.onSelect(other)} title="Select it">
          {name.get(other)}
          {e.label && <span className="truncate text-xs text-muted-foreground">{e.label}</span>}
        </button>
        {mine ? (
          <>
            <button type="button" className="cursor-pointer" onClick={() => p.onMocked(e.from, e.to, !e.mocked)} title="Real or mocked in tests: click to switch">
              <Chip tone={e.mocked ? 'mocked' : 'lime'} className="hover:border-[var(--c-555555)]">
                {e.mocked ? 'mocked' : 'real'}
              </Chip>
            </button>
            <Button variant="ghost" size="icon-sm" className="size-6 text-muted-foreground hover:text-destructive" onClick={() => p.onUnlink(e.from, e.to)} title="Remove the link" aria-label={`Remove the link to ${name.get(other)}`}>
              <X />
            </Button>
          </>
        ) : (
          <Chip title="Floodlight found this from which tests use it. Click the line on the map to hide it.">from tests</Chip>
        )}
        {p.onDetails && (
          <Button variant="ghost" size="icon-sm" className="size-6 text-muted-foreground" onClick={() => p.onDetails!(e.from, e.to)} title="The link's details: how, when, what it uses" aria-label={`Details of the link with ${name.get(other)}`}>
            <ChevronRight />
          </Button>
        )}
      </div>
    )
  }
  const dirLabel = 'mt-1 text-[11px] text-muted-2'

  return (
    <PaneBlock
      title="Links"
      meta={
        <Button variant={open ? 'secondary' : 'ghost'} size="sm" className="-mr-2 h-6 px-2 text-xs" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
          {open ? 'Done' : (<><Plus />Link to…</>)}
        </Button>
      }
    >
      {open && (
        <div className="flex flex-col gap-2 rounded-lg border bg-card p-2.5" onKeyDown={(e) => e.key === 'Escape' && (e.stopPropagation(), setOpen(false))}>
          <ToggleGroup type="single" className="w-full" value={dir} onValueChange={(v) => v && setDir(v as Dir)}>
            <ToggleGroupItem value="uses" className="flex-1">
              It uses…
            </ToggleGroupItem>
            <ToggleGroupItem value="usedBy" className="flex-1">
              It's used by…
            </ToggleGroupItem>
          </ToggleGroup>
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input ref={search} className="h-8 pl-8" placeholder="Find a node" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && choices[0] && pick(choices[0].id)} />
          </div>
          <div className="flex max-h-60 flex-col overflow-auto">
            {choices.slice(0, 40).map((n) => (
              <button key={n.id} type="button" className="flex cursor-pointer items-baseline justify-between gap-3 rounded-md px-2 py-1.5 text-left text-[13px] outline-none hover:bg-accent focus-visible:bg-accent" onClick={() => pick(n.id)}>
                <span className="truncate">{n.name}</span>
                <span className="shrink-0 text-xs text-muted-foreground">{n.where}</span>
              </button>
            ))}
            {!choices.length && <span className="px-2 py-1.5 text-xs text-muted-foreground">Nothing else to link to{needle ? ' by that name' : ''}.</span>}
          </div>
        </div>
      )}

      {uses.length > 0 && (
        <div className="flex flex-col">
          <span className={dirLabel}>Uses</span>
          {uses.map((e) => row(e, e.to))}
        </div>
      )}
      {usedBy.length > 0 && (
        <div className="flex flex-col">
          <span className={dirLabel}>Used by</span>
          {usedBy.map((e) => row(e, e.from))}
        </div>
      )}
      {!uses.length && !usedBy.length && !open && <span className="text-xs text-muted-foreground">Not linked to anything yet. Link it to the nodes it uses, and the map draws the lines.</span>}
    </PaneBlock>
  )
}
