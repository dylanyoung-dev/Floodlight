import type { Pipeline, RepoRef } from '../../../shared/types'
import { PIPELINE_KINDS } from '../flow/ArchView'
import { PipelineIcon } from '../flow/archNodes'
import { webUrl } from './TopBar'

interface Props {
  pipeline: Pipeline
  repo?: RepoRef
  names: Map<string, string> // node id → name
  onPick: (id: string) => void // select a node it touches
}

// A CI/CD workflow, selected in the CI/CD view: when it runs, its jobs in order, what it ships, what it touches.
export default function PipelinePanel({ pipeline: p, repo, names, onPick }: Props): JSX.Element {
  const web = webUrl(repo?.git.remote)
  const branch = repo?.git.branch
  const open = (url: string): void => void window.floodlight.openExternal(url)
  const touches = p.touches.map((id) => ({ id, name: names.get(id) ?? id })).sort((a, b) => a.name.localeCompare(b.name))
  return (
    <aside className="detail pipeline-panel">
      <div className="detail-head">
        <div className="detail-top">
          <span className="detail-eyebrow">Selected · workflow</span>
        </div>
        <h2>
          <PipelineIcon kind={PIPELINE_KINDS[p.kind]} size={22} /> {p.name}
        </h2>
        <div className="tech-chips">
          <span className={`pl-chip ${p.kind}`}>{PIPELINE_KINDS[p.kind]}</span>
          {p.deploys.map((d) => (
            <span key={d} className={`pl-chip${d.endsWith('preview') ? '' : ' ship'}`}>
              {d}
            </span>
          ))}
        </div>
        <span className="detail-sub mono">{p.file}</span>
        {web && (
          <div className="pl-links">
            <button type="button" className="link-btn" onClick={() => open(`${web}/blob/${branch ?? 'HEAD'}/${p.file}`)}>
              Open the file ↗
            </button>
            <button type="button" className="link-btn" onClick={() => open(`${web}/actions/workflows/${p.file.replace(/^.*\//, '')}`)}>
              Its runs ↗
            </button>
          </div>
        )}
      </div>

      <section className="pl-section">
        <h3>Runs on</h3>
        <ul className="pl-list">{p.triggers.length ? p.triggers.map((t) => <li key={t}>{t}</li>) : <li className="muted">No triggers found</li>}</ul>
      </section>

      <section className="pl-section">
        <h3>Jobs</h3>
        <ol className="pl-jobs">
          {p.jobs.map((j) => (
            <li key={j.id}>
              <b>{j.name}</b>
              {j.needs.length > 0 && <span className="muted"> after {j.needs.map((n) => p.jobs.find((x) => x.id === n)?.name ?? n).join(', ')}</span>}
              {j.calls && <span className="muted"> · runs {j.calls.replace(/^.*\//, '')}</span>}
              {j.deploys.map((d) => (
                <span key={d} className={`pl-chip small${d.endsWith('preview') ? '' : ' ship'}`}>
                  {d}
                </span>
              ))}
            </li>
          ))}
        </ol>
      </section>

      <section className="pl-section">
        <h3>
          Touches <span className="muted">{p.everything ? 'every change' : touches.length}</span>
        </h3>
        {p.everything ? (
          <p className="muted small">It runs on any change in the repo (no paths filter narrows it), so it touches every node.</p>
        ) : touches.length ? (
          <div className="pl-touches">
            {touches.map((t) => (
              <button key={t.id} type="button" className="pl-touch" onClick={() => onPick(t.id)}>
                {t.name}
              </button>
            ))}
          </div>
        ) : (
          <p className="muted small">No node's folder matches what it watches or works in.</p>
        )}
      </section>

      {p.paths.length > 0 && (
        <section className="pl-section">
          <h3>Watches</h3>
          <ul className="pl-paths mono">
            {p.paths.map((x) => (
              <li key={x} className={x.startsWith('!') ? 'muted' : ''}>
                {x}
              </li>
            ))}
          </ul>
        </section>
      )}
    </aside>
  )
}
