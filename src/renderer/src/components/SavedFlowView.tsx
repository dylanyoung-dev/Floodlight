import { useEffect, useMemo, useState } from 'react'
import { Background, BackgroundVariant, Panel, ReactFlow, ReactFlowProvider, useReactFlow, type Edge as RFEdge, type Node } from '@xyflow/react'
import type { ProjectConfig, Snapshot, Surface } from '../../../shared/types'
import { LINK_KINDS, LINK_TIMINGS } from '../../../shared/types'
import { flowNodes, type SavedFlow } from '../../../shared/flows'
import { NODE_H, NODE_W, place, type ArchItem, type ArchLine, type Direction, type Plan } from '../flow/arch'
import { archNodeTypes, type ArchCtx } from '../flow/archNodes'
import { edgeTypes, type FlowEdgeT } from '../flow/nodes'
import { Star } from './FlowsPage'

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

  const ctx: ArchCtx = useMemo(() => ({ dir, selected: node, canOpen: () => false, onOpenGroup: () => undefined, onCloseBox: () => undefined }), [dir, node])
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
    <div className="schema-view">
      <div className="schema-bar">
        <button type="button" className="crumb" onClick={onClose}>
          ← Saved flows
        </button>
        <span aria-hidden="true">›</span>
        <b>{f.title}</b>
        {!f.draft && <Star on={!!f.favorite} onClick={() => onFavorite(!f.favorite)} />}
        <span className="muted">
          · {f.steps.length} steps across {surfaces.length} nodes · updated {new Date(f.updatedAt).toLocaleString()}
        </span>
      </div>
      {f.draft && (
        <div className="fs-draft">
          <span>
            <b>Not saved.</b> Claude showed this flow on the fly. Save it to keep it in Saved flows.
          </span>
          <button type="button" className="btn primary" onClick={onSaveDraft}>
            Save flow
          </button>
          <button type="button" className="btn" onClick={onDiscardDraft}>
            Discard
          </button>
        </div>
      )}
      <div className="schema-body">
        <div className={`flow arch saved-flow${bright ? ' lit' : ''}`}>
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
            <Background variant={BackgroundVariant.Dots} gap={24} size={1} color="#222" />
            <Panel position="top-left" className="flow-bar">
              <button
                type="button"
                className="bar-icon"
                onClick={flipDir}
                title={dir === 'RIGHT' ? 'Left to right: switch to top to bottom' : 'Top to bottom: switch to left to right'}
                aria-label="Flow direction"
              >
                {dir === 'RIGHT' ? '→' : '↓'}
              </button>
              <span aria-hidden="true">·</span>
              <span className="bar-key">
                <i className="key-line real" /> on the map
              </span>
              <span className="bar-key">
                <i className="key-line mocked" /> not a line on the map yet
              </span>
              <span aria-hidden="true">·</span>
              <span className="muted">⚡ real time · ⇢ async · ⏱ batch</span>
            </Panel>
            <Panel position="bottom-left" className="flow-controls">
              <div className="map-tools">
                <button type="button" onClick={fitAll} aria-label="Fit to screen" title="Fit to screen">
                  ⤢
                </button>
              </div>
              <span className="flow-hint">← → steps through the flow, following each step · click a line for its step, a node for its part · Esc shows it all</span>
            </Panel>
          </ReactFlow>
          {!laid && <div className="arch-wait muted">Laying out…</div>}
        </div>

        <aside className="detail table-panel flow-panel">
          <div className="detail-head">
            <span className="detail-eyebrow">Flow</span>
            <h2>{f.title}</h2>
            {f.summary && <p className="blurb">{f.summary}</p>}
          </div>
          <div className="fs-nav">
            <button type="button" className="btn" disabled={step === 0} onClick={() => go(step === null ? 0 : step - 1)}>
              ← Back
            </button>
            <span className="muted">{step === null ? 'The whole flow' : `Step ${step + 1} of ${f.steps.length}`}</span>
            <button type="button" className="btn" disabled={step === f.steps.length - 1} onClick={() => go(step === null ? 0 : step + 1)}>
              {step === null ? 'Start →' : 'Next →'}
            </button>
          </div>

          {cur && <StepDetail s={cur} n={step! + 1} nameOf={nameOf} parentName={parentName} onMap={onMap.has(`${cur.from}>${cur.to}`)} notes={f.notes} onNode={(id) => (setNode(id), setStep(null))} />}
          {!cur && node && (
            <section className="pl-section">
              <h3>{nameOf(node)}</h3>
              {parentName.get(node) && <span className="muted small">Inside {parentName.get(node)}</span>}
              {f.notes?.[node] && <p className="blurb">{f.notes[node]}</p>}
            </section>
          )}

          <section className="pl-section">
            <h3>Steps</h3>
            <ol className="fs-steps">
              {f.steps.map((s, i) => (
                <li key={i}>
                  <button type="button" className={`fs-step${step === i ? ' on' : ''}${node && (s.from === node || s.to === node) ? ' near' : ''}`} onClick={() => go(step === i ? null : i)}>
                    <span className="fs-n">{i + 1}</span>
                    <span className="fs-text">
                      <b>{s.label}</b>
                      <span className="muted small">
                        {nameOf(s.from)} → {nameOf(s.to)}
                        {s.timing ? ` · ${TIMING_MARK[s.timing]}` : ''}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ol>
          </section>
          <div className="fs-foot">
            <span className="muted small">{f.draft ? 'Shown by Claude with show_flow, not saved.' : 'Made by Claude with save_flow. Ask it to change the flow, or for another.'}</span>
            {!f.draft && (
              <button type="button" className={`btn danger-btn${confirm ? ' armed' : ''}`} onClick={() => void remove()} onBlur={() => setConfirm(false)}>
                {confirm ? 'Delete it' : 'Delete flow'}
              </button>
            )}
          </div>
        </aside>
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
    <button type="button" className="link-btn" onClick={() => onNode(id)} title={parentName.get(id) ? `Inside ${parentName.get(id)}` : undefined}>
      {nameOf(id)}
    </button>
  )
  return (
    <section className="pl-section fs-detail">
      <h3>
        Step {n}: {s.label}
      </h3>
      <div className="fs-ends">
        {end(s.from)} <span aria-hidden="true">→</span> {end(s.to)}
      </div>
      <div className="tech-chips">
        {s.kind && <span className="pl-chip">{LINK_KINDS.find((k) => k.id === s.kind)?.label ?? s.kind}</span>}
        {s.timing && (
          <span className="pl-chip">
            {TIMING_MARK[s.timing]} {LINK_TIMINGS.find((t) => t.id === s.timing)?.label ?? s.timing}
          </span>
        )}
        {!onMap && <span className="pl-chip mocked">not a line on the map</span>}
      </div>
      {s.detail && <p className="blurb">{s.detail}</p>}
      {s.data && (
        <p className="small">
          <span className="prop-label">Moves</span> {s.data}
        </p>
      )}
      {s.source && <p className="mono small muted fs-source">{s.source}</p>}
      {[s.from, s.to].map((id) =>
        notes?.[id] ? (
          <p key={id} className="small fs-note">
            <b>{nameOf(id)}</b>: {notes[id]}
          </p>
        ) : null
      )}
    </section>
  )
}
