import { useEffect, useMemo, useState } from 'react'
import { Background, BackgroundVariant, Handle, Panel, Position, ReactFlow, ReactFlowProvider, useReactFlow, type Edge as RFEdge, type Node, type NodeProps } from '@xyflow/react'
import { SCHEMA_KINDS, groupId, schemaLevel, type Collection, type NodeSchema, type SchemaGroup, type Table } from '../../../shared/schema'
import { GROUP_ROWS, HEAD_H, ROW_H, TABLE_W, layoutErd, type ErdItem, type ErdLine } from '../flow/erd'
import { edgeTypes, type FlowEdgeT } from '../flow/nodes'

interface Props {
  node: string // the node whose schema it is
  name: string
  onClose: () => void // back to the map
}

// A node's own level: its schema, as Claude gave it (set_node_schema). A relational schema is an ERD;
// a document or key-value one is a card per collection with its keys and indexes.
export default function SchemaView({ node, name, onClose }: Props): JSX.Element {
  const [schema, setSchema] = useState<NodeSchema | null | undefined>(undefined)
  useEffect(() => {
    let live = true
    const load = (): void => void window.floodlight.getSchema(node).then((s) => live && setSchema(s))
    load()
    const off = window.floodlight.onSchema((n) => n === node && load())
    return () => {
      live = false
      off()
    }
  }, [node])

  const kind = schema ? SCHEMA_KINDS.find((k) => k.id === schema.kind) : undefined
  const count = schema ? (schema.kind === 'relational' ? schema.tables.length : schema.collections.length) : 0
  return (
    <div className="schema-view">
      <div className="schema-bar">
        <button type="button" className="crumb" onClick={onClose}>
          ← Map
        </button>
        <span aria-hidden="true">›</span>
        <b>{name}</b>
        <span aria-hidden="true">·</span>
        <span>
          {kind ? `${kind.label} schema · ${count} ${count === 1 ? kind.noun[0] : kind.noun[1]}` : 'Schema'}
          {schema?.source && <span className="muted"> · from {schema.source}</span>}
          {schema?.updatedAt && <span className="muted"> · updated {new Date(schema.updatedAt).toLocaleString()}</span>}
        </span>
      </div>
      {schema === undefined ? (
        <div className="schema-empty muted">Loading…</div>
      ) : schema === null ? (
        <div className="schema-empty">
          <h3>No schema yet</h3>
          <p className="muted">
            Ask Claude to read this database's schema and give it to Floodlight, e.g. “read the {name} schema from the migrations and set it with set_node_schema”. It can read SQL migrations, ORM
            models, Terraform or a live database, and Floodlight draws whatever it sends.
          </p>
        </div>
      ) : schema.kind === 'relational' ? (
        <ReactFlowProvider>
          <Erd tables={schema.tables} node={node} />
        </ReactFlowProvider>
      ) : (
        <Collections collections={schema.collections} />
      )}
    </div>
  )
}

// ---- relational: the ERD ----

type TableNodeT = Node<{ table: Table; selected: boolean; match: boolean; hub?: boolean }, 'erdTable'>
function TableNode({ data }: NodeProps<TableNodeT>): JSX.Element {
  const { table: t } = data
  return (
    <div className={`erd-table${data.selected ? ' selected' : ''}${data.match ? ' found' : ''}${data.hub ? ' hub' : ''}`} style={{ width: TABLE_W }}>
      <Handle type="source" position={Position.Bottom} className="arch-end" isConnectable={false} />
      <Handle type="target" position={Position.Top} className="arch-end" isConnectable={false} />
      <div className="erd-head" style={{ height: HEAD_H }}>
        <b>{t.name}</b>
        <span className="muted">
          {data.hub ? 'hub · ' : ''}
          {t.columns.length}
        </span>
      </div>
      {t.columns.map((c) => (
        <div
          key={c.name}
          className="erd-row"
          style={{ height: ROW_H }}
          title={[
            c.type,
            c.nullable === false ? 'not null' : '',
            c.default ? `default ${c.default}` : '',
            c.references ? `→ ${c.references.table}.${c.references.column ?? 'id'}` : '',
            c.description ?? ''
          ]
            .filter(Boolean)
            .join(' · ')}
        >
          <span className="erd-flags">
            {c.pk && <i className="flag pk">PK</i>}
            {c.references && <i className="flag fk">FK</i>}
            {c.unique && !c.pk && <i className="flag uq">UQ</i>}
          </span>
          <span className={`erd-col${c.nullable === false || c.pk ? ' required' : ''}`}>{c.name}</span>
          <span className="erd-type">{c.type}</span>
        </div>
      ))}
    </div>
  )
}
type GroupNodeT = Node<{ group: SchemaGroup; selected: boolean; match: boolean; hub?: boolean; onOpen: (path: string) => void }, 'erdGroup'>
// A group: its name, how much is in it, and its first tables. Its button (or a double-click) opens it;
// a click only selects it, lighting up its keys to the rest.
function GroupNode({ data }: NodeProps<GroupNodeT>): JSX.Element {
  const g = data.group
  return (
    <div className={`erd-table erd-group${data.selected ? ' selected' : ''}${data.match ? ' found' : ''}${data.hub ? ' hub' : ''}`} style={{ width: TABLE_W }}>
      <Handle type="source" position={Position.Bottom} className="arch-end" isConnectable={false} />
      <Handle type="target" position={Position.Top} className="arch-end" isConnectable={false} />
      <div className="erd-head" style={{ height: HEAD_H }}>
        <b>{g.name}</b>
        <button type="button" className="arch-toggle" title={`Open ${g.name}`} aria-label={`Open ${g.name}`} onClick={(e) => (e.stopPropagation(), data.onOpen(g.path))}>
          ⤢
        </button>
      </div>
      <div className="erd-group-count">
        {g.tables.length} {g.tables.length === 1 ? 'table' : 'tables'}
        {g.groups ? ` · ${g.groups} ${g.groups === 1 ? 'group' : 'groups'}` : ''}
        {data.hub ? ' · hub' : ''}
      </div>
      {g.tables.slice(0, GROUP_ROWS).map((t) => (
        <div key={t} className="erd-row erd-group-row" style={{ height: ROW_H }}>
          <span className="erd-col">{t}</span>
        </div>
      ))}
      {g.tables.length > GROUP_ROWS && (
        <div className="erd-row erd-group-row muted" style={{ height: ROW_H }}>
          + {g.tables.length - GROUP_ROWS} more
        </div>
      )}
    </div>
  )
}
const erdNodeTypes = { erdTable: TableNode, erdGroup: GroupNode }
// Fit clear of the bars on top and bottom.
const FIT = { padding: { top: '84px', left: '24px', right: '24px', bottom: '56px' }, maxZoom: 1.2 } as const
const parentOf = (path: string): string => path.split('/').slice(0, -1).join('/')

function Erd({ tables, node }: { tables: Table[]; node: string }): JSX.Element {
  const flow = useReactFlow()
  // Where in the tree of groups: "" is the top. Kept per node, so coming back opens the same place.
  const pathKey = `floodlight.schema.path.${node}`
  const [path, setPathRaw] = useState<string>(() => localStorage.getItem(pathKey) ?? '')
  const [laid, setLaid] = useState<{ items: ErdItem[]; lines: ErdLine[]; hubs: string[]; path: string } | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [hover, setHover] = useState<string | null>(null)
  const [goTo, setGoTo] = useState<string | null>(null) // a table to zoom to once its level is drawn
  const [q, setQ] = useState('')
  const level = useMemo(() => {
    const l = schemaLevel(tables, path)
    return l.tables.length || l.groups.length || !path ? l : schemaLevel(tables, '') // a group that's gone: the top
  }, [tables, path])
  const setPath = (p: string): void => {
    localStorage.setItem(pathKey, p)
    setPathRaw(p)
    setSelected(null)
    setHover(null)
  }
  useEffect(() => {
    let live = true
    layoutErd(level).then(
      (r) => live && setLaid({ ...r, path: level.path }),
      (err) => console.error('Floodlight: ERD layout failed', err)
    )
    return () => {
      live = false
    }
  }, [level])
  useEffect(() => {
    if (!goTo || !laid || laid.path !== level.path) return
    const t = setTimeout(() => void flow.fitView({ nodes: [{ id: goTo }], maxZoom: 1.1, duration: 300, padding: 0.4 }), 120)
    setGoTo(null)
    return () => clearTimeout(t)
  }, [goTo, laid]) // eslint-disable-line react-hooks/exhaustive-deps

  const needle = q.trim().toLowerCase()
  // Search runs over the whole schema; a match in a group lights the group up.
  const matches = useMemo(
    () => (needle ? tables.filter((t) => t.name.toLowerCase().includes(needle) || t.columns.some((c) => c.name.toLowerCase().includes(needle))).map((t) => t.name) : []),
    [tables, needle]
  )
  const focus = hover ?? selected
  const near = useMemo(() => {
    const n = new Set<string>()
    if (!focus) return n
    n.add(focus)
    for (const l of laid?.lines ?? []) {
      if (l.from === focus) n.add(l.to)
      if (l.to === focus) n.add(l.from)
    }
    return n
  }, [focus, laid])

  const nodes: Node[] = useMemo(
    () =>
      (laid?.items ?? []).map((p): TableNodeT | GroupNodeT => {
        const base = { id: p.id, position: { x: p.x, y: p.y }, width: TABLE_W, height: p.h, draggable: false, selectable: false }
        const hub = laid!.hubs.includes(p.id)
        return p.group
          ? { ...base, type: 'erdGroup', data: { group: p.group, selected: p.id === selected, match: p.group.tables.some((t) => matches.includes(t)), hub, onOpen: setPath } }
          : { ...base, type: 'erdTable', data: { table: p.table!, selected: p.id === selected, match: matches.includes(p.id), hub } }
      }),
    [laid, selected, matches] // eslint-disable-line react-hooks/exhaustive-deps
  )
  const edges: RFEdge[] = useMemo(
    () =>
      (laid?.lines ?? []).flatMap((l): FlowEdgeT[] => {
        const on = !!focus && (l.from === focus || l.to === focus)
        // Lines to a hub only for the one lit (a hub lit shows all of its own).
        if (l.hub && !on) return []
        const label = l.from.startsWith('group:') || l.to.startsWith('group:') ? `${l.keys.length} ${l.keys.length === 1 ? 'key' : 'keys'}` : l.keys.map((k) => k.column).join(', ')
        return [
          {
            id: l.id,
            source: l.to,
            target: l.from,
            type: 'flow',
            zIndex: on ? 1 : 0,
            data: { tone: 'real', straight: true, points: l.points, quiet: !on, endLabel: l.hub ? undefined : 'DOWN', mid: l.hub, label: on && !l.hub ? [{ text: label, tone: 'real' }] : undefined }
          }
        ]
      }),
    [laid, focus]
  )
  const dim = focus ? `.erd.lit .react-flow__node { opacity: 0.25; } .erd.lit .react-flow__node:is(${[...near].map((id) => `[data-id="${CSS.escape(id)}"]`).join(',')}) { opacity: 1; }` : ''
  const table = selected ? tables.find((t) => t.name === selected) : undefined
  const group = selected?.startsWith('group:') ? level.groups.find((g) => groupId(g.path) === selected) : undefined
  // Goes to a table, wherever it is: opens its group, selects it and zooms to it.
  const pick = (name: string): void => {
    const t = tables.find((x) => x.name === name)
    if (!t) return
    const home = schemaLevel(tables, t.group ?? '').tables.some((x) => x.name === name) ? (t.group ?? '') : ''
    if (home !== level.path) setPath(home)
    setSelected(name)
    setGoTo(name)
  }
  const crumbs = level.path ? level.path.split('/') : []

  return (
    <div className="schema-body">
      <div className={`flow erd${focus ? ' lit' : ''}`}>
        {dim && <style>{dim}</style>}
        {/* Drawn once laid out, so it fits to what's there when it first shows it. */}
        {laid && laid.path === level.path && (
          <ReactFlow
            key={`${level.path}:${tables.length}`}
            fitView
            fitViewOptions={FIT}
            nodes={nodes}
            edges={edges}
            nodeTypes={erdNodeTypes}
            edgeTypes={edgeTypes}
            nodesDraggable={false}
            nodesConnectable={false}
            elementsSelectable={false}
            zoomOnDoubleClick={false}
            minZoom={0.05}
            maxZoom={2}
            proOptions={{ hideAttribution: true }}
            onNodeClick={(_, n) => setSelected(n.id)}
            onNodeDoubleClick={(_, n) => n.id.startsWith('group:') && setPath(n.id.slice(6))}
            onNodeMouseEnter={(_, n) => setHover(n.id)}
            onNodeMouseLeave={(_, n) => setHover((h) => (h === n.id ? null : h))}
            onPaneClick={() => setSelected(null)}
          >
            <Background variant={BackgroundVariant.Dots} gap={24} size={1} color="#222" />
            <Panel position="top-left" className="flow-bar">
              {level.grouped && (
                <span className="erd-crumbs">
                  <button type="button" className={`crumb${crumbs.length ? '' : ' here'}`} onClick={() => setPath('')}>
                    All tables
                  </button>
                  {crumbs.map((c, i) => (
                    <span key={i}>
                      <span aria-hidden="true"> › </span>
                      <button type="button" className={`crumb${i === crumbs.length - 1 ? ' here' : ''}`} onClick={() => setPath(crumbs.slice(0, i + 1).join('/'))}>
                        {c}
                      </button>
                    </span>
                  ))}
                  <span aria-hidden="true">·</span>
                </span>
              )}
              <input
                className="input schema-search"
                placeholder="Find a table or column"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                onKeyDown={(e) => (e.stopPropagation(), e.key === 'Enter' && matches[0] && pick(matches[0]))}
              />
              {needle && <span>{matches.length ? `${matches.length} ${matches.length === 1 ? 'table' : 'tables'} · Enter goes to the first` : 'No match'}</span>}
              <span aria-hidden="true">·</span>
              <span className="bar-key">
                <i className="flag pk">PK</i> primary key
              </span>
              <span className="bar-key">
                <i className="flag fk">FK</i> foreign key
              </span>
            </Panel>
            <Panel position="bottom-left" className="flow-controls">
              <div className="map-tools">
                {level.path && (
                  <button type="button" onClick={() => setPath(parentOf(level.path))} aria-label="Up a level" title="Up a level">
                    ↑
                  </button>
                )}
                <button type="button" onClick={() => void flow.fitView({ ...FIT, duration: 300 })} aria-label="Fit to screen" title="Fit to screen">
                  ⤢
                </button>
              </div>
              <span className="flow-hint">
                {!level.grouped && tables.length > 25
                  ? `${tables.length} tables and no groups: ask Claude to group them by what they're for (group_schema), and this opens on the groups`
                  : "Hover or select a table to light up its keys · a group's ⤢ (or a double-click) opens it · hubs, the tables most point at, sit on top"}
              </span>
            </Panel>
          </ReactFlow>
        )}
        {(!laid || laid.path !== level.path) && <div className="arch-wait muted">Laying out…</div>}
      </div>
      {table && <TablePanel table={table} tables={tables} onPick={pick} />}
      {group && <GroupPanel group={group} lines={(laid?.lines ?? []).filter((l) => l.from === selected || l.to === selected)} onOpen={() => setPath(group.path)} onPick={pick} />}
    </div>
  )
}

function GroupPanel({ group: g, lines, onOpen, onPick }: { group: SchemaGroup; lines: ErdLine[]; onOpen: () => void; onPick: (name: string) => void }): JSX.Element {
  const name = (id: string): string => (id.startsWith('group:') ? id.slice(6).split('/').pop()! : id)
  return (
    <aside className="detail table-panel">
      <div className="detail-head">
        <span className="detail-eyebrow">Selected · group</span>
        <h2>{g.name}</h2>
        <span className="detail-sub mono">{g.path}</span>
      </div>
      <button type="button" className="schema-open" onClick={onOpen}>
        <span>
          <b>Open {g.name}</b>
          <span className="muted small">
            {g.tables.length} {g.tables.length === 1 ? 'table' : 'tables'}
            {g.groups ? ` · ${g.groups} ${g.groups === 1 ? 'group' : 'groups'}` : ''}
          </span>
        </span>
        <span aria-hidden="true">⤢</span>
      </button>
      {lines.length > 0 && (
        <section className="pl-section">
          <h3>Keys to and from the rest</h3>
          {lines.map((l) => {
            const out = l.from === `group:${g.path}`
            const other = out ? l.to : l.from
            return (
              <details key={l.id} className="gp-link">
                <summary>
                  <span>{out ? '→' : '←'}</span> <b>{name(other)}</b>
                  {other.startsWith('group:') ? '' : <span className="muted"> table</span>}
                  <span className="muted">
                    {' '}
                    · {l.keys.length} {l.keys.length === 1 ? 'key' : 'keys'}
                  </span>
                </summary>
                <ul className="pl-paths mono">
                  {l.keys.map((k) => (
                    <li key={k.column}>
                      {k.column} → {k.references}
                    </li>
                  ))}
                </ul>
              </details>
            )
          })}
        </section>
      )}
      <section className="pl-section">
        <h3>
          Tables <span className="muted">{g.tables.length}</span>
        </h3>
        <div className="pl-touches">
          {g.tables.map((t) => (
            <button key={t} type="button" className="pl-touch" onClick={() => onPick(t)}>
              {t}
            </button>
          ))}
        </div>
      </section>
    </aside>
  )
}

function TablePanel({ table: t, tables, onPick }: { table: Table; tables: Table[]; onPick: (name: string) => void }): JSX.Element {
  const referencedBy = tables.flatMap((o) => o.columns.filter((c) => c.references?.table === t.name).map((c) => ({ table: o.name, column: c.name })))
  return (
    <aside className="detail table-panel">
      <div className="detail-head">
        <span className="detail-eyebrow">Selected · table</span>
        <h2 className="mono">{t.name}</h2>
        {t.description && <span className="detail-sub">{t.description}</span>}
      </div>
      <section className="pl-section">
        <h3>
          Columns <span className="muted">{t.columns.length}</span>
        </h3>
        <div className="tp-cols">
          {t.columns.map((c) => (
            <div key={c.name} className="tp-col">
              <span className="erd-flags">
                {c.pk && <i className="flag pk">PK</i>}
                {c.references && <i className="flag fk">FK</i>}
                {c.unique && !c.pk && <i className="flag uq">UQ</i>}
              </span>
              <b className="mono">{c.name}</b>
              <span className="erd-type">{c.type}</span>
              {(c.nullable === false || c.default || c.references || c.description) && (
                <span className="tp-meta">
                  {[c.nullable === false && 'not null', c.default && `default ${c.default}`].filter(Boolean).join(' · ')}
                  {c.references && (
                    <>
                      {c.nullable === false || c.default ? ' · ' : ''}→{' '}
                      <button type="button" className="link-btn" onClick={() => onPick(c.references!.table)}>
                        {c.references.table}.{c.references.column ?? 'id'}
                      </button>
                      {c.references.onDelete && ` (on delete ${c.references.onDelete})`}
                    </>
                  )}
                  {c.description && <span className="tp-desc">{c.description}</span>}
                </span>
              )}
            </div>
          ))}
        </div>
      </section>
      {referencedBy.length > 0 && (
        <section className="pl-section">
          <h3>
            Referenced by <span className="muted">{referencedBy.length}</span>
          </h3>
          <div className="pl-touches">
            {referencedBy.map((r) => (
              <button key={`${r.table}.${r.column}`} type="button" className="pl-touch" onClick={() => onPick(r.table)}>
                {r.table}.{r.column}
              </button>
            ))}
          </div>
        </section>
      )}
      {(t.indexes?.length ?? 0) > 0 && (
        <section className="pl-section">
          <h3>
            Indexes <span className="muted">{t.indexes!.length}</span>
          </h3>
          <ul className="pl-paths mono">
            {t.indexes!.map((x, i) => (
              <li key={i}>
                {x.unique ? 'unique ' : ''}
                {x.name ? `${x.name} ` : ''}({x.columns.join(', ')})
              </li>
            ))}
          </ul>
        </section>
      )}
    </aside>
  )
}

// ---- document / key-value: a card per collection ----

function Collections({ collections }: { collections: Collection[] }): JSX.Element {
  const [q, setQ] = useState('')
  const needle = q.trim().toLowerCase()
  const sectioned = collections.some((c) => c.group)
  const shown = needle ? collections.filter((c) => c.name.toLowerCase().includes(needle) || (c.attributes ?? []).some((a) => a.name.toLowerCase().includes(needle))) : collections
  const key = (role: string, k?: { name: string; type?: string }): JSX.Element | null =>
    k ? (
      <span className="dc-key">
        <i className={`flag ${role === 'PK' ? 'pk' : 'fk'}`}>{role}</i>
        <b className="mono">{k.name}</b>
        {k.type && <span className="erd-type">{k.type}</span>}
      </span>
    ) : null
  return (
    <div className="schema-docs">
      <div className="flow-bar static">
        <input className="input schema-search" placeholder="Find a collection or attribute" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.stopPropagation()} />
        <span>
          {shown.length} of {collections.length}
        </span>
        <span aria-hidden="true">·</span>
        <span className="bar-key">
          <i className="flag pk">PK</i> partition key
        </span>
        <span className="bar-key">
          <i className="flag fk">SK</i> sort key
        </span>
      </div>
      {[...new Set(shown.map((c) => c.group ?? ''))]
        .sort((x, y) => (x === '' ? 1 : y === '' ? -1 : x.localeCompare(y)))
        .map((g) => (
          <section key={g} className="dc-section">
            {sectioned && <h3 className="dc-group">{g ? g.split('/').join(' › ') : 'Ungrouped'}</h3>}
            <div className="dc-grid">
              {shown
                .filter((c) => (c.group ?? '') === g)
                .map((c) => (
                  <article key={c.name} className="dc-card">
                    <h3 className="mono">{c.name}</h3>
                    {c.description && <p className="muted small">{c.description}</p>}
                    <div className="dc-keys">
                      {key('PK', c.partitionKey)}
                      {key('SK', c.sortKey)}
                    </div>
                    {(c.attributes?.length ?? 0) > 0 && (
                      <div className="dc-attrs">
                        {c.attributes!.map((a) => (
                          <span key={a.name} className="dc-attr" title={a.description}>
                            <span className="mono">{a.name}</span>
                            {a.type && <span className="erd-type">{a.type}</span>}
                          </span>
                        ))}
                      </div>
                    )}
                    {(c.indexes?.length ?? 0) > 0 && (
                      <div className="dc-indexes">
                        <span className="prop-label">Indexes</span>
                        {c.indexes!.map((x) => (
                          <div key={x.name} className="dc-index">
                            <b className="mono">{x.name}</b>
                            {key('PK', x.partitionKey)}
                            {key('SK', x.sortKey)}
                            {x.projection && <span className="muted small">{x.projection}</span>}
                          </div>
                        ))}
                      </div>
                    )}
                    {(c.ttl || c.notes) && (
                      <p className="muted small">
                        {c.ttl && (
                          <>
                            Expires by <span className="mono">{c.ttl}</span>
                            {c.notes ? ' · ' : ''}
                          </>
                        )}
                        {c.notes}
                      </p>
                    )}
                  </article>
                ))}
            </div>
          </section>
        ))}
    </div>
  )
}
