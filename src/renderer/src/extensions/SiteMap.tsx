import { useEffect, useMemo, useState } from 'react'
import { Background, BackgroundVariant, Handle, Position, ReactFlow, ReactFlowProvider, useReactFlow, type Edge, type Node, type NodeProps } from '@xyflow/react'
import { ExternalLink, Folder, Lock, Maximize, Minus, Plus, TestTube2 } from 'lucide-react'
import type { Page, Shot } from '../../../shared/extensions'
import { Canvas, MapControls, MapTool } from '../flow/chrome'
import { cn } from '@/lib/utils'
import { layoutSite, siteTree, visibleTree, type SiteNode } from './siteTree'
import { PageThumb, hrefOf } from './pages'

// A web app's pages as a map: the homepage on top, each level of its paths below, three levels deep to
// start with. A page is a card with its picture (its screenshot, or a drawing of one); an API route a small
// card with its methods; a folder of routes just its name. "+N below" opens what's under a card.

const W = 200
const H = { page: 172, api: 60, folder: 42 }
const LEVELS = 3

interface Ctx {
  base?: string
  shotOf: (p: Page) => Shot | undefined
  hidden: Map<string, number>
  opened: Set<string>
  toggle: (path: string) => void
  picked: string | null
}
type SiteNodeT = Node<{ n: SiteNode; ctx: Ctx }, 'site'>

const Ends = (): JSX.Element => (
  <>
    <Handle type="target" position={Position.Top} className="arch-end" isConnectable={false} />
    <Handle type="source" position={Position.Bottom} className="arch-end" isConnectable={false} />
  </>
)

// Open or close what's below a card.
function Below({ n, ctx }: { n: SiteNode; ctx: Ctx }): JSX.Element | null {
  const folded = ctx.hidden.get(n.path)
  if (folded === undefined && !ctx.opened.has(n.path)) return null
  return (
    <button
      type="button"
      className="nodrag flex h-5 shrink-0 cursor-pointer items-center gap-0.5 rounded-full border border-[var(--c-4f6020)] px-1.5 text-[10px] font-semibold text-lime hover:border-lime"
      onClick={(e) => (e.stopPropagation(), ctx.toggle(n.path))}
      title={folded !== undefined ? `Show the ${folded} routes below it` : 'Fold what is below it'}
    >
      {folded !== undefined ? (
        <>
          <Plus className="size-2.5" />
          {folded}
        </>
      ) : (
        <Minus className="size-2.5" />
      )}
    </button>
  )
}

function SiteCard({ data }: NodeProps<SiteNodeT>): JSX.Element {
  const { n, ctx } = data
  const p = n.page
  if (p) {
    const href = hrefOf(p, ctx.base)
    return (
      <div className={cn('group flex size-full cursor-pointer flex-col overflow-hidden rounded-lg border bg-[var(--c-111111)] shadow-[0_6px_20px_rgba(0,0,0,0.35)] transition-colors hover:border-[var(--c-3a3a37)]', ctx.picked === `page ${p.route}` && 'border-lime shadow-[0_0_0_1px_var(--lime),0_6px_20px_rgba(0,0,0,0.35)] hover:border-lime')}>
        <Ends />
        <div className="h-[125px] shrink-0 border-b">
          <PageThumb page={p} shot={ctx.shotOf(p)} />
        </div>
        <div className="flex min-h-0 flex-1 items-center gap-1.5 px-2.5">
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="truncate text-[12px] font-semibold" title={p.route}>
              {n.depth === 0 ? 'Home' : n.label}
            </span>
            <span className="flex items-center gap-1 truncate font-mono text-[10px] text-muted-foreground">
              {p.route}
              {(p.specs?.length ?? 0) > 0 && (
                <span className="inline-flex items-center gap-0.5 font-sans text-lime" title={p.specs!.join('\n')}>
                  <TestTube2 className="size-2.5" />
                  {p.specs!.length}
                </span>
              )}
            </span>
          </span>
          {href && (
            <a href={href} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} className="nodrag text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 hover:text-lime" title={`Open ${href}`}>
              <ExternalLink className="size-3.5" />
            </a>
          )}
          <Below n={n} ctx={ctx} />
        </div>
      </div>
    )
  }
  if (n.api) {
    const a = n.api
    return (
      <div className={cn('flex size-full cursor-pointer flex-col justify-center gap-1 rounded-lg border bg-[var(--c-111111)] px-2.5 hover:border-[var(--c-3a3a37)]', ctx.picked === `api ${a.route}` && 'border-lime hover:border-lime')}>
        <Ends />
        <span className="flex items-center gap-1">
          {(a.methods ?? ['ANY']).map((m) => (
            <span key={m} className={cn('rounded-sm border px-1 font-mono text-[9px] leading-[14px]', m === 'GET' ? 'border-lime-dim text-lime' : m === 'DELETE' ? 'border-bad/50 text-bad' : 'text-foreground')}>
              {m}
            </span>
          ))}
          {a.protected && <Lock className="size-3 text-muted-foreground" aria-label="Behind sign-in" />}
          <span className="ml-auto">
            <Below n={n} ctx={ctx} />
          </span>
        </span>
        <span className="truncate font-mono text-[11px]" title={a.route}>
          {n.label}
        </span>
      </div>
    )
  }
  return (
    <div className="flex size-full items-center gap-2 rounded-lg border border-dashed border-[var(--c-333333)] bg-[var(--c-0d0d0d)] px-2.5">
      <Ends />
      <Folder className="size-3.5 shrink-0 text-muted-foreground" />
      <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-muted-foreground" title={n.path}>
        {n.depth === 0 ? n.label : `${n.label}/`}
      </span>
      <Below n={n} ctx={ctx} />
    </div>
  )
}
const heightOf = (n: SiteNode): number => (n.page ? H.page : n.api ? H.api : H.folder)

function Frame({ data }: NodeProps<Node<{ count: number; path: string }, 'frame'>>): JSX.Element {
  return (
    <div className="pointer-events-none size-full rounded-xl border border-[var(--c-222222)] bg-[var(--c-0d0d0d)]/60">
      <Handle type="target" position={Position.Top} className="arch-end" isConnectable={false} />
      <span className="block px-4 pt-2 text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">
        {data.count} under {data.path === '/' ? 'the homepage' : data.path}
      </span>
    </div>
  )
}
const nodeTypes = { site: SiteCard, frame: Frame }
const sizeOf = (n: SiteNode): { w: number; h: number } => ({ w: W, h: heightOf(n) })

function SiteMapInner({ pages, base, shotOf, rootName, picked, onPick }: Props): JSX.Element {
  const flow = useReactFlow()
  const tree = useMemo(() => siteTree(pages, rootName), [pages, rootName])
  const [opened, setOpened] = useState<Set<string>>(new Set())
  const shown = useMemo(() => visibleTree(tree, LEVELS, opened), [tree, opened])
  const laid = useMemo(() => layoutSite(tree, new Set(shown.nodes.map((n) => n.path)), sizeOf), [tree, shown])
  // The first look: the whole map if it's readable that small, else the top of it (the homepage and the
  // level under it) at a size to read.
  const [first, setFirst] = useState(true)
  useEffect(() => {
    if (!first) return
    setFirst(false)
    requestAnimationFrame(() => {
      void flow.fitView({ padding: 0.08, maxZoom: 1 }).then(() => {
        const vp = flow.getViewport()
        if (vp.zoom >= 0.5) return
        const root = laid.at.get('/')!
        const el = document.querySelector('.site-map')?.getBoundingClientRect()
        const zoom = 0.55
        void flow.setViewport({ zoom, x: (el?.width ?? 1000) / 2 - (root.x + W / 2) * zoom, y: 32 })
      })
    })
  }, [first, flow, laid])

  const ctx: Ctx = useMemo(
    () => ({ base, shotOf, picked, hidden: shown.hidden, opened, toggle: (path) => setOpened((o) => (o.has(path) ? new Set([...o].filter((x) => x !== path && !x.startsWith(path + '/'))) : new Set([...o, path]))) }),
    [base, shotOf, picked, shown.hidden, opened]
  )
  // A page picked elsewhere (the pane's "Around it") that's folded away: open the way down to it.
  useEffect(() => {
    if (!picked) return
    const route = picked.slice(picked.indexOf(' ') + 1)
    const ups = route.split('/').filter(Boolean).map((_, i, a) => '/' + a.slice(0, i).join('/'))
    setOpened((o) => (ups.every((u) => u === '/' || o.has(u) || !shown.hidden.has(u)) ? o : new Set([...o, ...ups.filter((u) => u !== '/')])))
  }, [picked]) // eslint-disable-line react-hooks/exhaustive-deps
  // Escape lets go of the page.
  useEffect(() => {
    const key = (e: KeyboardEvent): void => void (e.key === 'Escape' && picked && !(e.target instanceof HTMLInputElement) && onPick(null))
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [picked, onPick])
  const nodes: Node[] = useMemo(
    () => [
      ...laid.frames.map((f) => ({ id: `frame:${f.path}`, type: 'frame', position: { x: f.x, y: f.y }, width: f.w, height: f.h, zIndex: -1, draggable: false, selectable: false, data: { count: f.count, path: f.path } })),
      ...shown.nodes.filter((n) => laid.at.has(n.path)).map((n) => ({ id: n.path, type: 'site', position: laid.at.get(n.path)!, width: W, height: heightOf(n), draggable: false, selectable: false, data: { n, ctx } }))
    ],
    [laid, shown, ctx]
  )
  const edges: Edge[] = useMemo(() => laid.links.map((l) => ({ id: `${l.from}>${l.to}`, source: l.from, target: l.to, type: 'smoothstep', style: { stroke: 'var(--c-3a3a37)', strokeWidth: 1.25 } })), [laid])
  return (
    <Canvas className="site-map size-full">
      <ReactFlow nodes={nodes} edges={edges} nodeTypes={nodeTypes} onNodeClick={(_, n) => { const s = (n.data as { n?: SiteNode }).n; const p = s?.page ?? s?.api; if (p) onPick(picked === `${p.kind} ${p.route}` ? null : p) }} onPaneClick={() => picked && onPick(null)} minZoom={0.1} maxZoom={1.75} proOptions={{ hideAttribution: true }} nodesConnectable={false}>
        <Background variant={BackgroundVariant.Dots} gap={24} size={1} color="var(--c-222222)" />
        <MapControls
          tools={
            <MapTool onClick={() => void flow.fitView({ padding: 0.12, maxZoom: 1, duration: 300 })} aria-label="Fit to screen" title="Fit to screen">
              <Maximize />
            </MapTool>
          }
          help={{
            title: 'The site map',
            items: [
              'The homepage on top, and each level of its paths below it, three levels deep to start with.',
              "Click a page or API route to see its details on the right; Escape or a click on the background lets go.",
              "A card's +N shows the routes below it; − folds them away again.",
              'Pages show their screenshot once Screenshots has taken one; until then, a drawing of a page.',
              "A page's plain subpages sit in a frame under it; subpages with their own below them branch off beside it.",
              'Dashed cards are folders: paths with no page of their own. API routes are the small cards with their methods.',
              'Scroll to zoom; drag the background to move around. Grid, above, lists every page.'
            ]
          }}
        />
      </ReactFlow>
    </Canvas>
  )
}

interface Props {
  pages: Page[]
  base?: string
  shotOf: (p: Page) => Shot | undefined
  rootName: string
  picked: string | null
  onPick: (p: Page | null) => void
}

export default function SiteMap(props: Props): JSX.Element {
  return (
    <ReactFlowProvider>
      <SiteMapInner {...props} />
    </ReactFlowProvider>
  )
}
