import { useLayoutEffect, useRef, useState } from 'react'
import type { Counts, Drift, Kind, Snapshot, Surface } from '../../../shared/types'
import { KINDS, LAYERS, kindsCovered, total } from '../../../shared/types'
import { fmt, signed } from '../util'

interface Props {
  snapshot: Snapshot
  drift: Drift | null
  kind: Kind | 'all'
  selected: string | null
  onSelect: (id: string) => void
}

interface Line {
  key: string
  d: string
  mocked: boolean
  label?: string
  lx: number
  ly: number
}

// The strata map: one band per layer, public on top. Lines are drawn after layout from the cards'
// measured positions, so the bands can reflow with the window.
export default function CoverageMap({ snapshot, drift, kind, selected, onSelect }: Props): JSX.Element {
  const wrap = useRef<HTMLDivElement>(null)
  const [lines, setLines] = useState<Line[]>([])

  useLayoutEffect(() => {
    const el = wrap.current
    if (!el) return
    const measure = (): void => {
      const box = el.getBoundingClientRect()
      const rect = (id: string): DOMRect | undefined => el.querySelector<HTMLElement>(`[data-surface="${CSS.escape(id)}"]`)?.getBoundingClientRect()
      const next: Line[] = []
      for (const e of snapshot.edges) {
        const a = rect(e.from)
        const b = rect(e.to)
        if (!a || !b) continue
        const x1 = a.left + a.width / 2 - box.left + el.scrollLeft
        const y1 = a.bottom - box.top + el.scrollTop
        const x2 = b.left + b.width / 2 - box.left + el.scrollLeft
        const y2 = b.top - box.top + el.scrollTop - 6
        const my = (y1 + y2) / 2
        next.push({ key: `${e.from}>${e.to}`, d: `M ${x1} ${y1} C ${x1} ${my}, ${x2} ${my}, ${x2} ${y2}`, mocked: !!e.mocked, label: e.label, lx: (x1 + x2) / 2 + 6, ly: my })
      }
      setLines(next)
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [snapshot])

  return (
    <div className="map" ref={wrap}>
      <svg className="map-lines" aria-hidden="true">
        <defs>
          {(['real', 'mocked'] as const).map((t) => (
            <marker key={t} id={`arrow-${t}`} orient="auto" markerWidth="5" markerHeight="5" refX="2" refY="2" overflow="visible">
              <path d="M0 0 L4 2 L0 4 Z" className={`arrow-${t}`} />
            </marker>
          ))}
        </defs>
        {lines.map((l) => (
          <g key={l.key}>
            <path d={l.d} className={l.mocked ? 'edge mocked' : 'edge'} markerEnd={`url(#arrow-${l.mocked ? 'mocked' : 'real'})`} />
            {l.label && (
              <text x={l.lx} y={l.ly} className="edge-label">
                {l.label}
              </text>
            )}
          </g>
        ))}
      </svg>
      {LAYERS.map((layer, i) => {
        const items = snapshot.surfaces.filter((s) => s.layer === layer.id)
        if (!items.length) return null
        return (
          <section key={layer.id} className={`band${layer.compact ? ' compact' : ''}`} style={{ ['--depth' as string]: i }}>
            <div className="band-label">{layer.label}</div>
            <div className="band-row">
              {items.map((s) =>
                layer.compact ? (
                  <Chip key={s.id} s={s} kind={kind} selected={selected === s.id} onSelect={onSelect} />
                ) : (
                  <Card key={s.id} s={s} kind={kind} drift={drift?.[s.id]} selected={selected === s.id} onSelect={onSelect} />
                )
              )}
            </div>
          </section>
        )
      })}
    </div>
  )
}

// "538 unit · 179 smoke · 3 regression": counts by kind, in words.
const shortCounts = (c: Counts): string =>
  KINDS.filter((k) => c[k])
    .map((k) => `${fmt(c[k]!)} ${k}`)
    .join(' · ')

function reachText(s: Surface): string {
  const { real, mocked } = s.reach ?? {}
  if (mocked && real) return `mocked in ${mocked} · real in ${real}`
  if (real) return `real in ${real} files`
  if (mocked) return `mocked in ${mocked} files`
  return `${kindsCovered(s.tests)} of 4 kinds`
}

// Four quarter arcs: unit, smoke, regression, e2e. Lit when the surface has any of that kind.
function KindRing({ counts }: { counts: Counts }): JSX.Element {
  const C = 2 * Math.PI * 14
  const q = C / 4 - 3
  return (
    <svg width="36" height="36" viewBox="0 0 36 36" aria-hidden="true" className="ring">
      {(['unit', 'smoke', 'regression', 'e2e'] as Kind[]).map((k, i) => (
        <circle key={k} cx="18" cy="18" r="14" className={counts[k] ? 'on' : 'off'} strokeDasharray={`${q} ${C - q}`} transform={`rotate(${i * 90 - 90} 18 18)`} />
      ))}
    </svg>
  )
}

function level(s: Surface, kind: Kind | 'all'): 'strong' | 'partial' | 'none' {
  if (kind !== 'all') return (s.tests[kind] ?? 0) > 0 ? 'strong' : 'none'
  const n = kindsCovered(s.tests)
  if (n >= 3 || (s.reach?.real ?? 0) >= 10) return 'strong'
  return total(s.tests) > 0 ? 'partial' : 'none'
}

interface ItemProps {
  s: Surface
  kind: Kind | 'all'
  selected: boolean
  onSelect: (id: string) => void
}

function Card({ s, kind, selected, onSelect, drift }: ItemProps & { drift?: Counts }): JSX.Element {
  const moved = drift ? total(drift) : 0
  return (
    <button type="button" data-surface={s.id} className={`card ${level(s, kind)}${selected ? ' selected' : ''}`} onClick={() => onSelect(s.id)}>
      <KindRing counts={s.tests} />
      <span className="card-text">
        <b>{s.name}</b>
        <span className="counts">{shortCounts(s.tests) || 'no tests'}</span>
        <span className="reach">{reachText(s)}</span>
      </span>
      {moved !== 0 && <span className={`drift ${moved > 0 ? 'up' : 'down'}`} title="Change since the previous snapshot">{signed(moved)}</span>}
    </button>
  )
}

function Chip({ s, kind, selected, onSelect }: ItemProps): JSX.Element {
  return (
    <button type="button" data-surface={s.id} className={`chip ${level(s, kind)}${selected ? ' selected' : ''}`} onClick={() => onSelect(s.id)}>
      <b>{s.name}</b> <span className="chip-counts">{shortCounts(s.tests) || 'no tests'}</span>
    </button>
  )
}
