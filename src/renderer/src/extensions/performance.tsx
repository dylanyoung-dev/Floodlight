import { Gauge } from 'lucide-react'
import type { Surface } from '../../../shared/types'
import type { PerformanceNode, Status } from '../../../shared/extensions'
import { ListRow, PaneBlock, RowName, Tiles } from '../components/pane'
import { PageBody, Section } from '../components/page'
import { Bar, Change, SampleBadge, STATUS_COLOR, Table, changePart, count, ms } from './kit'
import type { ExtensionView, MapLens, PageProps, PaneProps, Slot } from './types'

// Performance: how fast each node answers (p95 against its target), and how busy it is.

const perfOf = (s: Surface): PerformanceNode | undefined => s.ext?.performance
// Well under target is good; near it is worth a look; over it is a problem.
const statusOf = (p: { p95: number; target: number }): Status => (p.p95 > p.target ? 'poor' : p.p95 > p.target * 0.75 ? 'fair' : 'good')

// A gauge: how much of its target the p95 uses.
function Dial({ p, size = 30 }: { p: { p95: number; target: number }; size?: number }): JSX.Element {
  const r = 12
  const arc = Math.PI * r * 1.5 // three quarters of a circle
  const share = Math.min(1, p.p95 / p.target)
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" fill="none">
      <circle cx="16" cy="16" r={r} stroke="var(--c-2c2c2c)" strokeWidth={4} strokeDasharray={`${arc} 999`} strokeLinecap="round" transform="rotate(135 16 16)" />
      <circle cx="16" cy="16" r={r} stroke={STATUS_COLOR[statusOf(p)]} strokeWidth={4} strokeDasharray={`${Math.max(1, share * arc)} 999`} strokeLinecap="round" transform="rotate(135 16 16)" />
    </svg>
  )
}

const lens: MapLens = {
  id: 'performance',
  label: 'Performance',
  card(s) {
    const p = perfOf(s)
    if (!p) return { status: 'none', dim: true, line: 'no traffic', chipTitle: 'No traffic' }
    return {
      status: statusOf(p),
      badge: <Dial p={p} />,
      badgeTitle: `p95 ${ms(p.p95)} against a ${ms(p.target)} target`,
      line: `p95 ${ms(p.p95)} · ${count(p.rpm)} rpm`,
      parts: [p.p95 > p.target ? { text: `${ms(p.p95 - p.target)} over target`, tone: 'bad' } : changePart(p.p95, p.previousP95, 'last week')!],
      chipTitle: `p95 ${ms(p.p95)}`
    }
  }
}

function slot(s: Surface): Slot {
  const p = perfOf(s)
  if (!p) return { label: 'Speed', status: 'none', text: 'no traffic' }
  return { label: 'Speed', status: statusOf(p), badge: <Dial p={p} size={14} />, text: `p95 ${ms(p.p95)} · ${count(p.rpm)} rpm`, title: `p50 ${ms(p.p50)}, p95 ${ms(p.p95)}, p99 ${ms(p.p99)}; target ${ms(p.target)}` }
}

// A group answers as fast as its slowest member, against that member's target.
function groupSlot(members: Surface[]): Slot {
  const all = members.flatMap((m) => (perfOf(m) ? [{ m, p: perfOf(m)! }] : []))
  if (!all.length) return { label: 'Speed', status: 'none', text: 'no traffic' }
  const worst = all.reduce((a, b) => (b.p.p95 / b.p.target > a.p.p95 / a.p.target ? b : a))
  return { label: 'Speed', status: statusOf(worst.p), badge: <Dial p={worst.p} size={14} />, text: `slowest p95 ${ms(worst.p.p95)}`, title: `Slowest against its target: ${worst.m.name}` }
}

function Summary({ surface: s }: PaneProps): JSX.Element | null {
  const p = perfOf(s)
  if (!p) return null
  return (
    <PaneBlock title={<span className="flex items-center gap-2">Performance <SampleBadge /></span>} meta={`${count(p.rpm)} a minute · last 7 days`}>
      <Tiles
        tiles={[
          { label: 'p50', value: ms(p.p50), sub: 'half answer faster' },
          { label: 'p95', value: ms(p.p95), sub: <Change now={p.p95} before={p.previousP95} since="last week" /> },
          { label: 'p99', value: ms(p.p99), sub: 'the slowest 1%' }
        ]}
      />
      <div className="flex flex-col gap-1 text-xs text-muted-foreground">
        <Bar value={p.p95} of={Math.max(p.target, p.p95)} status={statusOf(p)} />
        <span>{p.p95 > p.target ? `${ms(p.p95 - p.target)} over its ${ms(p.target)} target` : `${Math.round((p.p95 / p.target) * 100)}% of its ${ms(p.target)} target`}</span>
      </div>
      <div className="mt-1">
        {p.slowest.map((r) => (
          <ListRow key={r.name}>
            <RowName mono name={r.name} count={`p95 ${ms(r.p95)} · ${count(r.rpm)} rpm`} />
            <Bar value={r.p95} of={p.slowest[0].p95} status={statusOf({ p95: r.p95, target: p.target })} />
          </ListRow>
        ))}
      </div>
    </PaneBlock>
  )
}

function PerformancePage({ snapshot, onPick }: PageProps): JSX.Element {
  const nodes = snapshot.surfaces.filter((s) => perfOf(s)).sort((a, b) => perfOf(b)!.p95 / perfOf(b)!.target - perfOf(a)!.p95 / perfOf(a)!.target)
  const names = new Map(snapshot.surfaces.map((s) => [s.id, s.name]))
  const links = [...(snapshot.ext?.performance?.links ?? [])].sort((a, b) => b.p95 - a.p95)
  const over = nodes.filter((s) => statusOf(perfOf(s)!) === 'poor').length
  return (
    <PageBody width="wide">
      <div className="flex flex-wrap items-baseline gap-3">
        <span className="text-2xl font-semibold tabular-nums">{over}</span>
        <span className="text-[13px] text-muted-foreground">of {nodes.length} nodes over their p95 target · last 7 days</span>
        <SampleBadge />
      </div>
      <Section title="By node" description="Slowest against its own target first. Pick one to see it on the map.">
        <Table
          head={[{ label: 'Node', className: 'grow' }, { label: 'p50', className: 'num' }, { label: 'p95', className: 'num' }, { label: 'p99', className: 'num' }, { label: 'Target', className: 'num' }, { label: 'rpm', className: 'num' }, { label: 'Of target', className: 'grow' }]}
          onPick={onPick}
          rows={nodes.map((s) => {
            const p = perfOf(s)!
            return { id: s.id, node: s.id, cells: [s.name, ms(p.p50), <span className={statusOf(p) === 'poor' ? 'text-bad' : undefined}>{ms(p.p95)}</span>, ms(p.p99), ms(p.target), count(p.rpm), <Bar value={p.p95} of={Math.max(p.target, p.p95)} status={statusOf(p)} />] }
          })}
        />
      </Section>
      {links.length > 0 && (
        <Section title="Calls between nodes" description="How long one node waits on another, at p95.">
          <Table
            head={[{ label: 'From', className: 'grow' }, { label: 'To', className: 'grow' }, { label: 'p95', className: 'num' }, { label: 'rpm', className: 'num' }]}
            onPick={onPick}
            rows={links.map((l) => ({ id: `${l.from}>${l.to}`, node: l.to, cells: [names.get(l.from) ?? l.from, names.get(l.to) ?? l.to, ms(l.p95), count(l.rpm)] }))}
          />
        </Section>
      )}
    </PageBody>
  )
}

export const performanceView: ExtensionView = {
  id: 'performance',
  lens,
  slot,
  groupSlot,
  Summary,
  pages: [{ id: 'performance', title: 'Performance', icon: Gauge, Component: PerformancePage }]
}
