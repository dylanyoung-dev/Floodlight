import type { Snapshot } from '../../../shared/types'
import { KINDS, total } from '../../../shared/types'
import { fmt } from '../util'

export default function Summary({ snapshot }: { snapshot: Snapshot }): JSX.Element {
  const byKind = Object.fromEntries(KINDS.map((k) => [k, snapshot.surfaces.reduce((a, s) => a + (s.tests[k] ?? 0), 0)]))
  const tests = snapshot.surfaces.reduce((a, s) => a + total(s.tests), 0)
  const files = snapshot.surfaces.reduce((a, s) => a + total(s.files ?? {}), 0)
  return (
    <section className="summary">
      <div className="summary-main">
        <div className="summary-head">
          <b>{fmt(tests)} tests</b>
          {files > 0 && <> in {fmt(files)} files</>} across {snapshot.surfaces.length} surfaces
        </div>
        <div className="summary-kinds">
          {KINDS.map((k) => (
            <span key={k} className={`kind-chip k-${k}`}>
              {fmt(byKind[k])} {k}
            </span>
          ))}
          <span className="legend">
            <i className="line real" /> real <i className="line mocked" /> mocked
          </span>
        </div>
      </div>
      {snapshot.gaps.length > 0 && (
        <div className="gaps">
          <div className="eyebrow">Gaps</div>
          {snapshot.gaps.slice(0, 4).map((g) => (
            <div key={g.text} className="gap">
              <b>{fmt(g.missing)}</b> of {fmt(g.of)} {g.text}
            </div>
          ))}
        </div>
      )}
    </section>
  )
}
