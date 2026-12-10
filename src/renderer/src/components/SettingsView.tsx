import { useEffect, useState } from 'react'
import type { Settings, UpdateState } from '../../../shared/types'

interface Props {
  settings: Settings | null
  onChange: (s: Settings) => void
  onChooseRepo: () => void
  onEditSetup: () => void
}

export default function SettingsView({ settings, onChange, onChooseRepo, onEditSetup }: Props): JSX.Element {
  const [update, setUpdate] = useState<UpdateState | null>(null)
  useEffect(() => {
    void window.floodlight.getUpdateState().then(setUpdate)
    return window.floodlight.onUpdateState(setUpdate)
  }, [])

  const setTarget = async (runTarget: Settings['runTarget']): Promise<void> => onChange(await window.floodlight.saveSettings({ runTarget }))

  return (
    <main className="main settings">
      <header className="topbar">
        <div className="topbar-title">
          <h1>Settings</h1>
        </div>
      </header>
      <div className="settings-body">
        <section className="setting">
          <h3>Repo</h3>
          <p className="muted">The repo Floodlight reads. Its setup (surfaces, layers and test kinds) is kept by Floodlight on this machine, not in the repo.</p>
          <div className="setting-row">
            <span className="mono">{settings?.repoPath ?? 'None chosen'}</span>
            <span className="setting-actions">
              {settings?.repoPath && (
                <button type="button" className="btn" onClick={onEditSetup}>
                  Edit setup
                </button>
              )}
              <button type="button" className="btn" onClick={onChooseRepo}>
                Choose…
              </button>
            </span>
          </div>
        </section>
        <section className="setting">
          <h3>Run specs on</h3>
          <div className="segmented">
            {(['local', 'uat'] as const).map((t) => (
              <button key={t} type="button" className={settings?.runTarget === t ? 'on' : ''} onClick={() => setTarget(t)}>
                {t === 'uat' ? 'UAT' : 'Local'}
              </button>
            ))}
          </div>
        </section>
        <section className="setting">
          <h3>About</h3>
          <div className="setting-row">
            <span>
              Floodlight {update?.version}
              <span className="muted"> · {updateText(update)}</span>
            </span>
            <button type="button" className="btn" disabled={update?.status === 'dev'} onClick={() => window.floodlight.checkForUpdates().then(setUpdate)}>
              Check for updates
            </button>
          </div>
        </section>
      </div>
    </main>
  )
}

function updateText(u: UpdateState | null): string {
  switch (u?.status) {
    case 'dev':
      return 'development build, updates off'
    case 'checking':
      return 'checking…'
    case 'downloading':
      return `downloading ${u.available ?? ''} (${u.percent ?? 0}%)`
    case 'ready':
      return `${u.available} ready, restart to install`
    case 'error':
      return `couldn't check: ${u.error}`
    default:
      return 'up to date'
  }
}
