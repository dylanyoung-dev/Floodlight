import { useEffect, useMemo, useRef, useState } from 'react'
import type { Edge } from '../../../shared/types'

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
      <div key={key} className="link-row">
        <button type="button" className="link-name" onClick={() => p.onSelect(other)} title="Select it">
          {name.get(other)}
          {e.label && <span className="link-label">{e.label}</span>}
        </button>
        {p.onDetails && (
          <button type="button" className="link-more" onClick={() => p.onDetails!(e.from, e.to)} title="The link's details: how, when, what it uses" aria-label={`Details of the link with ${name.get(other)}`}>
            ›
          </button>
        )}
        {mine ? (
          <>
            <button type="button" className={`link-tag ${e.mocked ? 'mocked' : 'real'}`} onClick={() => p.onMocked(e.from, e.to, !e.mocked)} title="Real or mocked in tests: click to switch">
              {e.mocked ? 'mocked' : 'real'}
            </button>
            <button type="button" className="link-x" onClick={() => p.onUnlink(e.from, e.to)} title="Remove the link" aria-label={`Remove the link to ${name.get(other)}`}>
              ×
            </button>
          </>
        ) : (
          <span className="link-tag auto" title="Floodlight found this from which tests use it. Click the line on the map to hide it.">
            from tests
          </span>
        )}
      </div>
    )
  }

  return (
    <div className="inside links">
      <div className="inside-head">
        <h3>Links</h3>
        <button type="button" className="link-add" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
          {open ? 'Done' : '+ Link to…'}
        </button>
      </div>

      {open && (
        <div className="link-picker" onKeyDown={(e) => e.key === 'Escape' && (e.stopPropagation(), setOpen(false))}>
          <div className="seg">
            <button type="button" className={dir === 'uses' ? 'on' : ''} onClick={() => setDir('uses')}>
              It uses…
            </button>
            <button type="button" className={dir === 'usedBy' ? 'on' : ''} onClick={() => setDir('usedBy')}>
              It's used by…
            </button>
          </div>
          <input ref={search} className="link-search" placeholder="Find a node" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && choices[0] && pick(choices[0].id)} />
          <div className="link-choices">
            {choices.slice(0, 40).map((n) => (
              <button key={n.id} type="button" className="link-choice" onClick={() => pick(n.id)}>
                <span>{n.name}</span>
                <span className="muted">{n.where}</span>
              </button>
            ))}
            {!choices.length && <span className="muted small">Nothing else to link to{needle ? ' by that name' : ''}.</span>}
          </div>
        </div>
      )}

      {uses.length > 0 && (
        <>
          <span className="link-dir">Uses</span>
          {uses.map((e) => row(e, e.to))}
        </>
      )}
      {usedBy.length > 0 && (
        <>
          <span className="link-dir">Used by</span>
          {usedBy.map((e) => row(e, e.from))}
        </>
      )}
      {!uses.length && !usedBy.length && !open && <span className="muted small">Not linked to anything yet. Link it to the nodes it uses, and the map draws the lines.</span>}
    </div>
  )
}
