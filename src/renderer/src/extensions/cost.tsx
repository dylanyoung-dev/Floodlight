import { CircleDollarSign } from 'lucide-react'
import type { Surface } from '../../../shared/types'
import type { CostNode, Status } from '../../../shared/extensions'
import { ListRow, PaneBlock, RowName, Tiles } from '../components/pane'
import { PageBody, Section } from '../components/page'
import { Bar, Change, SampleBadge, STATUS_COLOR, Table, change, changePart, usd } from './kit'
import type { ExtensionView, MapLens, PageProps, PaneProps, Slot } from './types'

// Cost: what each node costs to run over the last 30 days, and how that moved on the month before.

const costOf = (s: Surface): CostNode | undefined => s.ext?.cost
// Steady or down is fine; up a tenth is worth a look; up a quarter is a problem.
const statusOf = (c: CostNode): Status => {
  const up = change(c.amount, c.previous)
  return up >= 25 ? 'poor' : up >= 10 ? 'fair' : 'good'
}

// Last month and this month, side by side.
function Bars({ c, size = 30 }: { c: CostNode; size?: number }): JSX.Element {
  const top = Math.max(c.amount, c.previous) || 1
  const h = (n: number): number => Math.max(2, (n / top) * (size - 6))
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
      <rect x={size * 0.18} y={size - 3 - h(c.previous)} width={size * 0.26} height={h(c.previous)} rx={1.5} fill="var(--c-3a3a3a)" />
      <rect x={size * 0.56} y={size - 3 - h(c.amount)} width={size * 0.26} height={h(c.amount)} rx={1.5} fill={STATUS_COLOR[statusOf(c)]} />
    </svg>
  )
}

const lens: MapLens = {
  id: 'cost',
  label: 'Cost',
  card(s) {
    const c = costOf(s)
    if (!c) return { status: 'none', dim: true, line: 'no bill', chipTitle: 'No bill' }
    const top = c.lines[0]
    return {
      status: statusOf(c),
      badge: <Bars c={c} />,
      badgeTitle: `Last month ${usd(c.previous)}, this month ${usd(c.amount)}`,
      line: `${usd(c.amount)} / 30 days`,
      parts: [changePart(c.amount, c.previous, 'last month')!, ...(top ? [{ text: `most: ${top.name.toLowerCase()}`, tone: 'muted' as const }] : [])],
      chipTitle: `${usd(c.amount)} in 30 days`
    }
  }
}

function slot(s: Surface): Slot {
  const c = costOf(s)
  if (!c) return { label: 'Cost', status: 'none', text: 'no bill' }
  const p = changePart(c.amount, c.previous, 'last month')!
  return { label: 'Cost', status: statusOf(c), badge: <Bars c={c} size={14} />, text: `${usd(c.amount)} · ${p.text.replace(' on last month', '')}`, title: `${usd(c.amount)} in 30 days, ${p.text}` }
}

function groupSlot(members: Surface[]): Slot {
  const all = members.map(costOf).filter((c): c is CostNode => !!c)
  if (!all.length) return { label: 'Cost', status: 'none', text: 'no bill' }
  const sum: CostNode = { amount: all.reduce((a, c) => a + c.amount, 0), previous: all.reduce((a, c) => a + c.previous, 0), lines: [], resources: [] }
  const p = changePart(sum.amount, sum.previous, 'last month')!
  return { label: 'Cost', status: statusOf(sum), badge: <Bars c={sum} size={14} />, text: `${usd(sum.amount)} · ${p.text.replace(' on last month', '')}`, title: `${usd(sum.amount)} in 30 days across ${all.length} nodes` }
}

function Summary({ surface: s }: PaneProps): JSX.Element | null {
  const c = costOf(s)
  if (!c) return null
  return (
    <PaneBlock title={<span className="flex items-center gap-2">Cost <SampleBadge /></span>} meta="last 30 days">
      <Tiles
        tiles={[
          { label: 'This month', value: usd(c.amount), sub: <Change now={c.amount} before={c.previous} since="last month" /> },
          { label: 'Last month', value: usd(c.previous), sub: c.resources.map((r) => r.provider.toUpperCase()).join(', ') },
          { label: 'A day', value: usd(c.amount / 30), sub: 'on average' }
        ]}
      />
      <div className="mt-1">
        {c.lines.map((l) => (
          <ListRow key={l.name}>
            <RowName name={l.name} count={usd(l.amount)} />
            <Bar value={l.amount} of={c.lines[0].amount} status={statusOf(c)} />
          </ListRow>
        ))}
      </div>
    </PaneBlock>
  )
}

function CostPage({ snapshot, onPick }: PageProps): JSX.Element {
  const data = snapshot.ext?.cost
  const nodes = snapshot.surfaces.filter((s) => costOf(s)).sort((a, b) => costOf(b)!.amount - costOf(a)!.amount)
  const top = costOf(nodes[0] ?? ({} as Surface))?.amount ?? 1
  return (
    <PageBody width="wide">
      <div className="flex flex-wrap items-baseline gap-3">
        <span className="text-2xl font-semibold tabular-nums">{usd(data?.total ?? 0)}</span>
        <span className="text-[13px] text-muted-foreground">in the last 30 days</span>
        {data && <Change now={data.total} before={data.previous} since="the month before" />}
        <SampleBadge />
      </div>
      <Section title="By node" description="What each node's own resources were billed. Pick one to see it on the map.">
        <Table
          head={[{ label: 'Node', className: 'grow' }, { label: 'Type' }, { label: '30 days', className: 'num' }, { label: 'Change', className: 'num' }, { label: 'Share', className: 'grow' }]}
          onPick={onPick}
          rows={nodes.map((s) => {
            const c = costOf(s)!
            return {
              id: s.id,
              node: s.id,
              cells: [s.name, <span className="text-muted-foreground">{s.tech?.type ?? ''}</span>, usd(c.amount), <Change now={c.amount} before={c.previous} since="" />, <Bar value={c.amount} of={top} status={statusOf(c)} />]
            }
          })}
        />
      </Section>
      {data?.unattributed.length ? (
        <Section title="Not any node's" description="Billed, but not tied to a node: support plans, tax, and resources nobody has linked to one yet.">
          <Table head={[{ label: 'What', className: 'grow' }, { label: '30 days', className: 'num' }]} rows={data.unattributed.map((u) => ({ id: u.name, cells: [u.name, usd(u.amount)] }))} />
        </Section>
      ) : null}
    </PageBody>
  )
}

export const costView: ExtensionView = {
  id: 'cost',
  lens,
  slot,
  groupSlot,
  Summary,
  pages: [{ id: 'cost', title: 'Cost', icon: CircleDollarSign, Component: CostPage }]
}
