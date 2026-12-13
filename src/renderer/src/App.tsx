import { configuredEnvironments, environmentsOf, forEnvironment, pickEnvironment } from '../../shared/environments'
import { EnvironmentStack } from './flow/EnvironmentStack'
import { BarLink, BarPick, BarSep } from './flow/chrome'
import { PagePanel, PagesView, pageKey } from './extensions/pages'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Edge, Pipeline, SectionConfig, Drift, ProjectConfig, ProjectSummary, Settings, Snapshot, WatchState } from '../../shared/types'
import Sidebar, { type View } from './components/Sidebar'
import PageHeader from './components/PageHeader'
import type { GroupBy } from './flow/layout'
import TopBar from './components/TopBar'
import { GapsView } from './components/ListViews'
import Musing from './components/Musing'
import DeploymentPanel from './components/DeploymentPanel'
import { lensById, lensesFor, pagesFor, viewsFor, type Addressing } from './extensions'
import { addressOf, deploymentId, deploymentsOf } from '../../shared/deployments'
import FlowMap from './flow/FlowMap'
import { patchSnapshot } from './flow/patch'
import { partsNoun, snapshotSurface } from './flow/layout'
import DetailPanel from './components/DetailPanel'
import PipelinePanel from './components/PipelinePanel'
import LinkPanel from './components/LinkPanel'
import SchemaView from './components/SchemaView'
import SavedFlowView from './components/SavedFlowView'
import FlowsPage from './components/FlowsPage'
import WorkspacesPage from './components/WorkspacesPage'
import type { SavedFlow } from '../../shared/flows'
import type { SchemaSummary } from '../../shared/schema'
import { BUILTIN_GROUPS, builtinGroupOf } from '../../shared/map'
import SettingsView from './components/SettingsView'
import ProjectConfigView from './components/ProjectConfigView'
import NewProject from './components/NewProject'
import WorkspaceBanner from './components/WorkspaceBanner'
import UpdateBanner from './components/UpdateBanner'
import { ChevronRight, LoaderCircle, TriangleAlert } from 'lucide-react'
import { cn } from '@/lib/utils'

// The column right of the sidebar: a header, then the page.
const MAIN = 'flex min-h-0 min-w-0 flex-col'

export default function App(): JSX.Element {
  const [view, setView] = useState<View>('map')
  // Claude asked for a plugin's connection and the client can't open Floodlight's page: show its Configure.
  const [configure, setConfigure] = useState<{ plugin: string; at: number } | null>(null)
  useEffect(() => window.floodlight.onOpenConfigure((plugin) => (setConfigure({ plugin, at: Date.now() }), setView('project'))), [])
  // Which map: Flow (the main one), CI/CD, or the layer maps. Picked under Map in the sidebar.
  const [mapView, setMapView] = useState<GroupBy>(() => {
    const v = localStorage.getItem('floodlight.view')
    return v === 'layer' || v === 'reach' || v === 'cicd' ? v : 'flow'
  })
  useEffect(() => localStorage.setItem('floodlight.view', mapView), [mapView])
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
    const kept = (id: string | null): boolean => !!r.snapshot && (!!id?.startsWith('group:') || !!snapshotSurface(r.snapshot, id) || !!projectRef.current?.sections.some((c) => c.id === id && c.enabled))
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
    // (A different workspace means the active one changed in the main process, as when Claude calls
    // create_workspace: follow it.)
    const offProject = window.floodlight.onProject((c) => {
      if (c.id !== projectId.current) {
        hadRead.current = false
        setFocus(null)
        void reload()
        return
      }
      projectRef.current = c
      setProject(c)
    })
    return () => (offWatch(), offSnap(), offProject())
  }, [reload])

  const switchProject = async (id: string, then?: View): Promise<void> => {
    await window.floodlight.setActiveProject(id)
    hadRead.current = false
    setFocus(null)
    await reload()
    setView((v) => then ?? (v === 'new-project' || v === 'project' || v === 'workspaces' ? 'map' : v))
  }

  // The environments, top of the stack first, and the one picked on this device: the map shows its nodes.
  const environments = useMemo(() => environmentsOf(project?.environments), [project])
  const environment = pickEnvironment(environments, settings?.environment)
  const pickEnvironmentId = async (id: string): Promise<void> => setSettings(await window.floodlight.saveSettings({ environment: id }))
  const envPick = !configuredEnvironments(project?.environments).length ? null : (
    <EnvironmentStack environments={environments} current={environment} onPick={(id) => void pickEnvironmentId(id)} leftOut={(id) => project?.sections.filter((c) => c.enabled && c.notIn?.includes(id)).length ?? 0} />
  )
  // The read with the configuration applied, so a change made on the map shows before the next read
  // (leaving a node out of this environment, too).
  // A web app's own view: its pages (from Pages), or its parts (the map of what's inside it).
  const [inner, setInner] = useState<'pages' | 'parts'>(() => (localStorage.getItem('floodlight.inner') === 'parts' ? 'parts' : 'pages'))
  useEffect(() => localStorage.setItem('floodlight.inner', inner), [inner])
  const snapshot = useMemo(() => (read && project ? forEnvironment(patchSnapshot(read, project), project, environment.id) : read), [read, project, environment.id])
  // What each extension that ran shows: a lens for the map (one at a time, kept on this device), blocks
  // in the node pane and pages in the sidebar.
  const [lensId, setLensId] = useState(() => localStorage.getItem('floodlight.lens') ?? 'testing')
  useEffect(() => localStorage.setItem('floodlight.lens', lensId), [lensId])
  const lenses = useMemo(() => lensesFor(read), [read])
  const lens = useMemo(() => lensById(read, lensId), [read, lensId])
  const views = useMemo(() => viewsFor(read), [read])
  const pages = useMemo(() => pagesFor(read), [read])
  const focusSurface = focus ? snapshot?.surfaces.find((x) => x.id === focus) : undefined
  const focusConfig = focus ? project?.sections.find((x) => x.id === focus) : undefined
  const focusPages = focusSurface?.ext?.pages?.pages.length ? focusSurface.ext.pages : undefined
  // A page picked on a web app's site map: its details take the pane. Let go when leaving the app.
  const [pickedPage, setPickedPage] = useState<string | null>(null)
  useEffect(() => setPickedPage(null), [focus, inner])
  const openPage = focusPages && inner === 'pages' && pickedPage ? focusPages.pages.find((p) => pageKey(p) === pickedPage) : undefined
  const innerSwitch = (
    <BarPick
      label="Show"
      display={inner === 'pages' ? 'Pages' : 'Parts'}
      value={inner}
      onChange={setInner}
      options={[
        { value: 'pages', label: 'Pages' },
        { value: 'parts', label: 'Parts' }
      ]}
      title="Its pages, or the map of its parts"
    />
  )
  const page = view.startsWith('page:') ? pages.find((p) => `page:${p.id}` === view) : undefined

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

  // A node's address in the picked environment, and the edits to it: its own, its path, its deployment's.
  const addressingFor = (id: string): Addressing | undefined => {
    const c = project?.sections.find((x) => x.id === id)
    if (!project || !c) return undefined
    const env = environment.id
    const at = addressOf(project, c, env)
    const deployment = at?.deployment ?? deploymentsOf(c).flatMap((d) => project.deployments?.filter((x) => x.id === d) ?? [])[0]
    const withEnv = (urls: Record<string, string> | undefined, u: string | undefined): Record<string, string> | undefined => {
      const n = { ...(urls ?? {}) }
      if (u) n[env] = u
      else delete n[env]
      return Object.keys(n).length ? n : undefined
    }
    const node = (f: (x: SectionConfig) => SectionConfig): void => changeConfig((p) => ({ ...p, sections: p.sections.map((x) => (x.id === id ? f(x) : x)) }))
    return {
      url: at?.url,
      from: at?.from,
      deployment,
      own: c.urls?.[env],
      path: c.urlPath,
      onOwn: (u) => node((x) => ({ ...x, urls: withEnv(x.urls, u) })),
      onPath: (path) => node((x) => ({ ...x, urlPath: path })),
      onBase: deployment && ((u) => changeConfig((p) => ({ ...p, deployments: p.deployments?.map((d) => (d.id === deployment.id ? { ...d, urls: withEnv(d.urls, u) } : d)) })))
    }
  }

  const surface = useMemo(() => (snapshot && snapshotSurface(snapshot, selected)) || null, [snapshot, selected])
  // A deployment picked on the map: its group grouped by deployment ("group:Shop"), or inside a provider's
  // box ("group:Vercel/Shop").
  const pickedDeployment = selected?.startsWith('group:') ? project?.deployments?.find((d) => selected === `group:${d.name}` || selected.endsWith(`/${d.name}`)) : undefined
  // The repo's CI/CD workflows (for the CI/CD view), read again whenever the snapshot changes.
  const [pipelines, setPipelines] = useState<Pipeline[]>([])
  useEffect(() => {
    let live = true
    window.floodlight.getPipelines().then((p) => live && setPipelines(p), () => live && setPipelines([]))
    return () => {
      live = false
    }
  }, [snapshot, project?.id, project?.pipelines])
  const pipeline = selected?.startsWith('wf:') ? pipelines.find((p) => p.id === selected) : undefined
  // Links picked by clicking a line in the flow view (or "Details" in a node's Links): their pane opens
  // instead of a node's.
  const [pickedLinks, setPickedLinks] = useState<{ from: string; to: string }[] | null>(null)
  const select = useCallback((id: string | null) => (setPickedLinks(null), setPickedPage(null), setSelected(id)), [])
  const pickLinks = useCallback((l: { from: string; to: string }[]) => (setSelected(null), setPickedLinks(l)), [])
  // Describe a link. One found from the tests becomes one of yours (with its label and mocked flag).
  const editLink = (from: string, to: string, patch: Partial<Edge>): void =>
    changeConfig((c) => {
      const had = c.edges.find((e) => e.from === from && e.to === to)
      if (had) return { ...c, edges: c.edges.map((e) => (e === had ? clean({ ...e, ...patch }) : e)) }
      const auto = snapshot?.edges.find((e) => e.from === from && e.to === to)
      return { ...c, edges: [...c.edges, clean({ from, to, ...(auto?.label ? { label: auto.label } : {}), ...(auto?.mocked ? { mocked: true } : {}), ...patch })] }
    })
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
  // Which nodes have a schema (set by Claude over MCP), and the one whose schema is open: its own level,
  // in place of the map.
  const [schemas, setSchemas] = useState<SchemaSummary[]>([])
  const [schemaOpen, setSchemaOpen] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    const load = (): void => void window.floodlight.getSchemas().then((s) => live && setSchemas(s))
    load()
    const off = window.floodlight.onSchema(load)
    return () => {
      live = false
      off()
    }
  }, [project?.id, snapshot])
  const schemaNodes = useMemo(() => new Set(schemas.map((s) => s.node)), [schemas])

  // Saved flows (Claude saves them with save_flow), the one it showed on the fly (show_flow, not saved),
  // whether the Saved flows page is up (Map → Saved flows), and the flow open in place of the map.
  const [flows, setFlows] = useState<SavedFlow[]>([])
  const [draft, setDraft] = useState<SavedFlow | null>(null)
  const [flowsPage, setFlowsPage] = useState(false)
  const [flowOpen, setFlowOpen] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    const load = (): void => {
      void window.floodlight.getFlows().then((f) => live && setFlows(f))
      void window.floodlight.getDraftFlow().then((d) => live && setDraft(d))
    }
    load()
    // A flow Claude just showed opens at once (one it saved doesn't take over the screen).
    const off = window.floodlight.onFlows((id) => {
      load()
      if (id === 'draft')
        void window.floodlight.getDraftFlow().then((d) => {
          if (!live) return
          if (d) (setView('map'), setFlowsPage(true), setFlowOpen('draft'))
          else setFlowOpen((o) => (o === 'draft' ? null : o))
        })
    })
    return () => {
      live = false
      off()
    }
  }, [project?.id])
  useEffect(() => (setFlowOpen(null), setFlowsPage(false), setSchemaOpen(null)), [project?.id])
  const openFlow = flowOpen === 'draft' ? (draft ?? undefined) : flowOpen ? flows.find((f) => f.id === flowOpen) : undefined
  const saveDraft = (): void =>
    void window.floodlight.saveDraftFlow().then((id) => {
      if (id && flowOpen === 'draft') setFlowOpen(id)
    })
  const favorite = (id: string, on: boolean): void => {
    setFlows((all) => all.map((f) => (f.id === id ? { ...f, favorite: on } : f)))
    void window.floodlight.favoriteFlow(id, on)
  }

  // Opening a node: its own map, or (a database with no map inside) its schema.
  const openMap = useCallback(
    (id: string | null) => {
      if (id && schemaNodes.has(id) && !snapshot?.children?.[id]?.length) return setSchemaOpen(id)
      setFocus(id)
      if (id) setSelected(id)
    },
    [schemaNodes, snapshot]
  )

  let body: JSX.Element
  if (!loaded) body = <main className={MAIN} />
  else if (view === 'settings') body = <SettingsView settings={settings} onChange={setSettings} />
  else if (view === 'workspaces')
    // Shown even when the open workspace can't be (its file is missing): this is where you pick another.
    body = (
      <WorkspacesPage
        projects={projects}
        activeId={project?.id ?? null}
        onOpen={(id) => (id === project?.id ? setView('map') : void switchProject(id, 'map'))}
        onConfigure={(id) => (id === project?.id ? setView('project') : void switchProject(id, 'project'))}
        onNew={() => setView('new-project')}
        onRemoved={() => void reload()}
        onFavorite={(id, on) =>
          void window.floodlight.favoriteWorkspace(id, on).then((r) => {
            if (Array.isArray(r)) setProjects(r)
          })
        }
      />
    )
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
        configure={configure}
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
      <main className={MAIN}>
        <PageHeader title="Architectural map" />
        <div className="grid flex-1 place-items-center overflow-auto px-5 py-10">
          <div className="flex flex-col items-center gap-3 text-center text-[13px] text-muted-foreground">
            {watch.state === 'error' ? <TriangleAlert className="size-6 text-bad" /> : <LoaderCircle className="size-6 animate-spin text-lime" />}
            <span className="max-w-[60ch]">{watch.state === 'error' ? watch.error : <Musing />}</span>
            {watch.state !== 'error' && <span className="text-xs text-[var(--c-555555)]">Reading the repo</span>}
          </div>
        </div>
      </main>
    )
  else
    body = (
      <main className={MAIN}>
        <TopBar
          title={page ? page.title : view === 'gaps' ? 'Gaps' : 'Architectural map'}
          snapshot={snapshot}
          project={project}
          watch={watch}
          onCheck={() => void window.floodlight.checkNow()}
          onTheme={() => void window.floodlight.saveSettings({ theme: document.documentElement.classList.contains('light') ? 'dark' : 'light' }).then(setSettings)}
          onNavigate={setView}
        />
        {page ? (
          <page.Component snapshot={snapshot} project={project} onPick={pick} />
        ) : view === 'gaps' ? (
          <GapsView snapshot={snapshot} onPick={pick} />
        ) : (
          <div
            className={cn(
              'grid min-h-0 flex-1',
              openFlow || schemaOpen || flowsPage ? 'grid-cols-[minmax(0,1fr)]' : 'grid-cols-[minmax(0,1fr)_440px] max-wide:grid-cols-[minmax(0,1fr)_360px] max-[1099px]:grid-cols-[minmax(0,1fr)_300px] min-[2200px]:grid-cols-[minmax(0,1fr)_480px]'
            )}
          >
            {/* A flow, the Saved flows page or a schema has its own pane: it takes the whole width. */}
            {openFlow ? (
              <SavedFlowView
                flow={openFlow}
                snapshot={snapshot}
                project={project}
                onClose={() => setFlowOpen(null)}
                onDeleted={() => setFlowOpen(null)}
                onFavorite={(on) => favorite(openFlow.id, on)}
                onSaveDraft={saveDraft}
                onDiscardDraft={() => void window.floodlight.discardDraftFlow()}
              />
            ) : flowsPage ? (
              <FlowsPage
                flows={flows}
                draft={draft}
                snapshot={snapshot}
                onOpen={setFlowOpen}
                onFavorite={favorite}
                onSaveDraft={saveDraft}
                onDiscardDraft={() => void window.floodlight.discardDraftFlow()}
              />
            ) : schemaOpen ? (
              <SchemaView node={schemaOpen} name={snapshot.surfaces.find((x) => x.id === schemaOpen)?.name ?? schemaOpen} onClose={() => setSchemaOpen(null)} />
            ) : (
            <>
            {focusPages && inner === 'pages' && focusSurface ? (
              <PagesView
                surface={focusSurface}
                pages={focusPages}
                shots={focusSurface.ext?.screenshots}
                shotsOn={views.some((v) => v.id === 'screenshots')}
                environment={environment}
                addressing={focusConfig && addressingFor(focusConfig.id)}
                picked={pickedPage}
                onPick={(p) => setPickedPage(p && pageKey(p))}
                bar={
                  <>
                    <BarLink onClick={() => openMap(null)}>Whole platform</BarLink>
                    <ChevronRight className="size-3 text-[var(--c-555555)]" aria-hidden="true" />
                    <b>{focusSurface.name}</b>
                    <BarSep />
                    {envPick}
                    <BarSep />
                    {innerSwitch}
                  </>
                }
              />
            ) : (
            <FlowMap envPick={focusPages ? (envPick ? <>{envPick}<BarSep />{innerSwitch}</> : innerSwitch) : envPick} snapshot={snapshot} project={project} drift={drift} lens={lens} lenses={lenses} onLens={setLensId} selected={selected} onSelect={select} focus={focus} onFocus={openMap} onConfig={changeConfig} onAdded={setAdded} pipelines={pipelines} groupBy={mapView} pickedLinks={pickedLinks} onPickLinks={pickLinks} schemaNodes={schemaNodes} />
            )}
            {pickedLinks && project && (
              <LinkPanel
                links={pickedLinks.flatMap((l) => snapshot.edges.filter((e) => e.from === l.from && e.to === l.to))}
                names={new Map(snapshot.surfaces.map((x) => [x.id, x.name]))}
                drawn={drawnLines}
                onSelectNode={select}
                onChange={editLink}
                environments={environments}
                notInOf={(from, to) => project.edges.find((e) => e.from === from && e.to === to)?.notIn}
                onUnlink={(from, to) => (changeConfig((c) => ({ ...c, edges: c.edges.filter((e) => !(e.from === from && e.to === to)) })), setPickedLinks(null))}
              />
            )}
            {pipeline && project && (
              <PipelinePanel pipeline={pipeline} repo={project.repos.find((r) => r.id === pipeline.repo)} deployments={new Map((project.deployments ?? []).map((d) => [d.id, d.name]))} environments={new Map(environmentsOf(project.environments).map((e) => [e.id, e.name]))} names={new Map(snapshot.surfaces.map((x) => [x.id, x.name]))} onPick={setSelected} />
            )}
            {!surface && pickedDeployment && project && (
              <DeploymentPanel
                deployment={pickedDeployment}
                project={project}
                environments={environments}
                environment={environment}
                onSelect={select}
                onChange={(d) => {
                  changeConfig((c) => ({ ...c, deployments: c.deployments?.map((x) => (x.id === d.id ? d : x)) }))
                  setSelected(selected!.slice(0, selected!.length - pickedDeployment.name.length) + d.name) // a rename: keep it picked
                }}
              />
            )}
            {openPage && focusSurface && focusPages && (
              <PagePanel
                page={openPage}
                app={focusSurface.name}
                pages={focusPages.pages}
                shot={focusSurface.ext?.screenshots?.base === addressingFor(focusSurface.id)?.url ? focusSurface.ext?.screenshots?.shots.find((x) => x.route === openPage.route) : undefined}
                base={addressingFor(focusSurface.id)?.url}
                environment={environment}
                onPick={(p) => setPickedPage(pageKey(p))}
                onClose={() => setPickedPage(null)}
              />
            )}
            {surface && !openPage && (
              <DetailPanel
                surface={surface}
                views={views}
                environments={environments}
                environment={environment}
                addressing={addressingFor(surface.id)}
                deployments={project.deployments}
                onDeployments={(ids) => changeConfig((c) => ({ ...c, sections: c.sections.map((x) => (x.id === surface.id ? { ...x, deployments: ids.length ? ids : undefined } : x)) }))}
                onNewDeployment={(name) =>
                  changeConfig((c) => {
                    const id = deploymentId(name, (c.deployments ?? []).map((d) => d.id))
                    return { ...c, deployments: [...(c.deployments ?? []), { id, name }], sections: c.sections.map((x) => (x.id === surface.id ? { ...x, deployments: [...deploymentsOf(x), id] } : x)) }
                  })
                }
                onNotIn={(notIn) => changeConfig((c) => ({ ...c, sections: c.sections.map((x) => (x.id === surface.id ? { ...x, notIn: notIn.length ? notIn : undefined } : x)) }))}
                onResources={(resources) => changeConfig((c) => ({ ...c, sections: c.sections.map((x) => (x.id === surface.id ? { ...x, resources: resources.length ? resources : undefined } : x)) }))}
                drift={drift?.[surface.id]}
                inside={focus === surface.id ? undefined : snapshot.children?.[surface.id]}
                others={others}
                onOpen={() => openMap(surface.id)}
                onSelect={setSelected}
                section={project.sections.find((c) => c.id === surface.id)}
                startRename={added === surface.id}
                onRenameStarted={() => setAdded(null)}
                schema={schemas.find((x) => x.node === surface.id)}
                onOpenSchema={() => setSchemaOpen(surface.id)}
                onRole={(role) => changeConfig((c) => ({ ...c, sections: c.sections.map((x) => (x.id === surface.id ? { ...x, role } : x)) }))}
                onCategory={(category) => changeConfig((c) => ({ ...c, sections: c.sections.map((x) => (x.id === surface.id ? { ...x, category } : x)) }))}
                onTech={(tech) => changeConfig((c) => ({ ...c, sections: c.sections.map((x) => (x.id === surface.id ? { ...x, tech } : x)) }))}
                links={
                  project.sections.some((c) => c.id === surface.id) && !focus
                    ? {
                        lines: snapshot.edges,
                        drawn: drawnLines,
                        nodes: linkNodes,
                        onLink: (from, to) => changeConfig((c) => (c.edges.some((e) => e.from === from && e.to === to) ? c : { ...c, edges: [...c.edges, { from, to }] })),
                        onUnlink: (from, to) => changeConfig((c) => ({ ...c, edges: c.edges.filter((e) => !(e.from === from && e.to === to)) })),
                        onDetails: (from, to) => pickLinks([{ from, to }]),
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
            </>
            )}
          </div>
        )}
      </main>
    )

  return (
    <div className="grid h-screen grid-cols-[232px_minmax(0,1fr)] max-wide:grid-cols-[64px_minmax(0,1fr)]">
      <Sidebar view={view} onView={setView} pages={pages} projects={projects} activeId={project?.id ?? null} onSwitch={switchProject} mapView={mapView} onMapView={(v) => (setMapView(v), setFlowOpen(null), setFlowsPage(false), setSchemaOpen(null))} flowsPage={flowsPage} flowCount={flows.length + (draft ? 1 : 0)} onFlowsPage={() => (setFlowsPage(true), setFlowOpen(null))} />
      {body}
      {view !== 'workspaces' && <WorkspaceBanner onChanged={() => void reload()} />}
      <UpdateBanner />
    </div>
  )
}

// A link without its empty fields (a cleared field is left out of the configuration).
function clean(e: Edge): Edge {
  return Object.fromEntries(Object.entries(e).filter(([, v]) => v !== undefined && v !== '' && !(Array.isArray(v) && !v.length))) as unknown as Edge
}
