import { ChevronRight, ClipboardList } from 'lucide-react'
import type { Counts, Kind, Surface } from '../../../shared/types'
import { KIND_LABEL, total } from '../../../shared/types'
import { coverageOf, coveragePct, specsOf, testFilesOf, testsOf, type Coverage, type Status } from '../../../shared/extensions'
import { KindRing, coverageText } from '../flow/nodes'
import { countsText, level, partsNoun, reachParts } from '../flow/layout'
import { BarKey, BarSep, KeyLine } from '../flow/chrome'
import { LEGEND, ListRow, PaneBlock, PaneNote, RowName, Segments, Tiles, type Tier } from '../components/pane'
import TestsTable from '../components/TestsTable'
import { webUrl } from '../components/TopBar'
import { fmt, plural, signed } from '../util'
import { cn } from '@/lib/utils'
import type { ExtensionView, MapLens, PageProps, PaneProps, Slot } from './types'

// Testing (required), with the test frameworks that add to it: the ring on the map, the counts and
// coverage in the node pane, and the Tests page.

const RING_KINDS: Kind[] = ['unit', 'smoke', 'regression', 'e2e']

export const testingLens: MapLens = {
  id: 'testing',
  label: 'Tests',
  edges: true,
  card(s, ctx) {
    const tier = level(s, 'all')
    const counts = countsText(testsOf(s)) || 'no tests'
    return {
      status: tier === 'strong' ? 'good' : tier === 'partial' ? 'fair' : 'none',
      dim: tier === 'none',
      badge: <KindRing counts={testsOf(s)} coverage={coverageOf(s)} />,
      badgeTitle: [coverageText(coverageOf(s)) ?? 'No source files found for this section', `Kinds: ${RING_KINDS.filter((k) => testsOf(s)[k]).join(', ') || 'none'}`].join('\n'),
      line: counts,
      parts: reachParts(s).map((p) => ({ text: p.text, tone: p.tone === 'kinds' ? (tier === 'strong' ? 'real' : 'accent') : p.tone })),
      moved: ctx.drift?.[s.id] ? total(ctx.drift[s.id]) : 0,
      chipTitle: counts
    }
  },
  legend: (
    <>
      <KeyLine tone="real">real</KeyLine>
      <KeyLine tone="mocked">mocked</KeyLine>
      <BarSep />
      <BarKey title="Outer ring: the share of a section's source files that a test imports or is named after. Inner ring: a quarter each for unit, smoke, regression and e2e.">
        <KindRing counts={{ unit: 1, regression: 1 }} coverage={{ files: 3, tested: 2 }} size={16} />
        files tested · kinds
      </BarKey>
    </>
  )
}

// ---- the node pane ----

const TILES: Kind[] = ['unit', 'smoke', 'regression']

// Tests by kind, then how much of its code a test reaches.
function Summary({ surface: s, drift, section }: PaneProps): JSX.Element {
  // Unit, smoke and regression always; e2e and tooling when there are any.
  const tiles = [...TILES, ...(['e2e', 'tooling'] as Kind[]).filter((k) => testsOf(s)[k])]
  const c = coverageOf(s)
  return (
    <>
      {section?.source === 'user' && !section.paths?.length && !section.imports?.length && (
        <PaneNote>No folders yet, so no tests count toward it. Give it folders or imports in Project configuration → Sections.</PaneNote>
      )}
      <Tiles
        tiles={tiles.map((k) => ({
          label: KIND_LABEL[k],
          value: (
            <>
              {fmt(testsOf(s)[k] ?? 0)}
              {drift?.[k] ? <span className={cn('text-xs font-semibold', drift[k]! > 0 ? 'text-lime' : 'text-bad')}>{signed(drift[k]!)}</span> : null}
            </>
          ),
          sub: plural(testFilesOf(s)[k] ?? 0, 'file')
        }))}
      />
      {c?.files ? <CoverageBlock c={c} usedBy={s.layer === 'data' || s.layer === 'outside'} /> : null}
    </>
  )
}

// Files with a test: the outer ring, with the files no test reaches.
function CoverageBlock({ c, usedBy }: { c: Coverage; usedBy: boolean }): JSX.Element {
  const pct = Math.round((c.tested / c.files) * 100)
  const left = c.files - c.tested
  return (
    <PaneBlock title={usedBy ? 'Files that use it, with a test' : 'Files with a test'} meta={`${fmt(c.tested)} of ${fmt(c.files)} · ${pct}%`}>
      <Segments parts={[['regression', c.tested], ['none', left]]} height={10} label={`${c.tested} of ${c.files} files tested`} />
      <span className="text-xs text-muted-foreground">A file counts when a test imports it or is named after it. Mocking it doesn't count.</span>
      {left > 0 && c.untested && (
        <details className="group/u text-xs text-muted-foreground">
          <summary className="flex cursor-pointer list-none items-center gap-1 py-0.5 hover:text-foreground [&::-webkit-details-marker]:hidden">
            <ChevronRight className="size-3.5 transition-transform group-open/u:rotate-90" />
            {plural(left, 'file')} without a test{left > c.untested.length ? `, first ${c.untested.length}` : ''}
          </summary>
          <div className="mt-1 max-h-72 overflow-auto rounded-md border bg-[var(--c-0c0c0c)] px-2.5 py-1">
            {c.untested.map((u) => (
              <div key={u} className="border-b border-[var(--c-1c1c1c)] py-1 font-mono text-[11px] [overflow-wrap:anywhere] text-text-2 last:border-b-0">
                {u}
              </div>
            ))}
          </div>
        </details>
      )}
    </PaneBlock>
  )
}

// What's inside, by the best kind of test each part has; else its Playwright specs.
function Details({ surface: s, inside, onSelect }: PaneProps): JSX.Element | null {
  if (inside?.length) return <Inside parent={s} kids={inside} onSelect={onSelect} />
  const specs = specsOf(s)
  if (!specs.length) return null
  return (
    <PaneBlock title="Playwright specs" meta={fmt(specs.length)}>
      <div>
        {specs.slice(0, 50).map((sp) => (
          <ListRow key={sp.path}>
            <RowName mono name={sp.path} count={`${sp.kind} · ${plural(sp.tests, 'test')}`} />
          </ListRow>
        ))}
      </div>
    </PaneBlock>
  )
}

const tierOf = (c: Counts): Tier => (c.regression || c.e2e ? 'regression' : c.smoke ? 'smoke' : total(c) ? 'unit' : 'none')
const TIERS: { id: Tier; label: string }[] = [
  { id: 'regression', label: 'regression' },
  { id: 'smoke', label: 'smoke only' },
  { id: 'unit', label: 'unit only' },
  { id: 'none', label: 'untested' }
]

function Inside({ parent, kids, onSelect }: { parent: Surface; kids: Surface[]; onSelect: (id: string) => void }): JSX.Element {
  const sorted = [...kids].sort((a, b) => total(testsOf(b)) - total(testsOf(a)))
  const by = Object.fromEntries(TIERS.map((t) => [t.id, sorted.filter((k) => tierOf(testsOf(k)) === t.id).length])) as Record<Tier, number>
  const tests = sorted.reduce((a, k) => a + total(testsOf(k)), 0)
  return (
    <PaneBlock title="Inside this node" meta={`${fmt(tests)} tests in ${plural(kids.length, partsNoun(parent, 1), partsNoun(parent, 2))}`}>
      <Segments parts={TIERS.map((t) => [t.id, by[t.id]])} height={10} label={TIERS.map((t) => `${by[t.id]} ${t.label}`).join(', ')} />
      <div className="flex flex-wrap gap-x-3.5 gap-y-1 text-xs text-muted-foreground">
        {TIERS.map((t) => (
          <span key={t.id}>
            <b className={cn('font-semibold', LEGEND[t.id])}>{fmt(by[t.id])}</b> {t.label}
          </span>
        ))}
      </div>
      <div className="mt-1">
        {sorted.slice(0, 7).map((k) => {
          const t = testsOf(k)
          const n = total(t)
          const pct = coveragePct(k)
          return (
            <ListRow key={k.id} onClick={() => onSelect(k.id)}>
              <RowName mono name={k.name.replace(`${parent.name} · `, '')} count={`${pct !== undefined ? `${pct}% of files · ` : ''}${n ? plural(n, 'test') : 'no tests'}`} />
              <Segments
                parts={n ? [['regression', (t.regression ?? 0) + (t.e2e ?? 0)], ['smoke', t.smoke ?? 0], ['unit', (t.unit ?? 0) + (t.tooling ?? 0)]] : [['none', 1]]}
                height={5}
                label={n ? `${t.regression ?? 0} regression, ${t.smoke ?? 0} smoke, ${t.unit ?? 0} unit` : 'untested'}
              />
            </ListRow>
          )
        })}
      </div>
    </PaneBlock>
  )
}

// ---- pages ----

function TestsPage({ snapshot, project, onPick }: PageProps): JSX.Element {
  return <TestsTable snapshot={snapshot} web={webUrl(project.repos[0]?.git.remote)} onPick={onPick} />
}

// ---- the Flow view's row ----

const statusOf = (s: Surface): Status => {
  const tier = level(s, 'all')
  return tier === 'strong' ? 'good' : tier === 'partial' ? 'fair' : 'none'
}
const rowText = (tests: number, c?: { files: number; tested: number }): string =>
  [tests ? plural(tests, 'test') : 'no tests', c?.files ? `${Math.round((c.tested / c.files) * 100)}% of files` : ''].filter(Boolean).join(' · ')

function slot(s: Surface): Slot {
  const c = coverageOf(s)
  return {
    label: 'Tests',
    status: statusOf(s),
    badge: <KindRing counts={testsOf(s)} coverage={c} size={14} />,
    text: rowText(total(testsOf(s)), c),
    title: [countsText(testsOf(s)) || 'no tests', coverageText(c)].filter(Boolean).join('\n')
  }
}

function groupSlot(members: Surface[]): Slot {
  const counts: Counts = {}
  for (const m of members) for (const [k, n] of Object.entries(testsOf(m))) counts[k as Kind] = (counts[k as Kind] ?? 0) + (n ?? 0)
  const files = members.reduce((a, m) => a + (coverageOf(m)?.files ?? 0), 0)
  const tested = members.reduce((a, m) => a + (coverageOf(m)?.tested ?? 0), 0)
  const c = { files, tested }
  const untested = members.filter((m) => statusOf(m) === 'none').length
  return {
    label: 'Tests',
    status: untested === members.length ? 'none' : untested ? 'fair' : 'good',
    badge: <KindRing counts={counts} coverage={c} size={14} />,
    text: rowText(total(counts), c),
    title: `${countsText(counts) || 'no tests'}\n${untested ? `${untested} of ${members.length} without tests` : 'every node has tests'}`
  }
}

export const testingView: ExtensionView = {
  id: 'testing',
  lens: testingLens,
  slot,
  groupSlot,
  Summary,
  Details,
  pages: [{ id: 'tests', title: 'Tests', icon: ClipboardList, Component: TestsPage }]
}
