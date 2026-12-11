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
type Tier = 'regression' | 'smoke' | 'unit' | 'none'
const tierOf = (c: Counts): Tier => (c.regression || c.e2e ? 'regression' : c.smoke ? 'smoke' : total(c) ? 'unit' : 'none')
const TIERS: { id: Tier; label: string }[] = [
  { id: 'regression', label: 'regression' },
  { id: 'smoke', label: 'smoke only' },
  { id: 'unit', label: 'unit only' },
  { id: 'none', label: 'untested' }
]

// A bar of segments in proportion: lime, dim lime, grey, dark.
function Segments({ parts, height, label }: { parts: [Tier, number][]; height: number; label: string }): JSX.Element {
  return (
    <span role="img" aria-label={label} className="segments" style={{ height }}>
      {parts
        .filter(([, n]) => n > 0)
        .map(([t, n]) => (
          <span key={t} className={`seg-${t}`} style={{ flex: n }} />
        ))}
    </span>
  )
}

function Inside({ parent, kids, onOpen, onSelect }: { parent: Surface; kids: Surface[]; onOpen: () => void; onSelect: (id: string) => void }): JSX.Element {
  const sorted = [...kids].sort((a, b) => total(b.tests) - total(a.tests))
  const by = Object.fromEntries(TIERS.map((t) => [t.id, sorted.filter((k) => tierOf(k.tests) === t.id).length])) as Record<Tier, number>
  const tests = sorted.reduce((a, k) => a + total(k.tests), 0)
  return (
    <>
      <div className="inside">
        <div className="inside-head">
          <h3>Inside this node</h3>
          <span>
            {fmt(tests)} tests in {plural(kids.length, partsNoun(parent, 1), partsNoun(parent, 2))}
          </span>
        </div>
        <Segments parts={TIERS.map((t) => [t.id, by[t.id]])} height={10} label={TIERS.map((t) => `${by[t.id]} ${t.label}`).join(', ')} />
        <div className="inside-legend">
          {TIERS.map((t) => (
            <span key={t.id}>
              <b className={`legend-${t.id}`}>{fmt(by[t.id])}</b> {t.label}
            </span>
          ))}
        </div>
      </div>
      <div>
        {sorted.slice(0, 7).map((k) => {
          const n = total(k.tests)
          const f = total(k.files ?? {})
          return (
            <button key={k.id} type="button" className="inside-row" onClick={() => onSelect(k.id)}>
              <span className="inside-name">
                <span className="mono">{k.name.replace(`${parent.name} · `, '')}</span>
                <span className="inside-count">
                  {k.coverage?.files ? `${Math.round((k.coverage.tested / k.coverage.files) * 100)}% of files · ` : ''}
                  {n ? `${plural(n, 'test')}` : 'no tests'}
                </span>
              </span>
              <Segments
                parts={n ? [['regression', (k.tests.regression ?? 0) + (k.tests.e2e ?? 0)], ['smoke', k.tests.smoke ?? 0], ['unit', (k.tests.unit ?? 0) + (k.tests.tooling ?? 0)]] : [['none', 1]]}
                height={6}
                label={n ? `${k.tests.regression ?? 0} regression, ${k.tests.smoke ?? 0} smoke, ${k.tests.unit ?? 0} unit` : 'untested'}
              />
            </button>
          )
        })}
      </div>
    </>
  )
}

// Files with a test: the outer ring, with the files no test reaches.
function Coverage({ c, usedBy }: { c: NonNullable<Surface['coverage']>; usedBy: boolean }): JSX.Element {
  const pct = Math.round((c.tested / c.files) * 100)
  const left = c.files - c.tested
  return (
    <div className="inside">
      <div className="inside-head">
        <h3>{usedBy ? 'Files that use it, with a test' : 'Files with a test'}</h3>
        <span>
          {fmt(c.tested)} of {fmt(c.files)} · {pct}%
        </span>
      </div>
      <Segments parts={[['regression', c.tested], ['none', left]]} height={10} label={`${c.tested} of ${c.files} files tested`} />
      <div className="inside-legend">
        <span>A file counts when a test imports it or is named after it. Mocking it doesn’t count.</span>
      </div>
      {left > 0 && c.untested && (
        <details className="untested">
          <summary>
            {plural(left, 'file')} without a test{left > c.untested.length ? `, first ${c.untested.length}` : ''}
          </summary>
          {c.untested.map((u) => (
            <div key={u} className="mono">
              {u}
            </div>
          ))}
        </details>
      )}
    </div>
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
  return (
    <aside className="detail">
      <div className="detail-head">
        <div className="detail-top">
          <span className="detail-eyebrow">Selected · {roleOf(s)}</span>
          {section && (
            <GearMenu
              label="Section options"
              items={[
                onRename && { label: 'Rename', onClick: () => setRenaming(true) },
                links && { label: 'Link to another node', onClick: () => setPicking(true) },
                inside?.length ? { label: 'Open its map', onClick: onOpen } : undefined,
                onRemove && { label: deletes ? 'Delete section' : 'Remove from map', onClick: onRemove, danger: true, title: deletes ? undefined : 'Turn it back on in Project configuration → Sections' }
              ]}
            />
          )}
        </div>
        {renaming && onRename ? <EditField className="title-input" value={s.name} placeholder="Name" onDone={(v) => (setRenaming(false), v && v !== s.name && onRename(v))} /> : <h2>{s.name}</h2>}
        {s.tech && (
          <div className="tech-chips" title="Detected from its package.json, config files and modules, or set by hand under Type & stack.">
            <TechIcons tech={s.tech} size={14} labels />
          </div>
        )}
        {sub && <span className="detail-sub">{sub}</span>}
      </div>

      {/* What it is: set by hand, and what the flow map is laid out by. */}
      {section && (onTech || onRole || onCategory) && (
        <div className="props">
          {onTech && (
            <div className="prop-row stacked">
              <span className="prop-label">Type &amp; stack</span>
              <TechPicker value={section.tech ?? s.tech} onChange={onTech} />
            </div>
          )}
          {onCategory && (
            <div className="prop-row">
              <span className="prop-label">Classification</span>
              <div className="seg-pick" role="radiogroup" aria-label="Classification">
                {NODE_CATEGORIES.map((c) => (
                  <button key={c.id} type="button" role="radio" aria-checked={categoryOf(section) === c.id} className={categoryOf(section) === c.id ? 'on' : ''} title={c.hint} onClick={() => onCategory(c.id)}>
                    {c.label}
                  </button>
                ))}
              </div>
            </div>
          )}
          {onRole && (
            <div className="prop-row">
              <span className="prop-label">Role</span>
              <div className="seg-pick" role="radiogroup" aria-label="Role in the flow">
                {NODE_ROLES.map((r) => (
                  <button key={r.id} type="button" role="radio" aria-checked={section.role === r.id} className={section.role === r.id ? 'on' : ''} title={`${r.hint}. Click again to clear.`} onClick={() => onRole(section.role === r.id ? undefined : r.id)}>
                    {r.label}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Its schema: its own level, drawn from what Claude read (set_node_schema). */}
      {schema && onOpenSchema ? (
        <button type="button" className="schema-open" onClick={onOpenSchema}>
          <span>
            <b>Open the schema</b>
            <span className="muted small">
              {SCHEMA_KINDS.find((k) => k.id === schema.kind)?.label} · {schema.count} {schema.count === 1 ? SCHEMA_KINDS.find((k) => k.id === schema.kind)?.noun[0] : SCHEMA_KINDS.find((k) => k.id === schema.kind)?.noun[1]}
              {schema.source ? ` · from ${schema.source}` : ''}
            </span>
          </span>
          <span aria-hidden="true">⤢</span>
        </button>
      ) : (
        (s.tech?.type === 'Database' || section?.tech?.type === 'Database') && (
          <p className="muted small schema-hint">No schema yet. Ask Claude to read this database's schema (from migrations, models or infrastructure code) and set it with set_node_schema; it opens here as an ERD.</p>
        )
      )}

      {/* What you can do with it: open its own map, run its specs. */}
      <div className="detail-actions">
        <button type="button" className="open-map" onClick={onOpen} disabled={!inside?.length} title={inside?.length ? undefined : 'Nothing found inside this section'}>
          Open its map ⤢
        </button>
        <button type="button" className="run" disabled title="Running specs comes next">
          ▶ Run
        </button>
      </div>
      {section?.source === 'user' && !section.paths?.length && !section.imports?.length && (
        <div className="detail-note">No folders yet, so no tests count toward it. Give it folders or imports in Project configuration → Sections.</div>
      )}

      <div className="tiles">
        {tiles.map((k) => (
          <div key={k} className="tile">
            <span className="tile-label">{KIND_LABEL[k]}</span>
            <span className="tile-value">
              {fmt(s.tests[k] ?? 0)}
              {drift?.[k] ? <span className={`drift ${drift[k]! > 0 ? 'up' : 'down'}`}>{signed(drift[k]!)}</span> : null}
            </span>
            <span className="tile-label">{plural(s.files?.[k] ?? 0, 'file')}</span>
          </div>
        ))}
      </div>

      {s.coverage && s.coverage.files > 0 && <Coverage c={s.coverage} usedBy={s.layer === 'data' || s.layer === 'outside'} />}

      {links && <Links id={s.id} {...links} picking={picking} onPicked={() => setPicking(false)} onSelect={onSelect} />}

      {inside && inside.length > 0 && <Inside parent={s} kids={inside} onOpen={onOpen} onSelect={onSelect} />}

      {!inside?.length && s.specs && s.specs.length > 0 && (
        <div className="inside">
          <div className="inside-head">
            <h3>Playwright specs</h3>
            <span>{fmt(s.specs.length)}</span>
          </div>
          <div>
            {s.specs.slice(0, 50).map((sp) => (
              <div key={sp.path} className="inside-row static">
                <span className="inside-name">
                  <span className="mono">{sp.path}</span>
                  <span className="inside-count">
                    {sp.kind} · {plural(sp.tests, 'test')}
                  </span>
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {note.length > 0 && (
        <div className="detail-note">
          Every node opens its own map the same way: {note.map((o) => `${o.name} opens its ${fmt(o.parts)} ${o.noun}`).join(', ')}.
        </div>
      )}
    </aside>
  )
}
