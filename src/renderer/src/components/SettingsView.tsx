import { useEffect, useState } from 'react'
import type { Settings, UpdateState } from '../../../shared/types'

interface Props {
  settings: Settings | null
  onChange: (s: Settings) => void
}

export default function SettingsView({ settings, onChange }: Props): JSX.Element {
  const [update, setUpdate] = useState<UpdateState | null>(null)
  useEffect(() => {
    void window.floodlight.getUpdateState().then(setUpdate)
    return window.floodlight.onUpdateState(setUpdate)
  }, [])

  const pick = async (): Promise<void> => {
    const path = await window.floodlight.pickRepo()
    if (path) onChange(await window.floodlight.getSettings())
  }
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
          <p className="muted">The repo Floodlight reads. Add a .floodlight.json at its root to name surfaces, layers and lines; otherwise each app and package becomes a surface.</p>
          <div className="setting-row">
            <span className="mono">{settings?.repoPath ?? 'None chosen, showing sample data'}</span>
            <button type="button" className="btn" onClick={pick}>
              Choose…
            </button>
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
