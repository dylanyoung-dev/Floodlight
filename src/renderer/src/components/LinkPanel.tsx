import { useEffect, useState } from 'react'
import type { Edge, LinkKind, LinkTiming } from '../../../shared/types'
import { LINK_KINDS, LINK_TIMINGS, timingOf } from '../../../shared/types'
import { SPEC_EXAMPLE, parseRoutes } from '../../../shared/openapi'
import { ArrowLeft, ChevronRight, Sparkles, Trash2 } from 'lucide-react'
import type { Environment } from '../../../shared/environments'
import { EnvironmentToggles } from '../flow/EnvironmentStack'
import { Chip, Pane, PaneBlock, PaneHead, PaneNote, PaneSub, PaneTitle, Pills, Prop, Props as PropList } from './pane'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'

interface Props {
  links: Edge[] // the links picked: one, or every link a line between two groups stands for
  names: Map<string, string> // node id → name
  drawn: Set<string> // `from>to` of links added by hand (the rest were found from tests)
  onSelectNode: (id: string) => void
  onChange: (from: string, to: string, patch: Partial<Edge>) => void
  onUnlink: (from: string, to: string) => void
  environments?: Environment[] // the workspace's, top of the stack first
  notInOf?: (from: string, to: string) => string[] | undefined // the environments a link isn't in
}

const key = (e: Pick<Edge, 'from' | 'to'>): string => `${e.from}>${e.to}`

// A link, picked by clicking its line: what it is (how and when), what it uses, and how it's tested.
// A line between groups stands for several links: they're listed first, and picking one opens it.
export default function LinkPanel({ links, names, drawn, onSelectNode, onChange, onUnlink, environments, notInOf }: Props): JSX.Element {
  const [one, setOne] = useState<string | null>(null)
  const ids = links.map(key).join(',')
  useEffect(() => setOne(links.length === 1 ? key(links[0]) : null), [ids]) // eslint-disable-line react-hooks/exhaustive-deps
  const name = (id: string): string => names.get(id) ?? id
  const open = links.find((e) => key(e) === one)

  if (!open)
    return (
      <Pane>
        <PaneHead eyebrow={`Selected · ${links.length} links`} title={<PaneTitle>{commonName(links.map((e) => e.from), name)} → {commonName(links.map((e) => e.to), name)}</PaneTitle>}>
          <PaneSub>The line between them stands for these. Pick one to see and describe it.</PaneSub>
        </PaneHead>
        <div className="overflow-hidden rounded-lg border bg-card">
          {links.map((e) => (
            <button key={key(e)} type="button" className="group flex w-full cursor-pointer items-center gap-3 border-b px-3.5 py-2.5 text-left outline-none last:border-b-0 hover:bg-accent focus-visible:bg-accent" onClick={() => setOne(key(e))}>
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="truncate text-[13px]">
                  <b className="font-semibold">{name(e.from)}</b> <span className="text-muted-foreground">→</span> <b className="font-semibold">{name(e.to)}</b>
                </span>
                <span className="truncate text-xs text-muted-foreground">{summary(e) || 'not described yet'}</span>
              </span>
              <ChevronRight className="size-4 shrink-0 text-muted-foreground group-hover:text-lime" />
            </button>
          ))}
        </div>
      </Pane>
    )

  const e = open
  const mine = drawn.has(key(e))
  const kind = LINK_KINDS.find((k) => k.id === e.kind)
  const t = timingOf(e)
  const set = (patch: Partial<Edge>): void => onChange(e.from, e.to, patch)
  const end = (id: string): JSX.Element => (
    <button type="button" className="cursor-pointer text-left outline-none hover:text-lime focus-visible:text-lime" onClick={() => onSelectNode(id)} title="Select it">
      {name(id)}
    </button>
  )
  return (
    <Pane>
      <PaneHead
        eyebrow="Selected · link"
        action={
          links.length > 1 && (
            <Button variant="ghost" size="sm" className="-mr-2 h-7 text-xs text-muted-foreground" onClick={() => setOne(null)}>
              <ArrowLeft />
              All {links.length} links
            </Button>
          )
        }
        title={
          <PaneTitle className="flex flex-wrap items-baseline gap-x-2">
            {end(e.from)}
            <span className="text-muted-foreground">→</span>
            {end(e.to)}
          </PaneTitle>
        }
      >
        <div className="flex flex-wrap gap-1.5">
          {kind && <Chip tone="lime">{kind.label}</Chip>}
          {t.timing && <Chip title={t.implied ? `From its kind (${kind?.label})` : undefined}>{LINK_TIMINGS.find((x) => x.id === t.timing)?.label}</Chip>}
          <Chip tone={e.mocked ? 'mocked' : undefined}>{e.mocked ? 'mocked in tests' : 'real in tests'}</Chip>
          {!mine && <Chip>found from tests</Chip>}
        </div>
        {!mine && (
          <PaneSub>
            Floodlight drew this from the tests ({e.real ?? 0} files use it for real, {e.mockedFiles ?? 0} mock it). Describing it makes it a link of yours.
          </PaneSub>
        )}
      </PaneHead>

      <PropList>
        <Prop label="Label">
          <TextField value={e.label ?? ''} placeholder="Shown on the line" onDone={(v) => set({ label: v || undefined })} />
        </Prop>
        <Prop label="How" stacked>
          <Pills label="How it reaches it" options={LINK_KINDS.map((k) => ({ id: k.id as LinkKind, label: k.label, hint: 'Click again to clear' }))} value={e.kind} onPick={(id) => set({ kind: e.kind === id ? undefined : id })} />
        </Prop>
        <Prop
          label={
            <>
              When {t.implied && t.timing ? <span className="tracking-normal normal-case">· {LINK_TIMINGS.find((x) => x.id === t.timing)?.label.toLowerCase()}, from its kind</span> : null}
            </>
          }
          stacked
        >
          <Pills
            label="When"
            options={LINK_TIMINGS.map((x) => ({ id: x.id as LinkTiming, label: x.label, hint: `${x.hint}. Click again to clear.` }))}
            value={e.timing}
            implied={t.implied ? t.timing : undefined}
            onPick={(id) => set({ timing: e.timing === id ? undefined : id })}
          />
        </Prop>
        {t.timing === 'batch' && (
          <Prop label="Schedule">
            <TextField value={e.schedule ?? ''} placeholder="every 5 minutes, cron(0 2 * * ? *)…" onDone={(v) => set({ schedule: v || undefined })} />
          </Prop>
        )}
        {kind?.spec ? (
          <SpecField label={kind.endpoints ?? 'Routes'} value={e.spec ?? ''} onDone={(v) => set({ spec: v || undefined })} />
        ) : (
          <Prop label={kind?.endpoints ?? 'What it uses'} stacked>
            <TextField
              multiline
              value={(e.endpoints ?? []).join('\n')}
              placeholder={`One per line, e.g. ${kind?.example ?? 'POST /v1/track'}`}
              onDone={(v) => {
                const list = v.split('\n').map((x) => x.trim()).filter(Boolean)
                set({ endpoints: list.length ? list : undefined })
              }}
            />
          </Prop>
        )}
        <Prop label="Notes" stacked>
          <TextField multiline value={e.notes ?? ''} placeholder="Anything else worth knowing" onDone={(v) => set({ notes: v || undefined })} />
        </Prop>
      </PropList>

      {!kind?.spec && (e.endpoints?.length ?? 0) > 0 && (
        <PaneBlock title={kind?.endpoints ?? 'Uses'} meta={e.endpoints!.length}>
          <ul className="overflow-hidden rounded-lg border bg-[var(--c-0c0c0c)] font-mono text-xs">
            {e.endpoints!.map((x) => (
              <li key={x} className="border-b border-[var(--c-1c1c1c)] px-3 py-1.5 [overflow-wrap:anywhere] last:border-b-0">
                {x}
              </li>
            ))}
          </ul>
        </PaneBlock>
      )}

      {environments && environments.length > 1 && (
        <PaneBlock title="Environments" meta={notInOf?.(e.from, e.to)?.length ? `not in ${notInOf(e.from, e.to)!.length}` : 'in every one'}>
          <EnvironmentToggles environments={environments} notIn={notInOf?.(e.from, e.to)} onChange={(notIn) => set({ notIn: notIn.length ? notIn : undefined })} />
        </PaneBlock>
      )}

      <PaneNote>
        <Sparkles className="mr-1.5 inline size-3.5 align-[-2px] text-lime" />
        Claude can fill these in from the code over MCP: ask it to describe the links (link_nodes takes kind, timing, spec, endpoints, schedule and notes).
      </PaneNote>
      {mine && (
        <Button variant="outline" className="self-start text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={() => onUnlink(e.from, e.to)}>
          <Trash2 />
          Remove the link
        </Button>
      )}
    </Pane>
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
    <Prop
      stacked
      label={
        <>
          {label} <span className="tracking-normal normal-case">· OpenAPI paths, in YAML</span>
        </>
      }
    >
      <Textarea
        className={cn('field-sizing-fixed font-mono text-xs leading-relaxed', parsed.error && 'border-destructive/60')}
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
        <span className="text-xs text-destructive">{parsed.error}</span>
      ) : (
        parsed.routes.length > 0 && (
          <div className="flex flex-col overflow-hidden rounded-lg border bg-[var(--c-0c0c0c)]">
            {parsed.routes.map((r, i) => (
              <div key={i} className="flex flex-wrap items-center gap-x-2 gap-y-0.5 border-b border-[var(--c-1c1c1c)] px-2.5 py-1.5 last:border-b-0">
                <span className={cn('min-w-12 rounded-[5px] px-1.5 py-px text-center text-[10.5px] font-bold tracking-wide', METHOD[r.method.toLowerCase()] ?? 'bg-[var(--c-1c1c1c)] text-muted-foreground')}>{r.method}</span>
                <span className="font-mono text-xs">{r.path}</span>
                {r.summary && <span className="text-xs text-muted-foreground">{r.summary}</span>}
                {(r.params || r.body || r.responses) && (
                  <span className="w-full pl-14 font-mono text-[11px] text-muted-2">
                    {[r.params && `params: ${r.params.join(', ')}`, r.body && 'body', r.responses && `→ ${r.responses.join(', ')}`].filter(Boolean).join(' · ')}
                  </span>
                )}
              </div>
            ))}
          </div>
        )
      )}
    </Prop>
  )
}

const METHOD: Record<string, string> = {
  get: 'bg-[var(--c-13233a)] text-[var(--c-8ab4ff)]',
  post: 'bg-[var(--c-1d2a0c)] text-lime',
  put: 'bg-[var(--c-2e2410)] text-[var(--c-f2b950)]',
  patch: 'bg-[var(--c-2e2410)] text-[var(--c-f2b950)]',
  delete: 'bg-[var(--c-33150f)] text-[var(--c-ff7a6b)]'
}

// A text box that saves when you leave it (or press Enter, on one line).
function TextField({ value, placeholder, onDone, multiline }: { value: string; placeholder: string; onDone: (v: string) => void; multiline?: boolean }): JSX.Element {
  const [text, setText] = useState(value)
  useEffect(() => setText(value), [value])
  const done = (): void => {
    if (text.trim() !== value.trim()) onDone(text.trim())
  }
  return multiline ? (
    <Textarea className="field-sizing-fixed text-xs" rows={Math.max(2, Math.min(8, text.split('\n').length + 1))} value={text} placeholder={placeholder} onChange={(ev) => setText(ev.target.value)} onBlur={done} onKeyDown={(ev) => ev.stopPropagation()} />
  ) : (
    <Input className="text-xs" value={text} placeholder={placeholder} onChange={(ev) => setText(ev.target.value)} onBlur={done} onKeyDown={(ev) => (ev.stopPropagation(), ev.key === 'Enter' && (ev.currentTarget as HTMLInputElement).blur())} />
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
