import type { Snapshot } from '../../../shared/types'
import { KINDS, total } from '../../../shared/types'
import { fmt, plural } from '../util'

// Gaps: the totals, then each gap the read found and the sections without tests.
export function GapsView({ snapshot, onPick }: { snapshot: Snapshot; onPick: (id: string) => void }): JSX.Element {
  const tests = snapshot.surfaces.reduce((a, s) => a + total(s.tests), 0)
  const files = snapshot.surfaces.reduce((a, s) => a + total(s.files ?? {}), 0)
  const byKind = KINDS.map((k) => [k, snapshot.surfaces.reduce((a, s) => a + (s.tests[k] ?? 0), 0)] as const)
  const empty = snapshot.surfaces.filter((s) => total(s.tests) === 0)
  // "X has no tests" gaps are the empty sections, listed below with a link to each.
  const gaps = snapshot.gaps.filter((g) => !empty.some((s) => g.text === `${s.name} has no tests`))
  return (
    <div className="page">
      <p className="page-lede">
        <b>{fmt(tests)} tests</b> in {fmt(files)} files across {plural(snapshot.surfaces.length, 'section')}:{' '}
        {byKind.map(([k, n]) => `${fmt(n)} ${k}`).join(' · ')}.
      </p>
      {gaps.length > 0 && (
        <section className="page-group">
          <div className="page-group-head static">
            <b>Gaps</b> <span>{gaps.length}</span>
          </div>
          {gaps.map((g) => (
            <div key={g.text} className="inside-row static">
              <span className="inside-name">
                <span>{g.text}</span>
                <span className="inside-count">
                  {fmt(g.missing)} of {fmt(g.of)}
                </span>
              </span>
            </div>
          ))}
        </section>
      )}
      {empty.length > 0 && (
        <section className="page-group">
          <div className="page-group-head static">
            <b>No tests found</b> <span>{empty.length}</span>
          </div>
          {empty.map((s) => (
            <button key={s.id} type="button" className="inside-row" onClick={() => onPick(s.id)}>
              <span className="inside-name">
                <span>{s.name}</span>
                <span className="inside-count mono">{s.path}</span>
              </span>
            </button>
          ))}
        </section>
      )}
    </div>
  )
}
