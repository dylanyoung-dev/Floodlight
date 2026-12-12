import { ArrowRight, Route, Star as StarIcon } from 'lucide-react'
import type { Snapshot } from '../../../shared/types'
import { flowNodes, type SavedFlow } from '../../../shared/flows'
import { PageBody } from './page'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

interface Props {
  flows: SavedFlow[]
  draft: SavedFlow | null // shown on the fly by Claude, not saved
  snapshot: Snapshot
  onOpen: (id: string) => void // "draft" for the one not saved
  onFavorite: (id: string, on: boolean) => void
  onSaveDraft: () => void
  onDiscardDraft: () => void
}

// Map → Saved flows: every flow Claude saved (save_flow), starred ones first, and the one it showed on
// the fly (show_flow) when there is one, to save or discard.
export default function FlowsPage({ flows, draft, snapshot, onOpen, onFavorite, onSaveDraft, onDiscardDraft }: Props): JSX.Element {
  const names = new Map([...snapshot.surfaces, ...Object.values(snapshot.children ?? {}).flat()].map((s) => [s.id, s.name]))
  const starred = flows.filter((f) => f.favorite)
  const rest = flows.filter((f) => !f.favorite)
  const card = (f: SavedFlow): JSX.Element => {
    const nodes = flowNodes(f)
    return (
      <article
        key={f.id}
        className={cn(
          'group relative flex flex-col rounded-xl border bg-card transition-colors hover:border-lime-dim/70 hover:bg-[var(--c-141414)]',
          f.draft && 'border-dashed border-lime-dim/70 bg-lime-bg/30'
        )}
      >
        <button type="button" className="flex min-w-0 flex-1 cursor-pointer flex-col gap-2 rounded-xl py-3.5 pr-12 pl-4 text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50" onClick={() => onOpen(f.draft ? 'draft' : f.id)}>
          <span className="text-[15px] font-semibold tracking-tight">{f.title}</span>
          {f.summary && <span className="line-clamp-2 text-[12.5px] leading-relaxed text-text-2">{f.summary}</span>}
          <span className="flex flex-wrap items-center gap-y-1 font-mono text-[11px] text-muted-foreground">
            {nodes.slice(0, 6).map((id, i) => (
              <span key={id} className="flex items-center">
                {i > 0 && <ArrowRight className="mx-1 size-3 text-muted-2" />}
                {names.get(id) ?? id}
              </span>
            ))}
            {nodes.length > 6 && <span className="ml-1">+{nodes.length - 6}</span>}
          </span>
          <span className="mt-auto text-[11.5px] text-muted-foreground">
            {f.steps.length} steps · {nodes.length} nodes · {f.draft ? 'shown just now, not saved' : `updated ${new Date(f.updatedAt).toLocaleDateString()}`}
          </span>
        </button>
        {f.draft ? (
          <div className="flex gap-2 px-4 pb-3.5">
            <Button size="sm" onClick={onSaveDraft}>
              Save
            </Button>
            <Button variant="ghost" size="sm" onClick={onDiscardDraft}>
              Discard
            </Button>
          </div>
        ) : (
          <Star className="absolute top-2.5 right-2.5" on={!!f.favorite} onClick={() => onFavorite(f.id, !f.favorite)} />
        )}
      </article>
    )
  }
  const grid = 'grid grid-cols-[repeat(auto-fill,minmax(340px,1fr))] gap-3'
  return (
    <PageBody width="wide">
      <div className="flex flex-col gap-1.5">
        <h1 className="text-xl font-semibold tracking-tight">Saved flows</h1>
        <p className="max-w-[760px] text-[13px] leading-relaxed text-muted-foreground">
          Questions about the platform, answered as steps across the map, like “how is data ingested?”. Ask Claude for one: it builds it from the map and the code, and can show one on the fly or save
          it here. Star the ones you come back to.
        </p>
      </div>
      {draft && (
        <section className="flex flex-col gap-2.5">
          <h2 className={heading}>Not saved</h2>
          <div className={grid}>{card(draft)}</div>
        </section>
      )}
      {starred.length > 0 && (
        <section className="flex flex-col gap-2.5">
          <h2 className={heading}>Favorites</h2>
          <div className={grid}>{starred.map(card)}</div>
        </section>
      )}
      <section className="flex flex-col gap-2.5">
        {starred.length > 0 && rest.length > 0 && <h2 className={heading}>All flows</h2>}
        {rest.length ? (
          <div className={grid}>{rest.map(card)}</div>
        ) : (
          !starred.length && (
            <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed px-6 py-12 text-center">
              <Route className="size-6 text-muted-foreground" />
              <p className="text-[13px]">No saved flows yet.</p>
              <p className="text-xs text-muted-foreground">Try asking Claude: “show how data is ingested as a Floodlight flow, and save it”.</p>
            </div>
          )
        )}
      </section>
    </PageBody>
  )
}

const heading = 'text-[11px] font-semibold tracking-[0.08em] text-muted-foreground uppercase'

export function Star({ on, onClick, className }: { on: boolean; onClick: () => void; className?: string }): JSX.Element {
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      className={cn('text-muted-2', on && 'text-[var(--c-f2c94c)] hover:text-[var(--c-f2c94c)]', className)}
      onClick={onClick}
      aria-pressed={on}
      aria-label={on ? 'Remove from favorites' : 'Add to favorites'}
      title={on ? 'Remove from favorites' : 'Add to favorites'}
    >
      <StarIcon fill={on ? 'currentColor' : 'none'} />
    </Button>
  )
}
