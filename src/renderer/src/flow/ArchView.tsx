import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Background, BackgroundVariant, ReactFlow, useReactFlow, useUpdateNodeInternals, type Edge as RFEdge, type Node } from '@xyflow/react'
import type { Edge, LinkTiming, NodeCategory, NodeRole, Pipeline, ProjectConfig, Snapshot, Surface } from '../../../shared/types'
import { LINK_KINDS, categoryOf, timingOf } from '../../../shared/types'
import { platformOf } from '../../../shared/map'
import { groupLinks, nodeHeight, place, plan, type ArchItem, type ArchLine, type CollapseBy, type Direction } from './arch'
import { archNodeTypes, type ArchCtx } from './archNodes'
import { edgeTypes, type FlowEdgeT } from './nodes'
import { Maximize, Workflow } from 'lucide-react'
import { cn } from '@/lib/utils'
import { BarIcon, BarPick, BarSep, Canvas, KeyLine, LensPick, MapBar, MapControls, MapTool, Waiting } from './chrome'
import type { MapLens } from '../extensions/types'
import { viewsFor } from '../extensions'

interface Props {
  snapshot: Snapshot
  project: ProjectConfig
  links: Edge[] // the lines to lay out (hidden ones left out)
  selected: string | null
  onSelect: (id: string | null) => void
  onFocus: (id: string) => void // open a node's own map
  pipelines?: Pipeline[] // the CI/CD view: the workflows, first, with lines to the nodes they touch
  pickedLinks?: { from: string; to: string }[] | null // links picked by clicking a line: their pane is open
  onPickLinks?: (links: { from: string; to: string }[]) => void
  schemaNodes?: Set<string> // nodes with a schema, which open to it
  lens: MapLens // what the nodes' badges show
  lenses: MapLens[]
  onLens: (id: string) => void
  envPick?: ReactNode // the environment stack, first in the bar
}

// A link's timing, as a mark on its label.
const TIMING_MARK: Record<LinkTiming, string> = { realtime: '⚡', async: '⇢', batch: '⏱' }

// Room for the bar at the top and the controls at the bottom left.
const FIT = { padding: { top: '64px', left: '32px', right: '32px', bottom: '72px' }, maxZoom: 1.4 } as const
const stored = <T extends string>(key: string, ok: readonly T[], fallback: T): T => {
  const v = localStorage.getItem(key) as T | null
  return v && ok.includes(v) ? v : fallback
}

// The flow view, the main map: laid out from its links by ELK, nodes collapsed by provider or type.
export const PIPELINE_KINDS: Record<Pipeline['kind'], string> = { deploy: 'Deploys', checks: 'Checks', manual: 'Manual & scheduled' }
const shipsTo = (p: Pipeline): string[] => p.deploys.filter((d) => !d.endsWith('preview'))

// A workflow, as a node in the CI/CD view (pinned to the first column).
function pipelineNode(p: Pipeline): Surface {
  const ships = shipsTo(p)
  return {
    id: p.id,
    name: p.name,
    layer: 'tooling',
    tech: { type: PIPELINE_KINDS[p.kind], stack: ['GitHub Actions'] },
    blurb: ships.length ? `Deploys · ${ships.join(', ')}` : p.everything ? 'Checks · every change' : p.deploys.length ? `Checks · ${p.deploys.join(', ')}` : PIPELINE_KINDS[p.kind]
  }
}

export default function ArchView({ snapshot, project, links: archLinks, selected, onSelect, onFocus, pipelines, pickedLinks, onPickLinks, schemaNodes, lens, lenses, onLens, envPick }: Props): JSX.Element {
  const cicd = !!pipelines
  // A row on each node for every extension that ran, unless the map is shown plain. Not in CI/CD.
  const slots = useMemo(() => (cicd || lens.id === 'plain' ? [] : viewsFor(snapshot).filter((v) => v.slot)), [cicd, lens.id, snapshot])
  const flow = useReactFlow()
  const [dir, setDir] = useState<Direction>(() => stored('floodlight.flow.dir', ['RIGHT', 'DOWN'] as const, 'RIGHT'))
  const [by, setBy] = useState<CollapseBy>(() => stored('floodlight.flow.collapse', ['platform', 'type', 'deployment', 'none'] as const, 'platform'))
  const [open, setOpen] = useState<Set<string>>(new Set())
  // Links: grouped by the kind of node at their other end (the broad view, and fewer lines to draw), or
  // all of them. openLinks: groups opened one by one.
  const [linksMode, setLinksMode] = useState<'grouped' | 'all'>(() => stored('floodlight.flow.links', ['grouped', 'all'] as const, 'grouped'))
  const [openLinks, setOpenLinks] = useState<Set<string>>(new Set())
  const pickLinks = (m: 'grouped' | 'all'): void => (setLinksMode(m), setOpenLinks(new Set()), localStorage.setItem('floodlight.flow.links', m))
  // The flow shows the product. Integrations (services it connects to for its customers) and code and
  // tooling (libraries, test suites, scripts, which link to everything) come in when asked for.
  // (CI/CD keeps its own setting, shown by default: the packages are much of what gets published.)
  const codeKey = cicd ? 'floodlight.cicd.code' : 'floodlight.flow.code'
  const [code, setCode] = useState(() => (localStorage.getItem(codeKey) ?? (cicd ? 'shown' : 'hidden')) === 'shown')
  useEffect(() => setCode((localStorage.getItem(codeKey) ?? (cicd ? 'shown' : 'hidden')) === 'shown'), [codeKey, cicd])
  const [integrations, setIntegrations] = useState(() => localStorage.getItem('floodlight.flow.integrations') === 'shown')
  const pickCode = (on: boolean): void => (setCode(on), localStorage.setItem(codeKey, on ? 'shown' : 'hidden'))
  useEffect(() => localStorage.setItem('floodlight.flow.integrations', integrations ? 'shown' : 'hidden'), [integrations])
  const [hover, setHover] = useState<string | null>(null)
  const [laid, setLaid] = useState<{ items: ArchItem[]; lines: ArchLine[] } | null>(null)
  useEffect(() => localStorage.setItem('floodlight.flow.dir', dir), [dir])
  useEffect(() => {
    localStorage.setItem('floodlight.flow.collapse', by)
    setOpen(new Set())
    setOpenLinks(new Set())
  }, [by])

  const roles = useMemo(() => {
    const r = new Map(project.sections.flatMap((c) => (c.role ? [[c.id, c.role] as [string, NodeRole]] : [])))
    for (const p of pipelines ?? []) r.set(p.id, 'entry')
    return r
  }, [project.sections, pipelines])
  const category = useMemo(() => {
    const config = new Map(project.sections.map((c) => [c.id, c]))
    return (x: Snapshot['surfaces'][number]): NodeCategory => categoryOf({ layer: x.layer, category: config.get(x.id)?.category })
  }, [project.sections])
  const shown = useMemo(() => snapshot.surfaces.filter((x) => ({ product: true, integration: integrations, code })[category(x)]), [snapshot.surfaces, category, code, integrations])
  // The CI/CD view: the workflows, and lines from each to the nodes it touches (solid when it deploys).
  // (Nodes no workflow touches are left out of CI/CD.)
  const touched = useMemo(() => new Set((pipelines ?? []).flatMap((p) => p.touches)), [pipelines])
  const surfaces = useMemo(() => (pipelines ? [...pipelines.map(pipelineNode), ...shown.filter((x) => touched.has(x.id))] : shown), [pipelines, shown, touched])
  const untouched = pipelines ? shown.filter((x) => !touched.has(x.id)).length : 0
  const links = useMemo(
    () => (pipelines ? pipelines.flatMap((p) => p.touches.map((to) => ({ from: p.id, to, mocked: !shipsTo(p).length }))) : archLinks),
    [pipelines, archLinks]
  )
  const pipelineOf = useMemo(() => new Map((pipelines ?? []).map((p) => [p.id, p])), [pipelines])
  const count = (c: NodeCategory): number => snapshot.surfaces.filter((x) => category(x) === c).length
  // By deployment: each node's deployments, by name (the group's label).
  const deploymentsOf = useMemo(() => {
    const names = new Map((project.deployments ?? []).map((d) => [d.id, d.name]))
    const of = new Map(project.sections.map((c) => [c.id, (c.deployments ?? []).flatMap((id) => names.get(id) ?? [])]))
    return (id: string): string[] => of.get(id) ?? []
  }, [project.deployments, project.sections])
  const p0 = useMemo(() => plan(surfaces, links, by, open, deploymentsOf), [surfaces, links, by, open, deploymentsOf])
  const grouping = !cicd && linksMode === 'grouped'
  const p = useMemo(() => (grouping ? groupLinks(p0, openLinks) : p0), [p0, grouping, openLinks])
  useEffect(() => {
    let live = true
    place(p, roles, dir, {}, nodeHeight(slots.length)).then((r) => live && setLaid(r), (err) => console.error('Floodlight: flow layout failed', err))
    return () => {
      live = false
    }
  }, [p, roles, dir, slots.length])
  // Two layouts in quick succession (a change, then its read a few ms later, as when the code isn't on
  // this device) can leave React Flow without its nodes' handles measured, and it then draws no lines.
  // Measure them again once each new layout is on screen.
  const updateInternals = useUpdateNodeInternals()
  useEffect(() => {
    if (!laid) return
    const raf = requestAnimationFrame(() => updateInternals(laid.items.map((i) => i.id)))
    return () => cancelAnimationFrame(raf)
  }, [laid, updateInternals])
  // Fit when the layout's shape changes (not on every hover).
  // (After React Flow has measured the new nodes, hence the short wait.)
  const shape = laid ? `${cicd}|${dir}|${by}|${code}|${integrations}|${[...open].join(',')}|${laid.items.length}` : ''
  useEffect(() => {
    if (!shape) return
    const t = setTimeout(() => void flow.fitView({ ...FIT, duration: 250 }), 80)
    return () => clearTimeout(t)
  }, [shape]) // eslint-disable-line react-hooks/exhaustive-deps

  // a key that's a provider or a type, not a deployment's name
  const platformKey = (key: string): boolean => !!platformOf([key]) || surfaces.some((x) => x.tech?.type === key)
  const ctx: ArchCtx = useMemo(
    () => ({
      dir,
      selected,
      slots,
      canOpen: (id) => (snapshot.children?.[id]?.length ?? 0) > 0 || !!schemaNodes?.has(id),
      onOpenGroup: (key) => setOpen((o) => new Set([...o, key])),
      onCloseBox: (key) => setOpen((o) => new Set([...o].filter((k) => k !== key))),
      onOpenLinks: (id) => setOpenLinks((o) => new Set([...o, id])),
      // a deployment's group (by deployment, or inside a provider's box): its host's logo
      groupIcon: (key) => {
        const d = by === 'platform' || by === 'type' || by === 'deployment' ? project.deployments?.find((x) => x.name === key) : undefined
        return d && (by === 'deployment' || !platformKey(key)) ? { stack: d.host ? [d.host] : [] } : undefined
      }
    }),
    [dir, selected, slots, snapshot.children, schemaNodes, by, project.deployments, surfaces]
  )

  const nodes: Node[] = useMemo(
    () =>
      (laid?.items ?? []).map((i): Node => {
        const base = { id: i.id, position: { x: i.x, y: i.y }, ...(i.parent ? { parentId: i.parent } : {}), draggable: false, selectable: false }
        if (i.kind === 'box' || i.kind === 'loose')
          return { ...base, type: 'archBox', width: i.w, height: i.h, zIndex: 0, data: { key: i.key ?? '', openKey: i.openKey, label: i.kind === 'loose' ? (cicd ? 'Not tied to one node: every change, or none on the map' : 'Not linked yet') : `${i.key} · ${i.members?.length}`, ctx, loose: i.kind === 'loose' } }
        if (i.kind === 'links') return { ...base, type: 'archLinks', width: i.w, height: i.h, zIndex: 2, data: { id: i.id, key: i.key, members: i.members, ctx } }
        if (i.kind === 'group') return { ...base, type: 'archGroup', width: i.w, height: i.h, zIndex: 2, data: { key: i.key, openKey: i.openKey, members: i.members, ctx } }
        return { ...base, type: 'archNode', width: i.w, height: i.h, zIndex: 2, data: { surface: i.surface, ctx } }
      }),
    [laid, ctx, cicd]
  )

  // What's in focus: the hovered or selected node (or the group it's collapsed into), and its neighbours.
  // (A selected node that's hidden here, an integration say, lights nothing.)
  // (A collapsed group is its own id.)
  // Lines picked by a click: the ones standing for a picked link. While there are some, only they light up.
  const picked = useMemo(() => {
    const want = new Set((pickedLinks ?? []).map((l) => `${l.from}>${l.to}`))
    return new Set((laid?.lines ?? []).filter((l) => l.links.some((k) => want.has(`${k.from}>${k.to}`))).map((l) => l.id))
  }, [pickedLinks, laid])
  const edgeOf = useMemo(() => new Map(archLinks.map((e) => [`${e.from}>${e.to}`, e])), [archLinks])
  const lit0 = useMemo(() => new Set([selected, hover].flatMap((id) => (!id ? [] : p.rep.has(id) ? [p.rep.get(id)!] : (id.startsWith('group:') || id.startsWith('lg:')) && p.items.some((i) => i.id === id) ? [id] : []))), [selected, hover, p.rep, p.items])
  const lit = useMemo(() => (picked.size ? new Set((laid?.lines ?? []).filter((l) => picked.has(l.id)).flatMap((l) => [l.from, l.to])) : lit0), [picked, laid, lit0])
  const bright = useMemo(() => {
    const b = new Set(lit)
    // A workflow that runs on every change touches everything.
    if ([...lit].some((id) => pipelineOf.get(id)?.everything)) for (const i of laid?.items ?? []) b.add(i.id)
    for (const l of laid?.lines ?? []) {
      // a line from an open box stands for its nodes' links: lit by the node whose link it carries
      if (lit.has(l.from) || l.links.some((k) => lit.has(k.from))) b.add(l.to)
      if (lit.has(l.to) || l.links.some((k) => lit.has(k.to))) b.add(l.from)
    }
    return b
  }, [lit, laid, pipelineOf])
  const edges: RFEdge[] = useMemo(
    () =>
      (laid?.lines ?? []).flatMap((l): FlowEdgeT[] => {
        const on = picked.size ? picked.has(l.id) : lit.has(l.from) || lit.has(l.to) || l.links.some((k) => lit.has(k.from) || lit.has(k.to))
        // a link group's own lines to its ends: only while it, or a node at either end, is in focus
        if (l.fan && !on) return []
        const toGroup = l.from.startsWith('lg:') || l.to.startsWith('lg:')
        const tone = l.mocked ? ('mocked' as const) : ('real' as const)
        const p = pipelineOf.get(l.from)
        // A single link's label carries its timing: ⚡ real time, ⇢ async, ⏱ batch.
        const one = l.count === 1 ? edgeOf.get(`${l.links[0].from}>${l.links[0].to}`) : undefined
        const t = one ? timingOf(one).timing : undefined
        const own = one ? [t && TIMING_MARK[t], l.label ?? LINK_KINDS.find((k) => k.id === one.kind)?.label].filter(Boolean).join(' ') || undefined : undefined
        const text = cicd ? (l.count > 1 ? `${l.count} nodes` : p ? shipsTo(p).join(', ') || undefined : undefined) : toGroup && !l.fan ? undefined : l.count > 1 ? `${l.count} links` : own
        return [{
          id: l.id,
          source: l.from,
          target: l.to,
          type: 'flow',
          zIndex: on ? 1 : 0,
          data: { tone, straight: true, points: l.points, quiet: !on, picked: picked.has(l.id), endLabel: dir, label: on && text ? [{ text, tone }] : undefined }
        }]
      }),
    [laid, lit, dir, cicd, pipelineOf, picked, edgeOf]
  )
  const dimCss = useMemo(() => {
    if (!lit.size) return ''
    const ids = [...bright].map((id) => `[data-id="${CSS.escape(id)}"]`).join(',')
    return `.arch.lit :is(.react-flow__node-archNode, .react-flow__node-archGroup, .react-flow__node-archLinks) { opacity: 0.3; } .arch.lit :is(.react-flow__node-archNode, .react-flow__node-archGroup, .react-flow__node-archLinks):is(${ids}) { opacity: 1; }`
  }, [lit, bright])

  return (
    <Canvas className={cn('arch', lit.size && 'lit')}>
      {dimCss && <style>{dimCss}</style>}
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={archNodeTypes}
        edgeTypes={edgeTypes}
        nodesDraggable={false}
        nodesConnectable={false}
        elementsSelectable={false}
        minZoom={0.1}
        maxZoom={2}
        proOptions={{ hideAttribution: true }}
        onNodeClick={(_, n) => (n.type === 'archNode' || n.type === 'archGroup' ? onSelect(n.id) : n.type === 'archBox' && n.id.startsWith('box:') && (by === 'deployment' || n.id.includes('/')) && onSelect(`group:${n.id.slice(4)}`))}
        onNodeDoubleClick={(_, n) => n.type === 'archNode' && ctx.canOpen(n.id) && onFocus(n.id)}
        onNodeMouseEnter={(_, n) => (n.type === 'archNode' || n.type === 'archGroup' || n.type === 'archLinks') && setHover(n.id)}
        onNodeMouseLeave={(_, n) => setHover((h) => (h === n.id ? null : h))}
        onPaneClick={() => onSelect(null)}
        onEdgeClick={(_, e) => {
          const l = laid?.lines.find((x) => x.id === e.id)
          if (!l) return
          if (cicd) onSelect(l.from) // a workflow's line: the workflow
          else onPickLinks?.(l.links)
        }}
      >
        <Background variant={BackgroundVariant.Dots} gap={24} size={1} color="var(--c-222222)" />
        <MapBar>
          {envPick && (
            <>
              {envPick}
              <BarSep />
            </>
          )}
          <BarIcon
            onClick={() => setDir((d) => (d === 'RIGHT' ? 'DOWN' : 'RIGHT'))}
            title={dir === 'RIGHT' ? 'Flowing left to right: click for top to bottom' : 'Flowing top to bottom: click for left to right'}
            aria-label={dir === 'RIGHT' ? 'Flow left to right (switch to top to bottom)' : 'Flow top to bottom (switch to left to right)'}
          >
            {dir === 'RIGHT' ? <Workflow className="-rotate-90" /> : <Workflow />}
          </BarIcon>
          <BarSep />
          <BarPick
            label="Collapse"
            display={by === 'platform' ? 'Providers' : by === 'type' ? 'Types' : by === 'deployment' ? 'Deployments' : 'Nothing'}
            value={by}
            onChange={setBy}
            options={[
              { value: 'platform', label: 'Providers (AWS, Cloudflare, Vercel)' },
              { value: 'type', label: 'Types (Functions, Database…)' },
              { value: 'deployment', label: 'Deployments (each Vercel project, stack…)' },
              { value: 'none', label: 'Nothing' }
            ]}
          />
          {!cicd && (
            <>
              <BarSep />
              <BarPick
                label="Links"
                title="Grouped: a node's links to several nodes of one kind (its databases, the outside services it calls) are one line to a chip; open a chip for its links one by one"
                display={linksMode === 'all' ? 'All' : openLinks.size ? `Grouped (${openLinks.size} open)` : 'Grouped'}
                value={linksMode === 'grouped' && openLinks.size ? 'regroup' : linksMode}
                onChange={(v) => v !== 'regroup' && pickLinks(v === 'all' ? 'all' : 'grouped')}
                options={[
                  { value: 'grouped', label: openLinks.size ? 'Grouped by kind (close the opened ones)' : 'Grouped by kind' },
                  ...(linksMode === 'grouped' && openLinks.size ? [{ value: 'regroup', label: 'Grouped (keep the opened ones open)' }] : []),
                  { value: 'all', label: 'All, one by one' }
                ]}
              />
            </>
          )}
          <BarSep />
          <BarPick
            label="Integrations"
            title="Third-party services the product connects to for its customers (set a node's classification in its pane)"
            display={integrations ? 'Shown' : `Hidden (${count('integration')})`}
            value={integrations ? 'shown' : 'hidden'}
            onChange={(v) => setIntegrations(v === 'shown')}
            options={[
              { value: 'hidden', label: 'Hidden' },
              { value: 'shown', label: 'Shown' }
            ]}
          />
          <BarSep />
          <BarPick
            label="Code & tooling"
            title="Shared libraries, test suites and scripts: part of the code, not the running system"
            display={code ? 'Shown' : `Hidden (${count('code')})`}
            value={code ? 'shown' : 'hidden'}
            onChange={(v) => pickCode(v === 'shown')}
            options={[
              { value: 'hidden', label: 'Hidden' },
              { value: 'shown', label: 'Shown' }
            ]}
          />
          {!cicd && (
            <>
              <BarSep />
              <LensPick lens={lens} lenses={lenses} onLens={onLens} />
            </>
          )}
          <BarSep />
          <KeyLine tone="real">{cicd ? 'deploys' : 'real'}</KeyLine>
          <KeyLine tone="mocked">{cicd ? 'runs checks' : 'mocked'}</KeyLine>
        </MapBar>
        <MapControls
          tools={
            <MapTool onClick={() => void flow.fitView({ ...FIT, duration: 300 })} aria-label="Fit to screen" title="Fit to screen">
              <Maximize />
            </MapTool>
          }
          help={
            cicd
              ? { title: 'The CI/CD map', items: ['Select a workflow or a node to light up what connects them.', 'Scroll to zoom; drag the background to move around.'] }
              : {
                  title: 'The flow map',
                  items: ['Hover or select a node to light up its links.', "A group's open button opens it into its nodes; the button on the box closes it again.", 'Double-click a node to open its own map.', 'Collapse, in the bar above, groups nodes by provider, type or deployment.', "Links are grouped by the kind of node at their other end (Data · 4): hover a group, or a node, to see where they go; its open button shows them one by one. Links, in the bar, switches to all of them.", 'Scroll to zoom; drag the background to move around.']
                }
          }
          hint={cicd ? `${pipelines.length} workflows${untouched ? ` · ${untouched} untouched nodes left out` : ''}` : undefined}
        />
      </ReactFlow>
      {!laid && <Waiting />}
    </Canvas>
  )
}
