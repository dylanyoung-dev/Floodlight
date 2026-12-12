import { useEffect, useState } from 'react'
import GearMenu, { EditField } from './GearMenu'
import TechIcons from '../flow/TechIcons'
import Links from './Links'
import type { ComponentProps } from 'react'
import type { Counts, Kind, NodeCategory, NodeRole, SectionConfig, Surface, Tech } from '../../../shared/types'
import { NODE_CATEGORIES, NODE_ROLES, categoryOf } from '../../../shared/types'
import TechPicker from './TechPicker'
import { SCHEMA_KINDS, type SchemaSummary } from '../../../shared/schema'
import { KIND_LABEL, total } from '../../../shared/types'
import { fmt, plural, signed } from '../util'
import { partsNoun, roleOf } from '../flow/layout'
import { ChevronRight, Database, Maximize2, Play } from 'lucide-react'
import { LEGEND, ListRow, Pane, PaneBlock, PaneHead, PaneNote, PaneSub, PaneTitle, Pills, Prop, Props as PropList, RowName, Segments, Tiles, type Tier } from './pane'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

interface Props {
  surface: Surface
  drift?: Counts
  inside?: Surface[] // its smaller sections, when it has any and its own map isn't already open
  others: { name: string; parts: number; noun: string }[] // other sections with their own map, for the note
  onOpen: () => void
  onSelect: (id: string) => void
  section?: SectionConfig // its configuration, when it's a section of the map (not a smaller one inside)
  onRename?: (name: string) => void
  onRemove?: () => void
  startRename?: boolean // just added on the map: the name is ready to type
  onRenameStarted?: () => void
  onRole?: (role: NodeRole | undefined) => void // set by hand: where it sits in the flow view
  onCategory?: (category: NodeCategory) => void // part of the product, an integration, or code and tooling
  onTech?: (tech: Tech | undefined) => void // its type and stack
  schema?: SchemaSummary // its schema, when Claude has given it one
  onOpenSchema?: () => void
  links?: Omit<ComponentProps<typeof Links>, 'id' | 'picking' | 'onPicked' | 'onSelect'> // its lines to other nodes, when it's on the map
}

// Each smaller section by the best kind of test it has, as the design's bar shows routes.
const tierOf = (c: Counts): Tier => (c.regression || c.e2e ? 'regression' : c.smoke ? 'smoke' : total(c) ? 'unit' : 'none')
const TIERS: { id: Tier; label: string }[] = [
  { id: 'regression', label: 'regression' },
  { id: 'smoke', label: 'smoke only' },
  { id: 'unit', label: 'unit only' },
  { id: 'none', label: 'untested' }
]

function Inside({ parent, kids, onSelect }: { parent: Surface; kids: Surface[]; onSelect: (id: string) => void }): JSX.Element {
  const sorted = [...kids].sort((a, b) => total(b.tests) - total(a.tests))
  const by = Object.fromEntries(TIERS.map((t) => [t.id, sorted.filter((k) => tierOf(k.tests) === t.id).length])) as Record<Tier, number>
  const tests = sorted.reduce((a, k) => a + total(k.tests), 0)
  return (
    <PaneBlock title="Inside this node" meta={`${fmt(tests)} tests in ${plural(kids.length, partsNoun(parent, 1), partsNoun(parent, 2))}`}>
      <Segments parts={TIERS.map((t) => [t.id, by[t.id]])} height={10} label={TIERS.map((t) => `${by[t.id]} ${t.label}`).join(', ')} />
      <div className="flex flex-wrap gap-x-3.5 gap-y-1 text-xs text-muted-foreground">
        {TIERS.map((t) => (
          <span key={t.id}>
            <b className={cn('font-semibold', LEGEND[t.id])}>{fmt(by[t.id])}</b> {t.label}
          </span>
        ))}
      </div>
      <div className="mt-1">
        {sorted.slice(0, 7).map((k) => {
          const n = total(k.tests)
          return (
            <ListRow key={k.id} onClick={() => onSelect(k.id)}>
              <RowName mono name={k.name.replace(`${parent.name} · `, '')} count={`${k.coverage?.files ? `${Math.round((k.coverage.tested / k.coverage.files) * 100)}% of files · ` : ''}${n ? plural(n, 'test') : 'no tests'}`} />
              <Segments
                parts={n ? [['regression', (k.tests.regression ?? 0) + (k.tests.e2e ?? 0)], ['smoke', k.tests.smoke ?? 0], ['unit', (k.tests.unit ?? 0) + (k.tests.tooling ?? 0)]] : [['none', 1]]}
                height={5}
                label={n ? `${k.tests.regression ?? 0} regression, ${k.tests.smoke ?? 0} smoke, ${k.tests.unit ?? 0} unit` : 'untested'}
              />
            </ListRow>
          )
        })}
      </div>
    </PaneBlock>
  )
}

// Files with a test: the outer ring, with the files no test reaches.
function Coverage({ c, usedBy }: { c: NonNullable<Surface['coverage']>; usedBy: boolean }): JSX.Element {
  const pct = Math.round((c.tested / c.files) * 100)
  const left = c.files - c.tested
  return (
    <PaneBlock title={usedBy ? 'Files that use it, with a test' : 'Files with a test'} meta={`${fmt(c.tested)} of ${fmt(c.files)} · ${pct}%`}>
      <Segments parts={[['regression', c.tested], ['none', left]]} height={10} label={`${c.tested} of ${c.files} files tested`} />
      <span className="text-xs text-muted-foreground">A file counts when a test imports it or is named after it. Mocking it doesn't count.</span>
      {left > 0 && c.untested && (
        <details className="group/u text-xs text-muted-foreground">
          <summary className="flex cursor-pointer list-none items-center gap-1 py-0.5 hover:text-foreground [&::-webkit-details-marker]:hidden">
            <ChevronRight className="size-3.5 transition-transform group-open/u:rotate-90" />
            {plural(left, 'file')} without a test{left > c.untested.length ? `, first ${c.untested.length}` : ''}
          </summary>
          <div className="mt-1 max-h-72 overflow-auto rounded-md border bg-[#0c0c0c] px-2.5 py-1">
            {c.untested.map((u) => (
              <div key={u} className="border-b border-[#1c1c1c] py-1 font-mono text-[11px] [overflow-wrap:anywhere] text-text-2 last:border-b-0">
                {u}
              </div>
            ))}
          </div>
        </details>
      )}
    </PaneBlock>
  )
}

const TILES: Kind[] = ['unit', 'smoke', 'regression']

// The right-hand pane, as FlowMap.dc.html draws it: what's selected, its tests by kind and what's inside it.
export default function DetailPanel({ surface: s, drift, inside, others, onOpen, onSelect, section, onRename, onRemove, startRename, onRenameStarted, links, onRole, onCategory, onTech, schema, onOpenSchema }: Props): JSX.Element {
  const [renaming, setRenaming] = useState(false)
  const [picking, setPicking] = useState(false)
  useEffect(() => setRenaming(false), [s.id])
  useEffect(() => {
    if (startRename) {
      setRenaming(true)
      onRenameStarted?.()
    }
  }, [startRename, s.id]) // eslint-disable-line react-hooks/exhaustive-deps
  const deletes = section?.source === 'user' && !section.paths?.length && !section.imports?.length
  // Unit, smoke and regression always; e2e and tooling when there are any.
  const tiles = [...TILES, ...(['e2e', 'tooling'] as Kind[]).filter((k) => s.tests[k])]
  const sub = [s.blurb, s.path].filter(Boolean).join(' ')
  const note = others.filter((o) => o.name !== s.name).slice(0, 3)
  const kindOf = SCHEMA_KINDS.find((k) => k.id === schema?.kind)
  return (
    <Pane>
      <PaneHead
        eyebrow={`Selected · ${roleOf(s)}`}
        action={
          section && (
            <GearMenu
              label="Section options"
              items={[
                onRename && { label: 'Rename', onClick: () => setRenaming(true) },
                links && { label: 'Link to another node', onClick: () => setPicking(true) },
                inside?.length ? { label: 'Open its map', onClick: onOpen } : undefined,
                onRemove && { label: deletes ? 'Delete section' : 'Remove from map', onClick: onRemove, danger: true, title: deletes ? undefined : 'Turn it back on in Project configuration → Sections' }
              ]}
            />
          )
        }
        title={renaming && onRename ? <EditField value={s.name} placeholder="Name" onDone={(v) => (setRenaming(false), v && v !== s.name && onRename(v))} /> : <PaneTitle>{s.name}</PaneTitle>}
      >
        {s.tech && (
          <div className="flex flex-wrap gap-1.5" title="Detected from its package.json, config files and modules, or set by hand under Type & stack.">
            <TechIcons tech={s.tech} size={14} labels />
          </div>
        )}
        {sub && <PaneSub>{sub}</PaneSub>}
      </PaneHead>

      {/* What it is: set by hand, and what the flow map is laid out by. */}
      {section && (onTech || onRole || onCategory) && (
        <PropList>
          {onTech && (
            <Prop label="Type & stack" stacked>
              <div className="tech-inline">
                <TechPicker value={section.tech ?? s.tech} onChange={onTech} />
              </div>
            </Prop>
          )}
          {onCategory && (
            <Prop label="Classification">
              <Pills label="Classification" options={NODE_CATEGORIES} value={categoryOf(section)} onPick={(c) => onCategory(c)} />
            </Prop>
          )}
          {onRole && (
            <Prop label="Role">
              <Pills
                label="Role in the flow"
                options={NODE_ROLES.map((r) => ({ ...r, hint: `${r.hint}. Click again to clear.` }))}
                value={section.role}
                onPick={(r) => onRole(section.role === r ? undefined : r)}
              />
            </Prop>
          )}
        </PropList>
      )}

      {/* Its schema: its own level, drawn from what Claude read (set_node_schema). */}
      {schema && onOpenSchema ? (
        <button
          type="button"
          className="group flex cursor-pointer items-center justify-between gap-3 rounded-lg border border-lime-dim/70 bg-lime-bg/40 px-3.5 py-2.5 text-left outline-none transition-colors hover:border-lime focus-visible:ring-[3px] focus-visible:ring-ring/50"
          onClick={onOpenSchema}
        >
          <span className="flex items-center gap-3">
            <Database className="size-4 shrink-0 text-lime" />
            <span className="flex flex-col gap-0.5">
              <b className="text-[13px] font-semibold">Open the schema</b>
              <span className="text-xs text-muted-foreground">
                {kindOf?.label} · {schema.count} {schema.count === 1 ? kindOf?.noun[0] : kindOf?.noun[1]}
                {schema.source ? ` · from ${schema.source}` : ''}
              </span>
            </span>
          </span>
          <Maximize2 className="size-4 text-muted-foreground transition-colors group-hover:text-lime" />
        </button>
      ) : (
        (s.tech?.type === 'Database' || section?.tech?.type === 'Database') && (
          <PaneNote>No schema yet. Ask Claude to read this database's schema (from migrations, models or infrastructure code) and set it with set_node_schema; it opens here as an ERD.</PaneNote>
        )
      )}

      {/* What you can do with it: open its own map, run its specs. */}
      <div className="grid grid-cols-[1fr_auto] gap-2">
        <Button size="lg" onClick={onOpen} disabled={!inside?.length} title={inside?.length ? undefined : 'Nothing found inside this section'}>
          <Maximize2 />
          Open its map
        </Button>
        <Button size="lg" variant="outline" disabled title="Running specs comes next">
          <Play />
          Run
        </Button>
      </div>
      {section?.source === 'user' && !section.paths?.length && !section.imports?.length && (
        <PaneNote>No folders yet, so no tests count toward it. Give it folders or imports in Project configuration → Sections.</PaneNote>
      )}

      <Tiles
        tiles={tiles.map((k) => ({
          label: KIND_LABEL[k],
          value: (
            <>
              {fmt(s.tests[k] ?? 0)}
              {drift?.[k] ? <span className={cn('text-xs font-semibold', drift[k]! > 0 ? 'text-lime' : 'text-bad')}>{signed(drift[k]!)}</span> : null}
            </>
          ),
          sub: plural(s.files?.[k] ?? 0, 'file')
        }))}
      />

      {s.coverage && s.coverage.files > 0 && <Coverage c={s.coverage} usedBy={s.layer === 'data' || s.layer === 'outside'} />}

      {links && <Links id={s.id} {...links} picking={picking} onPicked={() => setPicking(false)} onSelect={onSelect} />}

      {inside && inside.length > 0 && <Inside parent={s} kids={inside} onSelect={onSelect} />}

      {!inside?.length && s.specs && s.specs.length > 0 && (
        <PaneBlock title="Playwright specs" meta={fmt(s.specs.length)}>
          <div>
            {s.specs.slice(0, 50).map((sp) => (
              <ListRow key={sp.path}>
                <RowName mono name={sp.path} count={`${sp.kind} · ${plural(sp.tests, 'test')}`} />
              </ListRow>
            ))}
          </div>
        </PaneBlock>
      )}

      {note.length > 0 && <PaneNote>Every node opens its own map the same way: {note.map((o) => `${o.name} opens its ${fmt(o.parts)} ${o.noun}`).join(', ')}.</PaneNote>}
    </Pane>
  )
}
