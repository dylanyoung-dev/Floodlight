import type { Kind, Snapshot } from '../../../shared/types'
import { KINDS, KIND_LABEL } from '../../../shared/types'

interface Props {
  snapshot: Snapshot | null
  kind: Kind | 'all'
  onKind: (k: Kind | 'all') => void
  busy: boolean
  onRefresh: () => void
}

export default function TopBar({ snapshot, kind, onKind, busy, onRefresh }: Props): JSX.Element {
  return (
    <header className="topbar">
      <div className="topbar-title">
        <h1>Coverage map</h1>
        {snapshot && (
          <span className="mono muted">
            {snapshot.repo}
            {snapshot.branch && ` · ${snapshot.branch}`}
            {snapshot.commit && ` @ ${snapshot.commit}`}
          </span>
        )}
        <span className="pill">{snapshot?.sample ? 'Sample data · choose a repo in Settings' : 'Static parse · no tests run'}</span>
      </div>
      <div className="segmented" role="tablist" aria-label="Test kind">
        {(['all', ...KINDS] as const).map((k) => (
          <button key={k} type="button" role="tab" aria-selected={kind === k} className={kind === k ? 'on' : ''} onClick={() => onKind(k)}>
            {k === 'all' ? 'All kinds' : KIND_LABEL[k]}
          </button>
        ))}
      </div>
      <button type="button" className="btn primary" onClick={onRefresh} disabled={busy}>
        {busy ? 'Reading repo…' : 'Refresh from repo'}
      </button>
    </header>
  )
}
