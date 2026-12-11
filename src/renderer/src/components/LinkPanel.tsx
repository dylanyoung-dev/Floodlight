import { useEffect, useState } from 'react'
import type { Edge, LinkKind, LinkTiming } from '../../../shared/types'
import { LINK_KINDS, LINK_TIMINGS, timingOf } from '../../../shared/types'
import { SPEC_EXAMPLE, parseRoutes } from '../../../shared/openapi'

interface Props {
  links: Edge[] // the links picked: one, or every link a line between two groups stands for
  names: Map<string, string> // node id → name
  drawn: Set<string> // `from>to` of links added by hand (the rest were found from tests)
  onSelectNode: (id: string) => void
  onChange: (from: string, to: string, patch: Partial<Edge>) => void
  onUnlink: (from: string, to: string) => void
}

const key = (e: Pick<Edge, 'from' | 'to'>): string => `${e.from}>${e.to}`

// A link, picked by clicking its line: what it is (how and when), what it uses, and how it's tested.
// A line between groups stands for several links: they're listed first, and picking one opens it.
export default function LinkPanel({ links, names, drawn, onSelectNode, onChange, onUnlink }: Props): JSX.Element {
  const [one, setOne] = useState<string | null>(null)
  const ids = links.map(key).join(',')
  useEffect(() => setOne(links.length === 1 ? key(links[0]) : null), [ids]) // eslint-disable-line react-hooks/exhaustive-deps
  const name = (id: string): string => names.get(id) ?? id
  const open = links.find((e) => key(e) === one)

  if (!open)
    return (
      <aside className="detail link-panel">
        <div className="detail-head">
          <span className="detail-eyebrow">Selected · {links.length} links</span>
          <h2>
            {commonName(links.map((e) => e.from), name)} → {commonName(links.map((e) => e.to), name)}
          </h2>
          <span className="detail-sub">The line between them stands for these. Pick one to see and describe it.</span>
        </div>
        <div className="lp-list">
          {links.map((e) => (
            <button key={key(e)} type="button" className="lp-row" onClick={() => setOne(key(e))}>
              <span>
                <b>{name(e.from)}</b> → <b>{name(e.to)}</b>
              </span>
              <span className="muted small">{summary(e) || 'not described yet'}</span>
            </button>
          ))}
        </div>
      </aside>
    )

  const e = open
  const mine = drawn.has(key(e))
  const kind = LINK_KINDS.find((k) => k.id === e.kind)
  const t = timingOf(e)
  const set = (patch: Partial<Edge>): void => onChange(e.from, e.to, patch)
  return (
    <aside className="detail link-panel">
      <div className="detail-head">
        <div className="detail-top">
          <span className="detail-eyebrow">Selected · link</span>
          {links.length > 1 && (
            <button type="button" className="link-btn" onClick={() => setOne(null)}>
              ← All {links.length} links
            </button>
          )}
        </div>
        <h2 className="lp-ends">
          <button type="button" onClick={() => onSelectNode(e.from)} title="Select it">
            {name(e.from)}
          </button>
          <span className="muted">→</span>
          <button type="button" onClick={() => onSelectNode(e.to)} title="Select it">
            {name(e.to)}
          </button>
        </h2>
        <div className="tech-chips">
          {kind && <span className="pl-chip ship">{kind.label}</span>}
          {t.timing && (
            <span className="pl-chip" title={t.implied ? `From its kind (${kind?.label})` : undefined}>
              {LINK_TIMINGS.find((x) => x.id === t.timing)?.label}
            </span>
          )}
          <span className={`pl-chip ${e.mocked ? 'checks' : ''}`}>{e.mocked ? 'mocked in tests' : 'real in tests'}</span>
          {!mine && <span className="pl-chip">found from tests</span>}
        </div>
        {!mine && (
          <span className="detail-sub">
            Floodlight drew this from the tests ({e.real ?? 0} files use it for real, {e.mockedFiles ?? 0} mock it). Describing it makes it a link of yours.
          </span>
        )}
      </div>

      <div className="props">
        <div className="prop-row">
          <span className="prop-label">Label</span>
          <TextField value={e.label ?? ''} placeholder="Shown on the line" onDone={(v) => set({ label: v || undefined })} />
        </div>
        <div className="prop-row stacked">
          <span className="prop-label">How</span>
          <div className="seg-pick" role="radiogroup" aria-label="How it reaches it">
            {LINK_KINDS.map((k) => (
              <button key={k.id} type="button" role="radio" aria-checked={e.kind === k.id} className={e.kind === k.id ? 'on' : ''} onClick={() => set({ kind: e.kind === k.id ? undefined : (k.id as LinkKind) })} title="Click again to clear">
                {k.label}
              </button>
            ))}
          </div>
        </div>
        <div className="prop-row stacked">
          <span className="prop-label">When {t.implied && t.timing ? <span className="lp-implied">· {LINK_TIMINGS.find((x) => x.id === t.timing)?.label.toLowerCase()}, from its kind</span> : null}</span>
          <div className="seg-pick" role="radiogroup" aria-label="When">
            {LINK_TIMINGS.map((x) => (
              <button key={x.id} type="button" role="radio" aria-checked={e.timing === x.id} className={e.timing === x.id ? 'on' : t.implied && t.timing === x.id ? 'implied' : ''} title={`${x.hint}. Click again to clear.`} onClick={() => set({ timing: e.timing === x.id ? undefined : (x.id as LinkTiming) })}>
                {x.label}
              </button>
            ))}
          </div>
        </div>
        {t.timing === 'batch' && (
          <div className="prop-row">
            <span className="prop-label">Schedule</span>
            <TextField value={e.schedule ?? ''} placeholder="every 5 minutes, cron(0 2 * * ? *)…" onDone={(v) => set({ schedule: v || undefined })} />
          </div>
        )}
        {kind?.spec ? (
          <SpecField label={kind.endpoints ?? 'Routes'} value={e.spec ?? ''} onDone={(v) => set({ spec: v || undefined })} />
        ) : (
        <div className="prop-row stacked">
          <span className="prop-label">{kind?.endpoints ?? 'What it uses'}</span>
          <TextField
            multiline
            value={(e.endpoints ?? []).join('\n')}
            placeholder={`One per line, e.g. ${kind?.example ?? 'POST /v1/track'}`}
            onDone={(v) => {
              const list = v.split('\n').map((x) => x.trim()).filter(Boolean)
              set({ endpoints: list.length ? list : undefined })
            }}
          />
        </div>
        )}
        <div className="prop-row stacked">
          <span className="prop-label">Notes</span>
          <TextField multiline value={e.notes ?? ''} placeholder="Anything else worth knowing" onDone={(v) => set({ notes: v || undefined })} />
        </div>
      </div>

      {!kind?.spec && (e.endpoints?.length ?? 0) > 0 && (
        <section className="pl-section">
          <h3>
            {kind?.endpoints ?? 'Uses'} <span className="muted">{e.endpoints!.length}</span>
          </h3>
          <ul className="pl-paths mono">
            {e.endpoints!.map((x) => (
              <li key={x}>{x}</li>
            ))}
          </ul>
        </section>
      )}

      <p className="muted small">Claude can fill these in from the code over MCP: ask it to describe the links (link_nodes takes kind, timing, spec, endpoints, schedule and notes).</p>
      {mine && (
        <button type="button" className="btn danger-btn" onClick={() => onUnlink(e.from, e.to)}>
          Remove the link
        </button>
      )}
    </aside>
  )
}

// An API's routes, as OpenAPI-style YAML: checked as you type, saved when you leave the box (if it
// reads), and shown as a list of routes underneath.
function SpecField({ label, value, onDone }: { label: string; value: string; onDone: (v: string) => void }): JSX.Element {
  const [text, setText] = useState(value)
  useEffect(() => setText(value), [value])
  const parsed = parseRoutes(text)
  const done = (): void => {
    if (!parsed.error && text.trimEnd() !== value.trimEnd()) onDone(text.trimEnd())
  }
  return (
    <div className="prop-row stacked">
      <span className="prop-label">
        {label} <span className="lp-implied">· OpenAPI paths, in YAML</span>
      </span>
      <textarea
        className="input lp-text lp-spec"
        spellCheck={false}
        rows={Math.max(6, Math.min(18, text.split('\n').length + 1))}
        value={text}
        placeholder={SPEC_EXAMPLE}
        onChange={(ev) => setText(ev.target.value)}
        onBlur={done}
        onKeyDown={(ev) => {
          ev.stopPropagation()
          if (ev.key !== 'Tab') return
          // Tab indents (two spaces), as YAML wants.
          ev.preventDefault()
          const el = ev.currentTarget
          const at = el.selectionStart
          setText(text.slice(0, at) + '  ' + text.slice(el.selectionEnd))
          requestAnimationFrame(() => el.setSelectionRange(at + 2, at + 2))
        }}
      />
      {parsed.error ? (
        <span className="lp-error">{parsed.error}</span>
      ) : (
        parsed.routes.length > 0 && (
          <div className="lp-routes">
            {parsed.routes.map((r, i) => (
              <div key={i} className="lp-route">
                <span className={`lp-method m-${r.method.toLowerCase()}`}>{r.method}</span>
                <span className="mono">{r.path}</span>
                {r.summary && <span className="muted small">{r.summary}</span>}
                {(r.params || r.body || r.responses) && (
                  <span className="lp-route-meta">
                    {[r.params && `params: ${r.params.join(', ')}`, r.body && 'body', r.responses && `→ ${r.responses.join(', ')}`].filter(Boolean).join(' · ')}
                  </span>
                )}
              </div>
            ))}
          </div>
        )
      )}
    </div>
  )
}

// A text box that saves when you leave it (or press Enter, on one line).
function TextField({ value, placeholder, onDone, multiline }: { value: string; placeholder: string; onDone: (v: string) => void; multiline?: boolean }): JSX.Element {
  const [text, setText] = useState(value)
  useEffect(() => setText(value), [value])
  const done = (): void => {
    if (text.trim() !== value.trim()) onDone(text.trim())
  }
  return multiline ? (
    <textarea className="input lp-text" rows={Math.max(2, Math.min(8, text.split('\n').length + 1))} value={text} placeholder={placeholder} onChange={(ev) => setText(ev.target.value)} onBlur={done} onKeyDown={(ev) => ev.stopPropagation()} />
  ) : (
    <input className="input lp-text" value={text} placeholder={placeholder} onChange={(ev) => setText(ev.target.value)} onBlur={done} onKeyDown={(ev) => (ev.stopPropagation(), ev.key === 'Enter' && (ev.currentTarget as HTMLInputElement).blur())} />
  )
}

function summary(e: Edge): string {
  const t = timingOf(e).timing
  const routes = e.spec ? parseRoutes(e.spec).routes.length : 0
  return [LINK_KINDS.find((k) => k.id === e.kind)?.label, t && LINK_TIMINGS.find((x) => x.id === t)?.label.toLowerCase(), e.label, routes ? `${routes} ${routes === 1 ? 'route' : 'routes'}` : undefined, e.endpoints?.length ? `${e.endpoints.length} ${e.endpoints.length === 1 ? 'endpoint' : 'endpoints'}` : undefined].filter(Boolean).join(' · ')
}

// The ends of several links: one name when they share it, else how many.
function commonName(ids: string[], name: (id: string) => string): string {
  const u = [...new Set(ids)]
  return u.length === 1 ? name(u[0]) : `${u.length} nodes`
}
