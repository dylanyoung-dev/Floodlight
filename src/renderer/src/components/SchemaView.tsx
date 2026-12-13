import Musing from './Musing'
import { useEffect, useMemo, useState } from 'react'
import { Background, BackgroundVariant, Handle, Position, ReactFlow, ReactFlowProvider, useReactFlow, type Edge as RFEdge, type Node, type NodeProps } from '@xyflow/react'
import { ArrowLeft, ArrowUp, ChevronRight, Database, KeyRound, Maximize, Maximize2, Search, Table2 } from 'lucide-react'
import { SCHEMA_KINDS, groupId, schemaLevel, type Collection, type KeyPart, type NodeSchema, type SchemaGroup, type Table } from '../../../shared/schema'
import { GROUP_ROWS, HEAD_H, ROW_H, TABLE_W, layoutErd, type ErdItem, type ErdLine } from '../flow/erd'
import { edgeTypes, type FlowEdgeT } from '../flow/nodes'
import { ATTR_ROWS, KV_KEY_H, KV_KEY_W, KV_TABLE_W, keyId, layoutKv, roleLabel, type KvItem, type KvLine, type SharedKey } from '../flow/kv'
import { BarKey, BarLink, BarSep, Canvas, KeyLine, LevelBar, MapBar, MapControls, MapTool, Waiting, toggleClass } from '../flow/chrome'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'
import { Pane, PaneBlock, PaneHead, PaneSub, PaneTitle } from './pane'

interface Props {
  node: string // the node whose schema it is
  name: string
  onClose: () => void // back to the map
}

// A node's own level: its schema, as Claude gave it (set_node_schema). A relational schema is an ERD;
// a document or key-value one is its tables and the keys they share.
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
    <div className="flex min-w-0 flex-col">
      <LevelBar>
        <Button variant="ghost" size="sm" className="-ml-2 text-lime hover:text-lime" onClick={onClose}>
          <ArrowLeft /> Map
        </Button>
        <ChevronRight className="size-3.5 text-[var(--c-555555)]" aria-hidden="true" />
        <b>{name}</b>
        <span className="text-xs">
          {kind ? `${kind.label} schema · ${count} ${count === 1 ? kind.noun[0] : kind.noun[1]}` : 'Schema'}
          {schema?.source && ` · from ${schema.source}`}
          {schema?.updatedAt && ` · updated ${new Date(schema.updatedAt).toLocaleString()}`}
        </span>
      </LevelBar>
      {schema === undefined ? (
        <div className="p-12 text-[13px] text-muted-foreground">
          <Musing />
        </div>
      ) : schema === null ? (
        <div className="grid flex-1 place-items-center p-12">
          <div className="flex max-w-[560px] flex-col items-center gap-3 text-center">
            <span className="flex size-11 items-center justify-center rounded-xl border bg-card text-muted-foreground">
              <Database className="size-5" />
            </span>
            <h3 className="text-[15px] font-semibold">No schema yet</h3>
            <p className="text-[13px] leading-relaxed text-muted-foreground">
              Ask Claude to read this database's schema and give it to Floodlight, e.g. “read the {name} schema from the migrations and set it with set_node_schema”. It can read SQL migrations, ORM
              models, Terraform or a live database, and Floodlight draws whatever it sends.
            </p>
          </div>
        </div>
      ) : schema.kind === 'relational' ? (
        <ReactFlowProvider>
          <Erd tables={schema.tables} node={node} />
        </ReactFlowProvider>
      ) : (
        <ReactFlowProvider>
          <KeyValueMap collections={schema.collections} node={node} />
        </ReactFlowProvider>
      )}
    </div>
  )
}

// PK, FK, UQ (and SK): a tiny coloured tag.
type FlagKind = 'pk' | 'fk' | 'uq'
const FLAG: Record<FlagKind, string> = { pk: 'bg-[var(--c-2c3a10)] text-lime', fk: 'bg-[var(--c-13233a)] text-mocked', uq: 'bg-[var(--c-2e2410)] text-warn' }
function Flag({ kind, children }: { kind: FlagKind; children: string }): JSX.Element {
  return <i className={cn('rounded-[3px] px-[3px] text-[9px] leading-[14px] font-bold not-italic', FLAG[kind])}>{children}</i>
}
function Flags({ c }: { c: Table['columns'][number] }): JSX.Element {
  return (
    <span className="inline-flex gap-0.5">
      {c.pk && <Flag kind="pk">PK</Flag>}
      {c.references && <Flag kind="fk">FK</Flag>}
      {c.unique && !c.pk && <Flag kind="uq">UQ</Flag>}
    </span>
  )
}
const TYPE = 'max-w-[110px] truncate font-mono text-[10.5px] text-muted-2'
const END = 'arch-end'

// ---- relational: the ERD ----

type TableNodeT = Node<{ table: Table; selected: boolean; match: boolean; hub?: boolean }, 'erdTable'>
function TableNode({ data }: NodeProps<TableNodeT>): JSX.Element {
  const { table: t } = data
  return (
    <div className={cn(BOX, data.hub && 'border-lime-dim', data.selected && 'border-lime', data.match && 'shadow-[0_0_0_2px_var(--c-8ab4ff)]')} style={{ width: TABLE_W }}>
      <Handle type="source" position={Position.Bottom} className={END} isConnectable={false} />
      <Handle type="target" position={Position.Top} className={END} isConnectable={false} />
      <div className={HEAD} style={{ height: HEAD_H }}>
        <b className="truncate text-lime">{t.name}</b>
        <span className="text-[11px] text-muted-foreground">
          {data.hub ? 'hub · ' : ''}
          {t.columns.length}
        </span>
      </div>
      {t.columns.map((c) => (
        <div
          key={c.name}
          className={ROW}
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
          <Flags c={c} />
          <span className={cn('truncate font-mono text-text-2', (c.nullable === false || c.pk) && 'font-semibold text-foreground')}>{c.name}</span>
          <span className={TYPE}>{c.type}</span>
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
    <div className={cn(BOX, 'border-b-[3px]', data.hub && 'border-lime-dim', data.selected && 'border-lime', data.match && 'shadow-[0_0_0_2px_var(--c-8ab4ff)]')} style={{ width: TABLE_W }}>
      <Handle type="source" position={Position.Bottom} className={END} isConnectable={false} />
      <Handle type="target" position={Position.Top} className={END} isConnectable={false} />
      <div className={cn(HEAD, 'bg-[var(--c-1a1f12)]')} style={{ height: HEAD_H }}>
        <b className="truncate text-lime">{g.name}</b>
        <button type="button" className={cn(toggleClass, 'size-5')} title={`Open ${g.name}`} aria-label={`Open ${g.name}`} onClick={(e) => (e.stopPropagation(), data.onOpen(g.path))}>
          <Maximize2 />
        </button>
      </div>
      <div className="flex h-[26px] items-center border-b border-[var(--c-1c1c1c)] px-2.5 text-[11.5px] text-muted-foreground">
        {g.tables.length} {g.tables.length === 1 ? 'table' : 'tables'}
        {g.groups ? ` · ${g.groups} ${g.groups === 1 ? 'group' : 'groups'}` : ''}
        {data.hub ? ' · hub' : ''}
      </div>
      {g.tables.slice(0, GROUP_ROWS).map((t) => (
        <div key={t} className={cn(ROW, 'grid-cols-1')} style={{ height: ROW_H }}>
          <span className="truncate font-mono text-text-2">{t}</span>
        </div>
      ))}
      {g.tables.length > GROUP_ROWS && (
        <div className={cn(ROW, 'grid-cols-1 text-muted-foreground')} style={{ height: ROW_H }}>
          + {g.tables.length - GROUP_ROWS} more
        </div>
      )}
    </div>
  )
}
const BOX = 'cursor-pointer overflow-hidden rounded-lg border border-[var(--c-2c2c2c)] bg-[var(--c-121212)] transition-[opacity,border-color] hover:border-lime'
const HEAD = 'flex items-center justify-between gap-2 border-b border-[var(--c-2c2c2c)] bg-[var(--c-18200c)] px-2.5 font-mono text-[12.5px]'
const ROW = 'grid grid-cols-[44px_1fr_auto] items-center gap-1.5 border-b border-[var(--c-181818)] px-2.5 text-[11.5px] last:border-b-0'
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
    <div className="flex min-h-0 flex-1">
      <Canvas className={cn('erd flex-1', focus && 'lit')}>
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
            <Background variant={BackgroundVariant.Dots} gap={24} size={1} color="var(--c-222222)" />
            <MapBar>
              {level.grouped && (
                <>
                  <span className="inline-flex items-center gap-1">
                    <BarLink className={cn(!crumbs.length && 'font-semibold text-foreground')} onClick={() => setPath('')}>
                      All tables
                    </BarLink>
                    {crumbs.map((c, i) => (
                      <span key={i} className="inline-flex items-center gap-1">
                        <ChevronRight className="size-3 text-[var(--c-555555)]" aria-hidden="true" />
                        <BarLink className={cn(i === crumbs.length - 1 && 'font-semibold text-foreground')} onClick={() => setPath(crumbs.slice(0, i + 1).join('/'))}>
                          {c}
                        </BarLink>
                      </span>
                    ))}
                  </span>
                  <BarSep />
                </>
              )}
              <SearchBox placeholder="Find a table or column" value={q} onChange={setQ} onEnter={() => matches[0] && pick(matches[0])} />
              {needle && <span>{matches.length ? `${matches.length} ${matches.length === 1 ? 'table' : 'tables'} · Enter goes to the first` : 'No match'}</span>}
              <BarSep />
              <BarKey>
                <Flag kind="pk">PK</Flag> primary key
              </BarKey>
              <BarKey>
                <Flag kind="fk">FK</Flag> foreign key
              </BarKey>
            </MapBar>
            <MapControls
              tools={
                <>
                  {level.path && (
                    <MapTool onClick={() => setPath(parentOf(level.path))} aria-label="Up a level" title="Up a level">
                      <ArrowUp />
                    </MapTool>
                  )}
                  <MapTool onClick={() => void flow.fitView({ ...FIT, duration: 300 })} aria-label="Fit to screen" title="Fit to screen">
                    <Maximize />
                  </MapTool>
                </>
              }
              help={{
                title: 'The schema',
                items: ['Hover or select a table to light up its keys.', "A group's open button, or a double-click, opens it.", 'Hubs, the tables most others point at, sit on top.', 'Scroll to zoom; drag the background to move around.']
              }}
              hint={!level.grouped && tables.length > 25 ? `${tables.length} tables and no groups: ask Claude to group them by what they're for (group_schema), and this opens on the groups` : undefined}
            />
          </ReactFlow>
        )}
        {(!laid || laid.path !== level.path) && <Waiting />}
      </Canvas>
      {table && <TablePanel table={table} tables={tables} onPick={pick} />}
      {group && <GroupPanel group={group} lines={(laid?.lines ?? []).filter((l) => l.from === selected || l.to === selected)} onOpen={() => setPath(group.path)} onPick={pick} />}
    </div>
  )
}

function SearchBox({ placeholder, value, onChange, onEnter }: { placeholder: string; value: string; onChange: (v: string) => void; onEnter?: () => void }): JSX.Element {
  return (
    <span className="relative">
      <Search className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground" />
      <Input
        className="h-7 w-[220px] pl-7 text-xs"
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => (e.stopPropagation(), e.key === 'Enter' && onEnter?.())}
      />
    </span>
  )
}

// Buttons to the tables a group or table points at, or is pointed at by.
function Touches({ items }: { items: { key: string; label: string; onClick: () => void }[] }): JSX.Element {
  return (
    <div className="flex flex-wrap gap-1.5">
      {items.map((x) => (
        <button key={x.key} type="button" className="h-6 cursor-pointer rounded-full border border-[var(--c-333333)] bg-[var(--c-141414)] px-2.5 font-mono text-[11.5px] transition-colors outline-none hover:border-lime hover:text-lime focus-visible:border-lime" onClick={x.onClick}>
          {x.label}
        </button>
      ))}
    </div>
  )
}
const CODE_LIST = 'overflow-hidden rounded-lg border bg-[var(--c-0c0c0c)] font-mono text-xs [&>li]:border-b [&>li]:border-[var(--c-1c1c1c)] [&>li]:px-3 [&>li]:py-1.5 [&>li]:[overflow-wrap:anywhere] [&>li:last-child]:border-b-0'

function GroupPanel({ group: g, lines, onOpen, onPick }: { group: SchemaGroup; lines: ErdLine[]; onOpen: () => void; onPick: (name: string) => void }): JSX.Element {
  const name = (id: string): string => (id.startsWith('group:') ? id.slice(6).split('/').pop()! : id)
  return (
    <Pane className="w-[380px] flex-none">
      <PaneHead eyebrow="Selected · group" title={<PaneTitle>{g.name}</PaneTitle>}>
        <PaneSub className="font-mono">{g.path}</PaneSub>
      </PaneHead>
      <button
        type="button"
        className="group flex cursor-pointer items-center justify-between gap-2.5 rounded-lg border border-lime-dim/70 bg-[var(--c-12160a)] px-3 py-2.5 text-left transition-colors outline-none hover:border-lime focus-visible:ring-[3px] focus-visible:ring-ring/50"
        onClick={onOpen}
      >
        <span className="flex flex-col gap-0.5">
          <b className="text-[13px] font-semibold">Open {g.name}</b>
          <span className="text-[11px] text-muted-foreground">
            {g.tables.length} {g.tables.length === 1 ? 'table' : 'tables'}
            {g.groups ? ` · ${g.groups} ${g.groups === 1 ? 'group' : 'groups'}` : ''}
          </span>
        </span>
        <Maximize2 className="size-4 text-muted-foreground transition-colors group-hover:text-lime" />
      </button>
      {lines.length > 0 && (
        <PaneBlock title="Keys to and from the rest" meta={lines.length}>
          <div className="flex flex-col">
            {lines.map((l) => {
              const out = l.from === `group:${g.path}`
              const other = out ? l.to : l.from
              return (
                <details key={l.id} className="group/k border-b border-[var(--c-1e1e1e)] last:border-b-0">
                  <summary className="flex cursor-pointer list-none items-center gap-1.5 py-1.5 text-[12.5px] select-none hover:text-lime [&::-webkit-details-marker]:hidden">
                    <ChevronRight className="size-3.5 text-muted-foreground transition-transform group-open/k:rotate-90" />
                    <span className="text-muted-foreground">{out ? '→' : '←'}</span>
                    <b className="font-semibold">{name(other)}</b>
                    <span className="text-xs text-muted-foreground">
                      {other.startsWith('group:') ? '' : 'table · '}
                      {l.keys.length} {l.keys.length === 1 ? 'key' : 'keys'}
                    </span>
                  </summary>
                  <ul className={cn(CODE_LIST, 'mb-2 ml-5')}>
                    {l.keys.map((k) => (
                      <li key={k.column}>
                        {k.column} → {k.references}
                      </li>
                    ))}
                  </ul>
                </details>
              )
            })}
          </div>
        </PaneBlock>
      )}
      <PaneBlock title="Tables" meta={g.tables.length}>
        <Touches items={g.tables.map((t) => ({ key: t, label: t, onClick: () => onPick(t) }))} />
      </PaneBlock>
    </Pane>
  )
}

function TablePanel({ table: t, tables, onPick }: { table: Table; tables: Table[]; onPick: (name: string) => void }): JSX.Element {
  const referencedBy = tables.flatMap((o) => o.columns.filter((c) => c.references?.table === t.name).map((c) => ({ table: o.name, column: c.name })))
  return (
    <Pane className="w-[380px] flex-none">
      <PaneHead eyebrow="Selected · table" title={<PaneTitle className="font-mono text-xl">{t.name}</PaneTitle>}>
        {t.description && <PaneSub>{t.description}</PaneSub>}
      </PaneHead>
      <PaneBlock title="Columns" meta={t.columns.length}>
        <div className="flex flex-col">
          {t.columns.map((c) => (
            <div key={c.name} className="grid grid-cols-[44px_1fr_auto] items-baseline gap-x-1.5 gap-y-0.5 border-b border-[var(--c-1a1a1a)] py-1.5 text-[12.5px] last:border-b-0">
              <Flags c={c} />
              <b className="truncate font-mono font-semibold">{c.name}</b>
              <span className={TYPE}>{c.type}</span>
              {(c.nullable === false || c.default || c.references || c.description) && (
                <span className="col-[2/4] text-[11.5px] text-muted-foreground">
                  {[c.nullable === false && 'not null', c.default && `default ${c.default}`].filter(Boolean).join(' · ')}
                  {c.references && (
                    <>
                      {c.nullable === false || c.default ? ' · ' : ''}→{' '}
                      <button type="button" className="cursor-pointer font-mono text-text-2 underline-offset-4 outline-none hover:text-lime hover:underline focus-visible:text-lime" onClick={() => onPick(c.references!.table)}>
                        {c.references.table}.{c.references.column ?? 'id'}
                      </button>
                      {c.references.onDelete && ` (on delete ${c.references.onDelete})`}
                    </>
                  )}
                  {c.description && <span className="block text-muted-2">{c.description}</span>}
                </span>
              )}
            </div>
          ))}
        </div>
      </PaneBlock>
      {referencedBy.length > 0 && (
        <PaneBlock title="Referenced by" meta={referencedBy.length}>
          <Touches items={referencedBy.map((r) => ({ key: `${r.table}.${r.column}`, label: `${r.table}.${r.column}`, onClick: () => onPick(r.table) }))} />
        </PaneBlock>
      )}
      {(t.indexes?.length ?? 0) > 0 && (
        <PaneBlock title="Indexes" meta={t.indexes!.length}>
          <ul className={CODE_LIST}>
            {t.indexes!.map((x, i) => (
              <li key={i}>
                {x.unique ? 'unique ' : ''}
                {x.name ? `${x.name} ` : ''}({x.columns.join(', ')})
              </li>
            ))}
          </ul>
        </PaneBlock>
      )}
    </Pane>
  )
}

// ---- key-value / document: tables and the keys they share ----

type KvTableNodeT = Node<{ table: Collection; selected: boolean; match: boolean }, 'kvTable'>
const CAPTION = 'flex h-[18px] items-end px-2.5 pb-0.5 text-[9.5px] font-semibold tracking-[0.08em] text-muted-foreground uppercase'
const KROW = 'grid grid-cols-[30px_1fr_auto] items-center gap-1.5 border-b border-[var(--c-181818)] px-2.5 text-[11.5px] last:border-b-0'
function KvTableNode({ data }: NodeProps<KvTableNodeT>): JSX.Element {
  const c = data.table
  const attrs = c.attributes ?? []
  const keyRow = (tag: 'PK' | 'SK', k: KeyPart): JSX.Element => (
    <div className={KROW} style={{ height: ROW_H }}>
      <Flag kind={tag === 'PK' ? 'pk' : 'fk'}>{tag}</Flag>
      <span className="truncate font-mono font-semibold text-foreground">{k.name}</span>
      <span className={TYPE}>{k.type}</span>
    </div>
  )
  return (
    <div className={cn(BOX, data.selected && 'border-lime', data.match && 'shadow-[0_0_0_2px_var(--c-8ab4ff)]')} style={{ width: KV_TABLE_W }}>
      <Handle type="target" position={Position.Left} className={END} isConnectable={false} />
      <div className={HEAD} style={{ height: 34 }}>
        <b className="truncate text-lime">{c.name}</b>
        <Table2 className="size-3.5 shrink-0 text-muted-foreground" />
      </div>
      {c.partitionKey ? keyRow('PK', c.partitionKey) : <div className={KROW} style={{ height: ROW_H }} />}
      {c.sortKey && keyRow('SK', c.sortKey)}
      {c.ttl && (
        <div className={KROW} style={{ height: ROW_H }}>
          <Flag kind="uq">TTL</Flag>
          <span className="truncate font-mono text-text-2">{c.ttl}</span>
          <span />
        </div>
      )}
      {(c.indexes?.length ?? 0) > 0 && (
        <>
          <div className={CAPTION}>Indexes</div>
          {c.indexes!.map((x) => (
            <div key={x.name} className="grid grid-cols-[1fr_auto] items-center gap-2 border-b border-[var(--c-181818)] px-2.5 text-[11px]" style={{ height: ROW_H }}>
              <span className="truncate font-mono text-text-2">{x.name}</span>
              <span className="truncate font-mono text-[10.5px] text-muted-2">
                {x.partitionKey?.name}
                {x.sortKey ? ` / ${x.sortKey.name}` : ''}
              </span>
            </div>
          ))}
        </>
      )}
      {attrs.length > 0 && (
        <>
          <div className={CAPTION}>Attributes</div>
          {attrs.slice(0, ATTR_ROWS).map((a) => (
            <div key={a.name} className="grid grid-cols-[1fr_auto] items-center gap-2 border-b border-[var(--c-181818)] px-2.5 text-[11px]" style={{ height: ROW_H }}>
              <span className="truncate font-mono text-text-2">{a.name}</span>
              <span className={TYPE}>{a.type}</span>
            </div>
          ))}
          {attrs.length > ATTR_ROWS && (
            <div className="flex items-center px-2.5 text-[11px] text-muted-foreground" style={{ height: ROW_H }}>
              + {attrs.length - ATTR_ROWS} more
            </div>
          )}
        </>
      )}
    </div>
  )
}
type KvKeyNodeT = Node<{ shared: SharedKey; selected: boolean; match: boolean }, 'kvKey'>
function KvKeyNode({ data }: NodeProps<KvKeyNodeT>): JSX.Element {
  const k = data.shared
  const tables = new Set(k.uses.map((u) => u.table)).size
  return (
    <div
      className={cn(
        'flex cursor-pointer items-center gap-2.5 rounded-full border border-lime-dim/70 bg-[var(--c-141a0a)] px-3.5 transition-[opacity,border-color] hover:border-lime',
        data.selected && 'border-lime',
        data.match && 'shadow-[0_0_0_2px_var(--c-8ab4ff)]'
      )}
      style={{ width: KV_KEY_W, height: KV_KEY_H }}
    >
      <Handle type="source" position={Position.Right} className={END} isConnectable={false} />
      <KeyRound className="size-4 shrink-0 text-lime" />
      <span className="flex min-w-0 flex-col">
        <b className="truncate font-mono text-[12.5px] font-semibold">{k.name}</b>
        <span className="text-[10.5px] text-muted-foreground">{tables} tables</span>
      </span>
    </div>
  )
}
const kvNodeTypes = { kvTable: KvTableNode, kvKey: KvKeyNode }

function KeyValueMap({ collections, node }: { collections: Collection[]; node: string }): JSX.Element {
  const flow = useReactFlow()
  const [laid, setLaid] = useState<{ items: KvItem[]; lines: KvLine[]; keys: SharedKey[] } | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [hover, setHover] = useState<string | null>(null)
  const [q, setQ] = useState('')
  useEffect(() => {
    let live = true
    setSelected(null)
    layoutKv(collections).then(
      (r) => live && setLaid(r),
      (err) => console.error('Floodlight: key-value layout failed', err)
    )
    return () => {
      live = false
    }
  }, [collections])
  const needle = q.trim().toLowerCase()
  const matches = useMemo(
    () =>
      needle
        ? [
            ...collections.filter((c) => c.name.toLowerCase().includes(needle) || [c.partitionKey, c.sortKey, ...(c.attributes ?? [])].some((a) => a?.name.toLowerCase().includes(needle))).map((c) => c.name),
            ...(laid?.keys ?? []).filter((k) => k.name.toLowerCase().includes(needle)).map((k) => keyId(k.name))
          ]
        : [],
    [collections, laid, needle]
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
      (laid?.items ?? []).map((p): KvTableNodeT | KvKeyNodeT => {
        const base = { id: p.id, position: { x: p.x, y: p.y }, width: p.w, height: p.h, draggable: false, selectable: false }
        return p.key ? { ...base, type: 'kvKey', data: { shared: p.key, selected: p.id === selected, match: matches.includes(p.id) } } : { ...base, type: 'kvTable', data: { table: p.table!, selected: p.id === selected, match: matches.includes(p.id) } }
      }),
    [laid, selected, matches]
  )
  const edges: RFEdge[] = useMemo(
    () =>
      (laid?.lines ?? []).map((l): FlowEdgeT => {
        const on = !!focus && (l.from === focus || l.to === focus)
        const tone = l.use.role === 'PK' || l.use.role === 'SK' ? ('real' as const) : ('mocked' as const)
        return { id: l.id, source: l.from, target: l.to, type: 'flow', zIndex: on ? 1 : 0, data: { tone, straight: true, points: l.points, quiet: !!focus && !on, endLabel: 'RIGHT', label: on ? [{ text: roleLabel(l.use), tone }] : undefined } }
      }),
    [laid, focus]
  )
  const dim = focus ? `.kv.lit .react-flow__node { opacity: 0.25; } .kv.lit .react-flow__node:is(${[...near].map((id) => `[data-id="${CSS.escape(id)}"]`).join(',')}) { opacity: 1; }` : ''
  const pick = (id: string): void => {
    setSelected(id)
    void flow.fitView({ nodes: [{ id }], maxZoom: 1.1, duration: 300, padding: 0.4 })
  }
  const table = selected && !selected.startsWith('key:') ? collections.find((c) => c.name === selected) : undefined
  const shared = selected?.startsWith('key:') ? laid?.keys.find((k) => keyId(k.name) === selected) : undefined
  return (
    <div className="flex min-h-0 flex-1">
      <Canvas className={cn('kv flex-1', focus && 'lit')}>
        {dim && <style>{dim}</style>}
        {laid && (
          <ReactFlow
            key={`${node}:${collections.length}`}
            fitView
            fitViewOptions={FIT}
            nodes={nodes}
            edges={edges}
            nodeTypes={kvNodeTypes}
            edgeTypes={edgeTypes}
            nodesDraggable={false}
            nodesConnectable={false}
            elementsSelectable={false}
            zoomOnDoubleClick={false}
            minZoom={0.05}
            maxZoom={2}
            proOptions={{ hideAttribution: true }}
            onNodeClick={(_, n) => setSelected(n.id)}
            onNodeMouseEnter={(_, n) => setHover(n.id)}
            onNodeMouseLeave={(_, n) => setHover((h) => (h === n.id ? null : h))}
            onPaneClick={() => setSelected(null)}
          >
            <Background variant={BackgroundVariant.Dots} gap={24} size={1} color="var(--c-222222)" />
            <MapBar>
              <SearchBox placeholder="Find a table, key or attribute" value={q} onChange={setQ} onEnter={() => matches[0] && pick(matches[0])} />
              {needle && <span>{matches.length || 'No match'}</span>}
              <BarSep />
              <BarKey>
                <Flag kind="pk">PK</Flag> partition
              </BarKey>
              <BarKey>
                <Flag kind="fk">SK</Flag> sort
              </BarKey>
              <BarSep />
              <KeyLine tone="real">table key</KeyLine>
              <KeyLine tone="mocked">index or attribute</KeyLine>
            </MapBar>
            <MapControls
              tools={
                <MapTool onClick={() => void flow.fitView({ ...FIT, duration: 300 })} aria-label="Fit to screen" title="Fit to screen">
                  <Maximize />
                </MapTool>
              }
              help={{ title: 'Tables and their keys', items: ['On the left, the keys two or more tables share; a line to each table that uses one.', 'Hover or select a key or table to light up its lines.'] }}
            />
          </ReactFlow>
        )}
        {!laid && <Waiting />}
      </Canvas>
      {table && <KvTablePanel table={table} keys={laid?.keys ?? []} onPick={pick} />}
      {shared && <KvKeyPanel shared={shared} onPick={pick} />}
    </div>
  )
}

function KvTablePanel({ table: c, keys, onPick }: { table: Collection; keys: SharedKey[]; onPick: (id: string) => void }): JSX.Element {
  const mine = keys.filter((k) => k.uses.some((u) => u.table === c.name))
  const line = (tag: string, k?: KeyPart): JSX.Element | null =>
    k ? (
      <div className="grid grid-cols-[34px_1fr_auto] items-baseline gap-1.5 border-b border-[var(--c-1a1a1a)] py-1.5 text-[12.5px] last:border-b-0">
        <Flag kind={tag === 'PK' ? 'pk' : 'fk'}>{tag}</Flag>
        <b className="truncate font-mono font-semibold">{k.name}</b>
        <span className={TYPE}>{k.type}</span>
      </div>
    ) : null
  return (
    <Pane className="w-[380px] flex-none">
      <PaneHead eyebrow="Selected · table" title={<PaneTitle className="font-mono text-xl">{c.name}</PaneTitle>}>
        {c.description && <PaneSub>{c.description}</PaneSub>}
      </PaneHead>
      <PaneBlock title="Key">
        <div className="flex flex-col">
          {line('PK', c.partitionKey)}
          {line('SK', c.sortKey)}
          {c.ttl && (
            <div className="grid grid-cols-[34px_1fr] items-baseline gap-1.5 py-1.5 text-[12.5px]">
              <Flag kind="uq">TTL</Flag>
              <span className="font-mono">{c.ttl}</span>
            </div>
          )}
        </div>
      </PaneBlock>
      {(c.indexes?.length ?? 0) > 0 && (
        <PaneBlock title="Indexes" meta={c.indexes!.length}>
          <ul className={CODE_LIST}>
            {c.indexes!.map((x) => (
              <li key={x.name}>
                {x.name} ({[x.partitionKey?.name, x.sortKey?.name].filter(Boolean).join(', ')}){x.projection ? ` · ${x.projection}` : ''}
              </li>
            ))}
          </ul>
        </PaneBlock>
      )}
      {mine.length > 0 && (
        <PaneBlock title="Shares keys with" meta={mine.length}>
          <Touches items={mine.map((k) => ({ key: k.name, label: `${k.name} · ${[...new Set(k.uses.map((u) => u.table))].filter((t) => t !== c.name).join(', ')}`, onClick: () => onPick(keyId(k.name)) }))} />
        </PaneBlock>
      )}
      {(c.attributes?.length ?? 0) > 0 && (
        <PaneBlock title="Attributes" meta={c.attributes!.length}>
          <ul className={CODE_LIST}>
            {c.attributes!.map((a) => (
              <li key={a.name} title={a.description}>
                {a.name}
                {a.type ? ` · ${a.type}` : ''}
              </li>
            ))}
          </ul>
        </PaneBlock>
      )}
      {c.notes && (
        <PaneBlock title="Notes">
          <p className="text-[12.5px] leading-relaxed text-text-2">{c.notes}</p>
        </PaneBlock>
      )}
    </Pane>
  )
}

function KvKeyPanel({ shared: k, onPick }: { shared: SharedKey; onPick: (id: string) => void }): JSX.Element {
  return (
    <Pane className="w-[380px] flex-none">
      <PaneHead eyebrow="Selected · shared key" title={<PaneTitle className="font-mono text-xl">{k.name}</PaneTitle>} />
      <PaneBlock title="Used by" meta={new Set(k.uses.map((u) => u.table)).size}>
        <Touches items={k.uses.map((u, i) => ({ key: `${u.table}${i}`, label: `${u.table} · ${roleLabel(u)}`, onClick: () => onPick(u.table) }))} />
      </PaneBlock>
    </Pane>
  )
}
