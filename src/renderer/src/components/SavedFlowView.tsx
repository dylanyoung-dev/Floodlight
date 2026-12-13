import { useEffect, useMemo, useState } from 'react'
import { Background, BackgroundVariant, ReactFlow, ReactFlowProvider, useReactFlow, type Edge as RFEdge, type Node } from '@xyflow/react'
import type { ProjectConfig, Snapshot, Surface } from '../../../shared/types'
import { LINK_KINDS, LINK_TIMINGS } from '../../../shared/types'
import { flowNodes, type SavedFlow } from '../../../shared/flows'
import { NODE_H, NODE_W, place, type ArchItem, type ArchLine, type Direction, type Plan } from '../flow/arch'
import { archNodeTypes, type ArchCtx } from '../flow/archNodes'
import { edgeTypes, type FlowEdgeT } from '../flow/nodes'
import { Star } from './FlowsPage'
import { ArrowDown, ArrowLeft, ArrowRight, ChevronDown, ChevronRight, FileImage, FileText, Maximize, Share2, Sparkles, Trash2 } from 'lucide-react'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { BarIcon, BarSep, Canvas, KeyLine, LevelBar, MapBar, MapControls, MapTool, Waiting } from '../flow/chrome'
import { Chip, Pane, PaneBlock, PaneHead, PaneSub, PaneTitle } from './pane'

interface Props {
  flow: SavedFlow
  snapshot: Snapshot
  project: ProjectConfig
  onClose: () => void // back to Saved flows
  onDeleted: () => void
  onFavorite: (on: boolean) => void
  onSaveDraft: () => void // the flow was shown on the fly (draft): save it
  onDiscardDraft: () => void
}

const TIMING_MARK = { realtime: '⚡', async: '⇢', batch: '⏱' } as const

// A saved flow (Claude makes them with save_flow): only the nodes it goes through, laid out like the flow
// map, its steps numbered on the lines. Step through them in the pane (or with the arrow keys): the step
// lights up and its ends say what they do in this flow.
export default function SavedFlowView(props: Props): JSX.Element {
  return (
    <ReactFlowProvider>
      <Inner {...props} />
    </ReactFlowProvider>
  )
}

function Inner({ flow: f, snapshot, project, onClose, onDeleted, onFavorite, onSaveDraft, onDiscardDraft }: Props): JSX.Element {
  const rf = useReactFlow()
  const [step, setStep] = useState<number | null>(null) // the step in focus; null: the whole flow
  const [node, setNode] = useState<string | null>(null) // a node picked, for its part in the flow
  const [laid, setLaid] = useState<{ items: ArchItem[]; lines: ArchLine[] } | null>(null)
  const [dir, setDir] = useState<Direction>(() => (localStorage.getItem('floodlight.flow.dir') === 'DOWN' ? 'DOWN' : 'RIGHT'))
  const [confirm, setConfirm] = useState(false)
  useEffect(() => (setStep(null), setNode(null), setConfirm(false)), [f.id])

  // The flow's nodes, as the map knows them. A node from inside another shows that one's icon.
  const surfaces = useMemo(() => {
    const top = new Map(snapshot.surfaces.map((s) => [s.id, s]))
    const inside = new Map<string, { s: Surface; parent: Surface | undefined }>()
    for (const [pid, kids] of Object.entries(snapshot.children ?? {})) for (const k of kids) inside.set(k.id, { s: k, parent: top.get(pid) })
    const names = new Map(project.sections.map((c) => [c.id, c]))
    return flowNodes(f).map((id): Surface => {
      const t = top.get(id)
      if (t) return t
      const k = inside.get(id)
      if (k) return { ...k.s, tech: k.s.tech ?? k.parent?.tech, blurb: k.parent ? `in ${k.parent.name}` : undefined }
      const c = names.get(id)
      return { id, name: c?.name ?? id, layer: c?.layer ?? 'internal', tests: {}, tech: c?.tech } as Surface
    })
  }, [f, snapshot, project.sections])
  const parentName = useMemo(() => new Map(surfaces.filter((s) => s.blurb?.startsWith('in ')).map((s) => [s.id, s.blurb!.slice(3)])), [surfaces])
  const nameOf = (id: string): string => surfaces.find((s) => s.id === id)?.name ?? id
  const onMap = useMemo(() => new Set([...snapshot.edges, ...(project.edges ?? [])].flatMap((e) => [`${e.from}>${e.to}`, `${e.to}>${e.from}`])), [snapshot.edges, project.edges])

  const plan: Plan = useMemo(
    () => ({
      items: surfaces.map((s) => ({ id: s.id, kind: 'node' as const, surface: s })),
      lines: f.steps.map((s, i) => ({ id: `step-${i}`, from: s.from, to: s.to, count: 1, mocked: !onMap.has(`${s.from}>${s.to}`), label: s.label, links: [{ from: s.from, to: s.to }] })),
      rep: new Map(surfaces.map((s) => [s.id, s.id]))
    }),
    [surfaces, f.steps, onMap]
  )
  useEffect(() => {
    let live = true
    // A flow is mostly a chain: wrapped into rows about the shape of the canvas, so the whole of it reads.
    const box = document.querySelector('.saved-flow')?.getBoundingClientRect()
    const ratio = box && box.height ? box.width / box.height : 1.6
    place(plan, new Map(), dir, { 'elk.layered.wrapping.strategy': 'MULTI_EDGE', 'elk.aspectRatio': (ratio * 2.2).toFixed(2) }).then(
      (r) => live && setLaid(r),
      (err) => console.error('Floodlight: flow layout failed', err)
    )
    return () => {
      live = false
    }
  }, [plan, dir])
  useEffect(() => {
    if (!laid) return
    const t = setTimeout(fitAll, 80)
    return () => clearTimeout(t)
  }, [laid]) // eslint-disable-line react-hooks/exhaustive-deps

  // The whole flow: its nodes and its lines (a wrapped line can reach past the nodes), clear of the bars.
  // Fits the camera to some nodes and lines (a wrapped line can reach well past its nodes), clear of the
  // bars; at least a modest area, so two nodes side by side aren't blown up.
  const fitTo = (items: ArchItem[], lines: ArchLine[], min = 0): void => {
    const xs: number[] = []
    const ys: number[] = []
    for (const i of items) (xs.push(i.x, i.x + i.w), ys.push(i.y, i.y + i.h))
    for (const l of lines) for (const p of l.points) (xs.push(p.x), ys.push(p.y))
    if (!xs.length) return
    let x = Math.min(...xs) - 40
    let w = Math.max(...xs) + 40 - x
    let y = Math.min(...ys) - 90 // the bar on top
    let h = Math.max(...ys) + 70 - y
    if (w < min) ((x -= (min - w) / 2), (w = min))
    if (h < min / 2) ((y -= (min / 2 - h) / 2), (h = min / 2))
    void rf.fitBounds({ x, y, width: w, height: h }, { padding: 0.02, duration: 350 })
  }
  const fitAll = (): void => void (laid && fitTo(laid.items, laid.lines))

  // Share it: the whole flow, fitted to the canvas without the map's toolbars, as a JPEG or a PDF.
  const [exporting, setExporting] = useState<'jpeg' | 'pdf' | null>(null)
  const [exported, setExported] = useState<string | null>(null)
  const share = async (format: 'jpeg' | 'pdf'): Promise<void> => {
    const el = document.querySelector<HTMLElement>('.saved-flow')
    if (!el || !laid) return
    setExported(null)
    go(null)
    setExporting(format)
    await new Promise((r) => setTimeout(r, 60)) // the lights come back on
    await rf.fitView({ padding: 0.04, duration: 0 })
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 120))))
    // Just the diagram: the toolbars hidden while it's taken, and cropped to its nodes, lines and labels.
    const panels = [...el.querySelectorAll<HTMLElement>('.react-flow__panel')]
    for (const p of panels) p.style.visibility = 'hidden'
    const c = el.getBoundingClientRect()
    const parts = [...el.querySelectorAll<Element>('.react-flow__node, .react-flow__edge path, .react-flow__edgelabel-renderer > *')].map((n) => n.getBoundingClientRect()).filter((b) => b.width || b.height)
    const pad = 28
    const x0 = Math.max(c.left, Math.min(...parts.map((b) => b.left)) - pad)
    const y0 = Math.max(c.top, Math.min(...parts.map((b) => b.top)) - pad)
    const x1 = Math.min(c.right, Math.max(...parts.map((b) => b.right)) + pad)
    const y1 = Math.min(c.bottom, Math.max(...parts.map((b) => b.bottom)) + pad)
    const r = await window.floodlight.exportFlow({
      format,
      rect: parts.length ? { x: x0, y: y0, width: x1 - x0, height: y1 - y0 } : { x: c.x, y: c.y, width: c.width, height: c.height },
      title: f.title,
      summary: f.summary,
      steps: f.steps.map((s) => `${nameOf(s.from)} → ${nameOf(s.to)}: ${s.label}`),
      workspace: project.name
    })
    for (const p of panels) p.style.visibility = ''
    setExporting(null)
    fitAll()
    if ('file' in r) setExported(r.file)
    else if ('error' in r) setExported(`Not saved: ${r.error}`)
  }
  const fitStep = (i: number): void => {
    if (!laid) return
    const s = f.steps[i]
    fitTo(
      laid.items.filter((x) => x.id === s.from || x.id === s.to),
      laid.lines.filter((l) => l.id === `step-${i}`),
      900
    )
  }

  // Stepping through moves the camera to the step's two nodes; back to the whole flow without one.
  useEffect(() => {
    if (!laid) return
    const t = setTimeout(() => (step === null ? fitAll() : fitStep(step)), 30)
    return () => clearTimeout(t)
  }, [step]) // eslint-disable-line react-hooks/exhaustive-deps

  // Arrow keys step through; Escape shows the whole flow again.
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if ((e.target as HTMLElement)?.closest?.('input, textarea')) return
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') setStep((s) => (s === null ? 0 : Math.min(f.steps.length - 1, s + 1)))
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') setStep((s) => (s === null ? 0 : Math.max(0, s - 1)))
      else if (e.key === 'Escape') setStep(null)
      else return
      setNode(null)
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [f.steps.length])

  // A flow is about the steps: its nodes have no extension rows.
  const ctx: ArchCtx = useMemo(() => ({ dir, selected: node, slots: [], canOpen: () => false, onOpenGroup: () => undefined, onCloseBox: () => undefined }), [dir, node])
  const nodes: Node[] = useMemo(
    () =>
      (laid?.items ?? []).map((i) => ({
        id: i.id,
        type: 'archNode',
        position: { x: i.x, y: i.y },
        width: NODE_W,
        height: NODE_H,
        draggable: false,
        selectable: false,
        zIndex: 2,
        data: { surface: i.surface, ctx }
      })),
    [laid, ctx]
  )
  const cur = step === null ? null : f.steps[step]
  const edges: RFEdge[] = useMemo(
    () =>
      (laid?.lines ?? []).map((l, i): FlowEdgeT => {
        const s = f.steps[i]
        const on = step === null ? (node ? s.from === node || s.to === node : true) : step === i
        const tone = l.mocked ? ('mocked' as const) : ('real' as const)
        const mark = s.timing ? `${TIMING_MARK[s.timing]} ` : ''
        return {
          id: l.id,
          source: l.from,
          target: l.to,
          type: 'flow',
          zIndex: on ? 1 : 0,
          data: { tone, straight: true, points: l.points, quiet: !on, picked: step === i, endLabel: dir, label: on ? [{ text: `${i + 1} · ${mark}${s.label}`, tone }] : undefined }
        }
      }),
    [laid, f.steps, step, node, dir]
  )
  const bright = cur ? new Set([cur.from, cur.to]) : node ? new Set([node, ...f.steps.flatMap((s) => (s.from === node ? [s.to] : s.to === node ? [s.from] : []))]) : null
  const dimCss = bright
    ? `.saved-flow.lit .react-flow__node-archNode { opacity: 0.3; } .saved-flow.lit .react-flow__node-archNode:is(${[...bright].map((id) => `[data-id="${CSS.escape(id)}"]`).join(',')}) { opacity: 1; }`
    : ''
  const go = (i: number | null): void => {
    setStep(i)
    setNode(null)
  }
  const flipDir = (): void => {
    const d = dir === 'RIGHT' ? 'DOWN' : 'RIGHT'
    setDir(d)
  }
  const remove = async (): Promise<void> => {
    if (!confirm) return setConfirm(true)
    if (await window.floodlight.deleteFlow(f.id)) onDeleted()
  }

  return (
    <div className="flex min-w-0 flex-col">
      <LevelBar>
        <Button variant="ghost" size="sm" className="-ml-2 text-lime hover:text-lime" onClick={onClose}>
          <ArrowLeft /> Saved flows
        </Button>
        <ChevronRight className="size-3.5 text-[var(--c-555555)]" aria-hidden="true" />
        <b>{f.title}</b>
        {!f.draft && <Star on={!!f.favorite} onClick={() => onFavorite(!f.favorite)} />}
        <span className="text-xs">
          {f.steps.length} steps across {surfaces.length} nodes · updated {new Date(f.updatedAt).toLocaleString()}
        </span>
        <span className="flex-1" />
        {exported && (
          <span className="max-w-[40ch] truncate text-xs" title={exported}>
            {exported.startsWith('Not saved') ? exported : `Saved ${exported.split(/[\\/]/).pop()}`}
          </span>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="sm" disabled={!laid || !!exporting}>
              <Share2 />
              {exporting ? 'Exporting…' : 'Export'}
              <ChevronDown className="opacity-60" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={() => void share('jpeg')}>
              <FileImage />
              Image (JPEG)
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => void share('pdf')}>
              <FileText />
              PDF, with the summary and steps
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </LevelBar>
      {f.draft && (
        <div className="flex items-center gap-2.5 border-b border-lime-dim/60 bg-lime-bg px-4 py-2 text-[13px]">
          <Sparkles className="size-4 shrink-0 text-lime" />
          <span className="flex-1">
            <b className="font-semibold">Not saved.</b> Claude showed this flow on the fly. Save it to keep it in Saved flows.
          </span>
          <Button size="sm" onClick={onSaveDraft}>
            Save flow
          </Button>
          <Button size="sm" variant="ghost" onClick={onDiscardDraft}>
            Discard
          </Button>
        </div>
      )}
      <div className="flex min-h-0 flex-1">
        <Canvas className={cn('arch saved-flow flex-1', bright && 'lit')}>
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
            onNodeClick={(_, n) => (setNode(n.id), setStep(null))}
            onEdgeClick={(_, e) => go(Number(e.id.slice(5)))}
            onPaneClick={() => go(null)}
          >
            <Background variant={BackgroundVariant.Dots} gap={24} size={1} color="var(--c-222222)" />
            <MapBar>
              <BarIcon onClick={flipDir} title={dir === 'RIGHT' ? 'Left to right: switch to top to bottom' : 'Top to bottom: switch to left to right'} aria-label="Flow direction">
                {dir === 'RIGHT' ? <ArrowRight /> : <ArrowDown />}
              </BarIcon>
              <BarSep />
              <KeyLine tone="real">on the map</KeyLine>
              <KeyLine tone="mocked">not a line on the map yet</KeyLine>
              <BarSep />
              <span>⚡ real time · ⇢ async · ⏱ batch</span>
            </MapBar>
            <MapControls
              tools={
                <MapTool onClick={fitAll} aria-label="Fit to screen" title="Fit to screen">
                  <Maximize />
                </MapTool>
              }
              help={{ title: 'A saved flow', items: ['← and → step through the flow, one step at a time.', 'Click a line for its step, or a node for its part.', 'Esc shows it all again.', 'Scroll to zoom; drag the background to move around.'] }}
            />
          </ReactFlow>
          {!laid && <Waiting />}
        </Canvas>

        <Pane className="w-[400px] flex-none">
          <PaneHead eyebrow="Flow" title={<PaneTitle>{f.title}</PaneTitle>}>
            {f.summary && <p className="text-[13px] leading-relaxed text-text-2">{f.summary}</p>}
          </PaneHead>
          <div className="flex items-center justify-between gap-2">
            <Button variant="outline" size="sm" disabled={step === 0} onClick={() => go(step === null ? 0 : step - 1)}>
              <ArrowLeft /> Back
            </Button>
            <span className="text-xs text-muted-foreground tabular-nums">{step === null ? 'The whole flow' : `Step ${step + 1} of ${f.steps.length}`}</span>
            <Button variant={step === null ? 'default' : 'outline'} size="sm" disabled={step === f.steps.length - 1} onClick={() => go(step === null ? 0 : step + 1)}>
              {step === null ? 'Start' : 'Next'} <ArrowRight />
            </Button>
          </div>

          {cur && <StepDetail s={cur} n={step! + 1} nameOf={nameOf} parentName={parentName} onMap={onMap.has(`${cur.from}>${cur.to}`)} notes={f.notes} onNode={(id) => (setNode(id), setStep(null))} />}
          {!cur && node && (
            <PaneBlock title={nameOf(node)}>
              {parentName.get(node) && <PaneSub>Inside {parentName.get(node)}</PaneSub>}
              {f.notes?.[node] && <p className="text-[13px] leading-relaxed text-text-2">{f.notes[node]}</p>}
            </PaneBlock>
          )}

          <PaneBlock title="Steps" meta={f.steps.length}>
            <ol className="flex flex-col gap-1">
              {f.steps.map((s, i) => {
                const on = step === i
                const near = !!node && (s.from === node || s.to === node)
                return (
                  <li key={i}>
                    <button
                      type="button"
                      className={cn(
                        'flex w-full cursor-pointer items-start gap-2.5 rounded-lg border border-[var(--c-222222)] bg-[var(--c-111111)] px-2.5 py-2 text-left transition-colors outline-none hover:border-[var(--c-3a3a3a)] focus-visible:ring-[3px] focus-visible:ring-ring/50',
                        near && 'border-lime-dim/70',
                        on && 'border-lime bg-[var(--c-141a0a)] hover:border-lime'
                      )}
                      onClick={() => go(on ? null : i)}
                    >
                      <span className={cn('grid size-5 flex-none place-items-center rounded-full bg-[var(--c-1d2410)] text-[11px] font-bold text-lime', on && 'bg-lime text-primary-foreground')}>{i + 1}</span>
                      <span className="flex min-w-0 flex-col gap-px text-[12.5px]">
                        <b className="font-semibold">{s.label}</b>
                        <span className="text-[11px] text-muted-foreground">
                          {nameOf(s.from)} → {nameOf(s.to)}
                          {s.timing ? ` · ${TIMING_MARK[s.timing]}` : ''}
                        </span>
                      </span>
                    </button>
                  </li>
                )
              })}
            </ol>
          </PaneBlock>
          <div className="mt-auto flex items-center justify-between gap-2.5 border-t pt-3">
            <span className="text-[11px] leading-relaxed text-muted-foreground">{f.draft ? 'Shown by Claude with show_flow, not saved.' : 'Made by Claude with save_flow. Ask it to change the flow, or for another.'}</span>
            {!f.draft && (
              <Button variant="destructive" size="sm" className={cn('shrink-0', !confirm && 'border-[var(--c-4a2723)] bg-transparent')} onClick={() => void remove()} onBlur={() => setConfirm(false)}>
                <Trash2 /> {confirm ? 'Delete it' : 'Delete flow'}
              </Button>
            )}
          </div>
        </Pane>
      </div>
    </div>
  )
}

function StepDetail({
  s,
  n,
  nameOf,
  parentName,
  onMap,
  notes,
  onNode
}: {
  s: SavedFlow['steps'][number]
  n: number
  nameOf: (id: string) => string
  parentName: Map<string, string>
  onMap: boolean
  notes?: Record<string, string>
  onNode: (id: string) => void
}): JSX.Element {
  const end = (id: string): JSX.Element => (
    <button type="button" className="cursor-pointer font-medium text-foreground underline-offset-4 outline-none hover:text-lime hover:underline focus-visible:text-lime" onClick={() => onNode(id)} title={parentName.get(id) ? `Inside ${parentName.get(id)}` : undefined}>
      {nameOf(id)}
    </button>
  )
  return (
    <section className="flex flex-col gap-2 rounded-xl border border-lime-dim/50 bg-[var(--c-10140a)] p-3">
      <h3 className="text-[13.5px] font-semibold">
        <span className="text-lime">Step {n}</span> · {s.label}
      </h3>
      <div className="flex flex-wrap items-center gap-1.5 text-[13px]">
        {end(s.from)} <ArrowRight className="size-3.5 text-muted-foreground" aria-hidden="true" /> {end(s.to)}
      </div>
      <div className="flex flex-wrap gap-1.5">
        {s.kind && <Chip>{LINK_KINDS.find((k) => k.id === s.kind)?.label ?? s.kind}</Chip>}
        {s.timing && (
          <Chip>
            {TIMING_MARK[s.timing]} {LINK_TIMINGS.find((t) => t.id === s.timing)?.label ?? s.timing}
          </Chip>
        )}
        {!onMap && <Chip tone="mocked">not a line on the map</Chip>}
      </div>
      {s.detail && <p className="text-[13px] leading-relaxed text-text-2">{s.detail}</p>}
      {s.data && (
        <p className="text-xs">
          <span className="mr-1 text-[11px] tracking-[0.06em] text-muted-foreground uppercase">Moves</span> {s.data}
        </p>
      )}
      {s.source && <p className="font-mono text-[11px] [overflow-wrap:anywhere] text-muted-foreground">{s.source}</p>}
      {[s.from, s.to].map((id) =>
        notes?.[id] ? (
          <p key={id} className="text-xs leading-relaxed text-text-2">
            <b className="font-semibold text-foreground">{nameOf(id)}</b>: {notes[id]}
          </p>
        ) : null
      )}
    </section>
  )
}
