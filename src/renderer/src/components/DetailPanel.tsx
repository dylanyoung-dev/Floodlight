import type { Counts, Surface } from '../../../shared/types'
import { KIND_LABEL, KINDS, LAYERS } from '../../../shared/types'
import { fmt, plural, signed } from '../util'

interface Props {
  surface: Surface
  drift?: Counts
  runTarget: 'local' | 'uat'
}

// The right-hand pane: what's selected, its tests by kind, gaps, features and Playwright specs.
// Running specs isn't wired up yet: the button is there so the layout matches the design.
export default function DetailPanel({ surface: s, drift, runTarget }: Props): JSX.Element {
  const layer = LAYERS.find((l) => l.id === s.layer)
  const kinds = KINDS.filter((k) => s.tests[k])
  return (
    <aside className="detail">
      <div className="eyebrow">Selected · {layer?.label.split(' · ')[0]}</div>
      <h2>
        {s.group && <span className="muted">{s.group.split(' · ')[0]} </span>}
        {s.name}
      </h2>
      {s.path && <div className="mono muted small">{s.path}</div>}
      {s.blurb && <p className="blurb">{s.blurb}</p>}

      <div className="facts">
        {kinds.length === 0 && <div className="muted">No tests found for this surface.</div>}
        {kinds.map((k) => (
          <div key={k} className="fact">
            <span className="fact-label">{KIND_LABEL[k]}</span>
            <b>{fmt(s.tests[k]!)}</b>
            {s.files?.[k] != null && <span className="muted small">{plural(s.files[k]!, 'file')}</span>}
            {drift?.[k] != null && <span className={`drift ${drift[k]! > 0 ? 'up' : 'down'}`}>{signed(drift[k]!)}</span>}
          </div>
        ))}
      </div>

      {s.gaps?.map((g) => (
        <div key={g.text} className="gap-bar">
          <div className="gap-bar-head">
            <span>{g.text}</span>
            <b>
              {fmt(g.missing)} of {fmt(g.of)}
            </b>
          </div>
          <div className="meter">
            <span style={{ width: `${100 - (g.missing / g.of) * 100}%` }} />
          </div>
        </div>
      ))}

      {s.features && s.features.length > 0 && (
        <>
          <div className="section-head">
            Features <span className="muted">{s.features.length}</span>
          </div>
          <table className="table">
            <thead>
              <tr>
                <th>Feature</th>
                <th>Unit</th>
                <th>Smoke</th>
                <th>Regr</th>
                <th>Screens</th>
              </tr>
            </thead>
            <tbody>
              {s.features.map((f) => (
                <tr key={f.name}>
                  <td>{f.name}</td>
                  <td className={f.unit ? '' : 'zero'}>{fmt(f.unit)}</td>
                  <td className={f.smoke === 'stub' ? 'stub' : f.smoke ? '' : 'zero'}>{f.smoke === 'stub' ? '1 stub' : fmt(f.smoke)}</td>
                  <td className={f.regression ? '' : 'zero'}>{fmt(f.regression)}</td>
                  <td>{f.screens}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}

      {s.specs && s.specs.length > 0 && (
        <>
          <div className="section-head">
            Playwright specs <span className="muted">{s.specs.length}</span>
          </div>
          <ul className="specs">
            {s.specs.slice(0, 50).map((sp) => (
              <li key={sp.path}>
                <span className="play" aria-hidden="true">
                  ▶
                </span>
                <span className="mono">{sp.path}</span>
                <span className="muted small">
                  {sp.kind} · {plural(sp.tests, 'test')}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}

      <div className="run-row">
        <button type="button" className="btn primary" disabled title="Running specs comes next">
          ▶ Run {s.name} specs
        </button>
        <span className="muted small">On: {runTarget === 'uat' ? 'UAT' : 'Local'}</span>
      </div>
      <p className="muted small">No results yet. This snapshot only knows which tests exist. Run a spec and its path lights up on the map with pass or fail.</p>
    </aside>
  )
}
