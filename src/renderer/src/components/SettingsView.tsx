import { useEffect, useState } from 'react'
import type { Settings, UpdateState } from '../../../shared/types'
import ClaudeSettings from './ClaudeSettings'
import { lineShow, lineStyle } from '../flow/FlowMap'

interface Props {
  settings: Settings | null
  onChange: (s: Settings) => void
}

// General settings: the same for every project. Each project's own configuration is under
// Project configuration.
export default function SettingsView({ settings, onChange }: Props): JSX.Element {
  const [update, setUpdate] = useState<UpdateState | null>(null)
  useEffect(() => {
    void window.floodlight.getUpdateState().then(setUpdate)
    return window.floodlight.onUpdateState(setUpdate)
  }, [])

  const [style, setStyle] = useState(lineStyle)
  const [show, setShow] = useState(lineShow)
  const pickStyle = (v: typeof style): void => (setStyle(v), localStorage.setItem('floodlight.lineStyle', v))
  const pickShow = (v: typeof show): void => (setShow(v), localStorage.setItem('floodlight.lines', v))

  const setTarget = async (runTarget: Settings['runTarget']): Promise<void> => onChange(await window.floodlight.saveSettings({ runTarget }))

  return (
    <main className="main settings">
      <header className="topbar">
        <div className="topbar-title">
          <h1>Settings</h1>
          <span className="muted">General, for every project</span>
        </div>
      </header>
      <div className="settings-body">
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
          <h3>Layer maps</h3>
          <p className="muted">How lines are drawn on the Audiences and Layers maps.</p>
          <div className="setting-row">
            <span>Lines</span>
            <div className="segmented">
              {(
                [
                  ['curved', 'Curved'],
                  ['straight', 'Straight']
                ] as const
              ).map(([v, label]) => (
                <button key={v} type="button" className={style === v ? 'on' : ''} onClick={() => pickStyle(v)}>
                  {label}
                </button>
              ))}
            </div>
          </div>
          <div className="setting-row">
            <span>Show</span>
            <div className="segmented">
              {(
                [
                  ['focus', 'Links on hover', "Every line grey; a node's own light up when you hover or select it"],
                  ['groups', 'Links between groups', 'One line per pair of groups until you pick something'],
                  ['all', 'All links', 'Every line in colour']
                ] as const
              ).map(([v, label, hint]) => (
                <button key={v} type="button" className={show === v ? 'on' : ''} title={hint} onClick={() => pickShow(v)}>
                  {label}
                </button>
              ))}
            </div>
          </div>
        </section>
        <ClaudeSettings settings={settings} onChange={onChange} />
        <section className="setting">
          <h3>Data</h3>
          <p className="muted">Settings, and each project's configuration (JSON) and snapshots, are kept in Floodlight's data folder on this machine.</p>
          <div className="setting-row">
            <span className="mono">%APPDATA%\floodlight</span>
            <button type="button" className="btn" onClick={() => window.floodlight.openDataFolder()}>
              Open folder
            </button>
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
