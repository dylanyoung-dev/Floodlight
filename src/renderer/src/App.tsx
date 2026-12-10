import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Drift, Kind, RepoConfig, Settings, Snapshot } from '../../shared/types'
import Sidebar, { type View } from './components/Sidebar'
import TopBar from './components/TopBar'
import Summary from './components/Summary'
import CoverageMap from './components/CoverageMap'
import DetailPanel from './components/DetailPanel'
import SettingsView from './components/SettingsView'
import SetupView from './components/SetupView'
import UpdateBanner from './components/UpdateBanner'
import Welcome from './components/Welcome'

export default function App(): JSX.Element {
  const [view, setView] = useState<View>('map')
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null)
  const [drift, setDrift] = useState<Drift | null>(null)
  const [settings, setSettings] = useState<Settings | null>(null)
  const [config, setConfig] = useState<RepoConfig | null>(null) // the current repo's setup
  const [loaded, setLoaded] = useState(false)
  const [kind, setKind] = useState<Kind | 'all'>('all')
  const [selected, setSelected] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const autoRead = useRef<string | null>(null) // repo last read automatically, so a failure isn't retried in a loop

  const showSnapshot = (r: { snapshot: Snapshot | null; drift: Drift | null }): void => {
    setSnapshot(r.snapshot)
    setDrift(r.drift)
    setSelected((id) => (r.snapshot?.surfaces.some((s) => s.id === id) ? id : (r.snapshot?.surfaces[0]?.id ?? null)))
  }

  useEffect(() => {
    void Promise.all([window.floodlight.getSnapshot(), window.floodlight.getSettings(), window.floodlight.getRepoConfig()]).then(([r, s, c]) => {
      showSnapshot(r)
      setSettings(s)
      setConfig(c)
      if (s.repoPath && !c) setView('setup')
      setLoaded(true)
    })
  }, [])

  const refresh = useCallback(async () => {
    setBusy(true)
    setError(null)
    const r = await window.floodlight.refreshSnapshot()
    setBusy(false)
    if ('error' in r) return setError(r.error)
    showSnapshot(r)
  }, [])

  // A repo was chosen (on the welcome screen or in Settings): load its setup, or set it up.
  const repoChanged = useCallback(async () => {
    const [s, c, r] = await Promise.all([window.floodlight.getSettings(), window.floodlight.getRepoConfig(), window.floodlight.getSnapshot()])
    setSettings(s)
    setConfig(c)
    showSnapshot(r)
    autoRead.current = null
    setView(c ? 'map' : 'setup')
  }, [])

  const chooseRepo = useCallback(async () => {
    if (await window.floodlight.pickRepo()) await repoChanged()
  }, [repoChanged])

  // Set up but not read yet (or the setup just changed): read it.
  const repoPath = settings?.repoPath ?? null
  useEffect(() => {
    if (!loaded || !repoPath || !config || busy || view === 'setup') return
    const fresh = snapshot?.repoPath === repoPath && snapshot.takenAt >= (config.savedAt ?? 0)
    const key = `${repoPath}|${config.savedAt ?? ''}`
    if (fresh || autoRead.current === key) return
    autoRead.current = key
    void refresh()
  }, [loaded, repoPath, config, snapshot, busy, view, refresh])

  const surface = useMemo(() => snapshot?.surfaces.find((s) => s.id === selected) ?? null, [snapshot, selected])

  let body: JSX.Element | null
  if (!loaded) body = <main className="main" />
  else if (view === 'setup' && repoPath)
    body = (
      <SetupView
        key={repoPath}
        repoPath={repoPath}
        existing={config}
        onSaved={(c) => {
          setConfig({ ...c, savedAt: Date.now() })
          autoRead.current = null
          setView('map')
        }}
        onCancel={config ? () => setView('map') : undefined}
      />
    )
  else if (view === 'settings') body = <SettingsView settings={settings} onChooseRepo={chooseRepo} onEditSetup={() => setView('setup')} onChange={setSettings} />
  else if (!repoPath || !config) body = <Welcome onChoose={chooseRepo} onSettings={() => setView('settings')} busy={busy} error={error} />
  else if (!snapshot)
    body = (
      <main className="main">
        <header className="topbar">
          <div className="topbar-title" />
        </header>
        <div className="welcome muted">{error ?? 'Reading repo…'}</div>
      </main>
    )
  else
    body = (
      <main className="main">
        <TopBar snapshot={snapshot} kind={kind} onKind={setKind} busy={busy} onRefresh={refresh} />
        {error && <div className="error-strip">{error}</div>}
        <Summary snapshot={snapshot} />
        <div className="workspace">
          <CoverageMap snapshot={snapshot} drift={drift} kind={kind} selected={selected} onSelect={setSelected} />
          {surface && <DetailPanel surface={surface} drift={drift?.[surface.id]} runTarget={settings?.runTarget ?? 'local'} />}
        </div>
      </main>
    )

  return (
    <div className="app">
      <Sidebar view={view} onView={setView} />
      {body}
      <UpdateBanner />
    </div>
  )
}
