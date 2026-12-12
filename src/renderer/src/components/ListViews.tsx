import { extensionMeta, testsOf, testFilesOf } from '../../../shared/extensions'
import type { Snapshot } from '../../../shared/types'
import { KIND_LABEL, KINDS, total } from '../../../shared/types'
import { ChevronRight } from 'lucide-react'
import { fmt, plural } from '../util'
import { PageBody, Section } from './page'
import { Badge } from '@/components/ui/badge'

// Gaps: the totals, then each gap the read found and the sections without tests.
export function GapsView({ snapshot, onPick }: { snapshot: Snapshot; onPick: (id: string) => void }): JSX.Element {
  const tests = snapshot.surfaces.reduce((a, s) => a + total(testsOf(s)), 0)
  const files = snapshot.surfaces.reduce((a, s) => a + total(testFilesOf(s)), 0)
  const byKind = KINDS.map((k) => [k, snapshot.surfaces.reduce((a, s) => a + (testsOf(s)[k] ?? 0), 0)] as const)
  const empty = snapshot.surfaces.filter((s) => total(testsOf(s)) === 0)
  // Findings from every extension. A section without tests is listed below instead, with a link to it.
  const gaps = (snapshot.findings ?? []).filter((f) => !(f.extension === 'testing' && f.node && empty.some((s) => s.id === f.node)))
  return (
    <PageBody width="wide">
      <div className="flex flex-col gap-3">
        <p className="text-[15px] text-text-2">
          <b className="font-semibold text-foreground">{fmt(tests)} tests</b> in {fmt(files)} files across {plural(snapshot.surfaces.length, 'section')}
        </p>
        <div className="flex flex-wrap gap-2">
          {byKind.map(([k, n]) => (
            <div key={k} className="flex items-baseline gap-2 rounded-lg border bg-card px-3 py-2">
              <span className="text-base font-semibold tabular-nums">{fmt(n)}</span>
              <span className="text-xs text-muted-foreground">{KIND_LABEL[k]}</span>
            </div>
          ))}
        </div>
      </div>
      {gaps.length > 0 && (
        <Section title={<Count label="Gaps" n={gaps.length} />}>
          <ul className="divide-y overflow-hidden rounded-lg border bg-card">
            {gaps.map((g) => (
              <li key={`${g.extension}:${g.node ?? ''}:${g.text}`} className="flex items-center justify-between gap-4 px-4 py-2.5 text-[13px]">
                <span>{g.text}</span>
                <span className="shrink-0 text-xs text-muted-foreground">{extensionMeta(g.extension).name}</span>
              </li>
            ))}
          </ul>
        </Section>
      )}
      {empty.length > 0 && (
        <Section title={<Count label="No tests found" n={empty.length} />} description="Sections where the read found no test. Pick one to see it on the map.">
          <ul className="divide-y overflow-hidden rounded-lg border bg-card">
            {empty.map((s) => (
              <li key={s.id}>
                <button type="button" className="group flex w-full cursor-pointer items-center justify-between gap-4 px-4 py-2.5 text-left text-[13px] outline-none hover:bg-accent focus-visible:bg-accent" onClick={() => onPick(s.id)}>
                  <span className="flex items-center gap-2">
                    <span className="size-1.5 shrink-0 rounded-full bg-bad" aria-hidden="true" />
                    {s.name}
                  </span>
                  <span className="flex min-w-0 items-center gap-2">
                    <span className="truncate font-mono text-xs text-muted-foreground">{s.path}</span>
                    <ChevronRight className="size-3.5 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </Section>
      )}
    </PageBody>
  )
}

function Count({ label, n }: { label: string; n: number }): JSX.Element {
  return (
    <span className="flex items-center gap-2">
      {label}
      <Badge variant="outline" className="tabular-nums">
        {n}
      </Badge>
    </span>
  )
}
