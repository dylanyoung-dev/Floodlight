import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Drift, ProjectConfig, ProjectSummary, Settings, Snapshot, WatchState } from '../../shared/types'
import Sidebar, { type View } from './components/Sidebar'
import TopBar from './components/TopBar'
import { GapsView } from './components/ListViews'
import TestsTable from './components/TestsTable'
import { webUrl } from './components/TopBar'
import FlowMap from './flow/FlowMap'
import { patchSnapshot } from './flow/patch'
import { partsNoun, snapshotSurface } from './flow/layout'
import DetailPanel from './components/DetailPanel'
import { BUILTIN_GROUPS, builtinGroupOf } from '../../shared/map'
import SettingsView from './components/SettingsView'
import ProjectConfigView from './components/ProjectConfigView'
import NewProject from './components/NewProject'
import UpdateBanner from './components/UpdateBanner'

export default function App(): JSX.Element {
  const [view, setView] = useState<View>('map')
  const [loaded, setLoaded] = useState(false)
  const [settings, setSettings] = useState<Settings | null>(null)
  const [projects, setProjects] = useState<ProjectSummary[]>([])
  const [project, setProject] = useState<ProjectConfig | null>(null) // the active project
  const [read, setRead] = useState<Snapshot | null>(null) // the latest read, as the main process sent it
  const [drift, setDrift] = useState<Drift | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [focus, setFocus] = useState<string | null>(null) // a section whose own map is open
  const [added, setAdded] = useState<string | null>(null) // a section just added on the map: its name is ready to type
  const [watch, setWatch] = useState<WatchState>({ state: 'idle' })
  const projectId = useRef<string | null>(null)
  const projectRef = useRef(project)
  const hadRead = useRef(false)
  projectRef.current = project

  const showSnapshot = (r: { snapshot: Snapshot | null; drift: Drift | null }): void => {
    setRead(r.snapshot)
    setDrift(r.drift)
    // Keep the selection when it's still there, or was just added on the map and the read hasn't caught up.
    const kept = (id: string | null): boolean => !!r.snapshot && (!!snapshotSurface(r.snapshot, id) || !!projectRef.current?.sections.some((c) => c.id === id && c.enabled))
    // Nothing selected (a group may be): stays that way, except on the first read, which picks the first section.
    const first = !hadRead.current
    if (r.snapshot) hadRead.current = true
    setSelected((id) => (kept(id) ? id : id === null && !first ? null : (r.snapshot?.surfaces[0]?.id ?? null)))
    setFocus((id) => (r.snapshot?.children?.[id ?? ''] ? id : null))
  }

  // Everything about the active project, from the main process.
  const reload = useCallback(async () => {
    const [s, list, p, r] = await Promise.all([
      window.floodlight.getSettings(),
      window.floodlight.listProjects(),
      window.floodlight.getProject(),
      window.floodlight.getSnapshot()
    ])
    setSettings(s)
    setProjects(list)
    setProject(p)
    projectId.current = p?.id ?? null
    showSnapshot(r)
    return p
  }, [])

  useEffect(() => {
    void reload().then(() => setLoaded(true))
  }, [reload])

  // The main process watches the project's branch and sends each new read, and what it's doing.
  useEffect(() => {
    void window.floodlight.getWatchState().then(setWatch)
    const offWatch = window.floodlight.onWatchState(setWatch)
    const offSnap = window.floodlight.onSnapshot((r) => {
      if (r.snapshot.project === projectId.current) showSnapshot(r)
    })
    // Claude changed the configuration over MCP: show it, as if it had been changed here.
    const offProject = window.floodlight.onProject((c) => {
      if (c.id !== projectId.current) return
      projectRef.current = c
      setProject(c)
    })
    return () => (offWatch(), offSnap(), offProject())
  }, [])

  const switchProject = async (id: string, then?: View): Promise<void> => {
    await window.floodlight.setActiveProject(id)
    hadRead.current = false
    setFocus(null)
    await reload()
    setView((v) => then ?? (v === 'new-project' || v === 'project' ? 'map' : v))
  }

  // The read with the configuration applied, so a change made on the map shows before the next read.
  const snapshot = useMemo(() => (read && project ? patchSnapshot(read, project) : read), [read, project])

  // A change to the project's configuration from the map or the detail pane: shown at once, then saved,
  // which starts a new read (from the local cache, so it's quick).
  const changeConfig = useCallback((change: (c: ProjectConfig) => ProjectConfig) => {
    const p = projectRef.current
    if (!p) return
    const next = change(p)
    projectRef.current = next
    setProject(next)
    void window.floodlight.saveProject(next).then((r) => {
      if ('error' in r) console.error('Floodlight: saving the configuration failed', r.error)
    })
  }, [])

  const surface = useMemo(() => (snapshot && snapshotSurface(snapshot, selected)) || null, [snapshot, selected])
  // Sections with their own map, for the note under the detail pane.
  // Every node on the map, for linking one to another from the right pane.
  const linkNodes = useMemo(
    () =>
      (snapshot?.surfaces ?? []).map((x) => ({ id: x.id, name: x.name, where: BUILTIN_GROUPS.find((g) => g.id === builtinGroupOf(x.layer, x.audience))?.label ?? x.layer })),
    [snapshot]
  )
  const drawnLines = useMemo(() => new Set((project?.edges ?? []).map((e) => `${e.from}>${e.to}`)), [project])
  const others = useMemo(
    () =>
      Object.entries(snapshot?.children ?? {}).flatMap(([id, kids]) => {
        const p = snapshot?.surfaces.find((s) => s.id === id)
        return p && kids.length ? [{ name: p.name, parts: kids.length, noun: partsNoun(p, kids.length) }] : []
      }),
    [snapshot]
  )
  const pick = useCallback((id: string) => {
    setSelected(id)
    setFocus(null)
    setView('map')
  }, [])
  const openMap = useCallback((id: string | null) => {
    setFocus(id)
    if (id) setSelected(id)
  }, [])

  let body: JSX.Element
  if (!loaded) body = <main className="main" />
  else if (view === 'settings') body = <SettingsView settings={settings} onChange={setSettings} />
  else if (!project || view === 'new-project')
    body = (
      <NewProject
        first={!project}
        onCreated={async () => {
          await reload()
          setView('project') // check what was found
        }}
        onCancel={project ? () => setView('map') : undefined}
      />
    )
  else if (view === 'project')
    body = (
      <ProjectConfigView
        key={project.id}
        project={project}
        onSaved={(c) => {
          setProject(c)
          setProjects((ps) => ps.map((p) => (p.id === c.id ? { ...p, name: c.name } : p)))
        }}
        onDeleted={async () => {
          await reload()
          setView('map')
        }}
      />
    )
  else if (!snapshot)
    body = (
      <main className="main">
        <header className="topbar">
          <div className="topbar-title">
            <h1>Architectural map</h1>
          </div>
        </header>
        <div className="welcome muted">{watch.state === 'error' ? watch.error : 'Reading the repo…'}</div>
      </main>
    )
  else
    body = (
      <main className="main">
        <TopBar
          title={view === 'specs' ? 'Tests' : view === 'gaps' ? 'Gaps' : 'Architectural map'}
          snapshot={snapshot}
          project={project}
          watch={watch}
          onCheck={() => void window.floodlight.checkNow()}
        />
        {view === 'specs' ? (
          <TestsTable snapshot={snapshot} web={webUrl(project.repos[0]?.git.remote)} onPick={pick} />
        ) : view === 'gaps' ? (
          <GapsView snapshot={snapshot} onPick={pick} />
        ) : (
          <div className="workspace">
            <FlowMap snapshot={snapshot} project={project} drift={drift} kind="all" selected={selected} onSelect={setSelected} focus={focus} onFocus={openMap} onConfig={changeConfig} onAdded={setAdded} />
            {surface && (
              <DetailPanel
                surface={surface}
                drift={drift?.[surface.id]}
                inside={focus === surface.id ? undefined : snapshot.children?.[surface.id]}
                others={others}
                onOpen={() => openMap(surface.id)}
                onSelect={setSelected}
                section={project.sections.find((c) => c.id === surface.id)}
                startRename={added === surface.id}
                onRenameStarted={() => setAdded(null)}
                onRole={(role) => changeConfig((c) => ({ ...c, sections: c.sections.map((x) => (x.id === surface.id ? { ...x, role } : x)) }))}
                links={
                  project.sections.some((c) => c.id === surface.id) && !focus
                    ? {
                        lines: snapshot.edges,
                        drawn: drawnLines,
                        nodes: linkNodes,
                        onLink: (from, to) => changeConfig((c) => (c.edges.some((e) => e.from === from && e.to === to) ? c : { ...c, edges: [...c.edges, { from, to }] })),
                        onUnlink: (from, to) => changeConfig((c) => ({ ...c, edges: c.edges.filter((e) => !(e.from === from && e.to === to)) })),
                        onMocked: (from, to, mocked) => changeConfig((c) => ({ ...c, edges: c.edges.map((e) => (e.from === from && e.to === to ? { ...e, mocked: mocked || undefined } : e)) }))
                      }
                    : undefined
                }
                onRename={(name) => changeConfig((c) => ({ ...c, sections: c.sections.map((x) => (x.id === surface.id ? { ...x, name } : x)) }))}
                onRemove={() => {
                  setSelected(null)
                  // One added on the map and never given folders goes; anything else is just taken off the map.
                  changeConfig((c) => ({
                    ...c,
                    sections: c.sections.flatMap((x) => (x.id !== surface.id ? [x] : x.source === 'user' && !x.paths?.length && !x.imports?.length ? [] : [{ ...x, enabled: false }])),
                    edges: c.edges.filter((e) => e.from !== surface.id && e.to !== surface.id)
                  }))
                }}
              />
            )}
          </div>
        )}
      </main>
    )

  return (
    <div className="app">
      <Sidebar view={view} onView={setView} projects={projects} activeId={project?.id ?? null} onSwitch={switchProject} />
      {body}
      <UpdateBanner />
    </div>
  )
}
