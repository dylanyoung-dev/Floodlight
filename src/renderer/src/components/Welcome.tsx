interface Props {
  onChoose: () => void // pick a folder now
  onSettings: () => void
  busy: boolean
  error: string | null
}

// First-launch screen, shown until a repo is chosen.
export default function Welcome({ onChoose, onSettings, busy, error }: Props): JSX.Element {
  return (
    <main className="main">
      <header className="topbar">
        <div className="topbar-title" />
      </header>
      <div className="welcome">
        <div className="welcome-card">
          <div className="welcome-lamp" aria-hidden="true">
            <span className="lamp" />
            <span className="beam" />
          </div>
          <h1>Welcome to Floodlight</h1>
          <p className="welcome-lede">See which parts of your platform are tested, how, and what changed since last time.</p>
          <ol className="welcome-steps">
            <li>
              <b>Choose a repo.</b> Floodlight reads it where it is on this machine. Nothing is uploaded.
            </li>
            <li>
              <b>It finds the tests.</b> Unit, smoke, regression, e2e and tooling tests, counted for each app and package. No tests are run.
            </li>
            <li>
              <b>Refresh to see drift.</b> Each refresh is compared with the last, so coverage that moved shows on the map.
            </li>
          </ol>
          {error && <div className="welcome-error">{error}</div>}
          <div className="welcome-actions">
            <button type="button" className="btn primary" onClick={onChoose} disabled={busy}>
              {busy ? 'Reading repo…' : 'Choose a repo…'}
            </button>
            <button type="button" className="btn" onClick={onSettings}>
              Open Settings
            </button>
          </div>
          <p className="muted small">
            After you choose a repo, Floodlight drafts a setup from it (apps, packages, Playwright projects and the services it uses) for you to check. The setup stays in Floodlight; nothing is written into the repo.
          </p>
        </div>
      </div>
    </main>
  )
}
