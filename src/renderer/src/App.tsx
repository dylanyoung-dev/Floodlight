import { useCallback, useEffect, useMemo, useState } from 'react'
import type { Drift, Kind, Settings, Snapshot } from '../../shared/types'
import Sidebar, { type View } from './components/Sidebar'
import TopBar from './components/TopBar'
import Summary from './components/Summary'
import CoverageMap from './components/CoverageMap'
import DetailPanel from './components/DetailPanel'
import SettingsView from './components/SettingsView'
import UpdateBanner from './components/UpdateBanner'

export default function App(): JSX.Element {
  const [view, setView] = useState<View>('map')
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null)
  const [drift, setDrift] = useState<Drift | null>(null)
  const [settings, setSettings] = useState<Settings | null>(null)
  const [kind, setKind] = useState<Kind | 'all'>('all')
  const [selected, setSelected] = useState<string | null>('dashboard')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    void window.floodlight.getSnapshot().then((r) => {
      setSnapshot(r.snapshot)
      setDrift(r.drift)
    })
    void window.floodlight.getSettings().then(setSettings)
  }, [])

  const refresh = useCallback(async () => {
    setBusy(true)
    setError(null)
    const r = await window.floodlight.refreshSnapshot()
    setBusy(false)
    if ('error' in r) return setError(r.error)
    setSnapshot(r.snapshot)
    setDrift(r.drift)
    setSelected((id) => (r.snapshot.surfaces.some((s) => s.id === id) ? id : (r.snapshot.surfaces[0]?.id ?? null)))
  }, [])

  const surface = useMemo(() => snapshot?.surfaces.find((s) => s.id === selected) ?? null, [snapshot, selected])

  return (
    <div className="app">
      <Sidebar view={view} onView={setView} />
      {view === 'settings' ? (
        <SettingsView settings={settings} onChange={setSettings} />
      ) : (
        <main className="main">
          <TopBar snapshot={snapshot} kind={kind} onKind={setKind} busy={busy} onRefresh={refresh} />
          {error && <div className="error-strip">{error}</div>}
          {snapshot && <Summary snapshot={snapshot} />}
          <div className="workspace">
            {snapshot && <CoverageMap snapshot={snapshot} drift={drift} kind={kind} selected={selected} onSelect={setSelected} />}
            {surface && <DetailPanel surface={surface} drift={drift?.[surface.id]} runTarget={settings?.runTarget ?? 'local'} />}
          </div>
        </main>
      )}
      <UpdateBanner />
    </div>
  )
}
