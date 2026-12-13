import { configuredEnvironments, environmentsOf } from '../../../shared/environments'
import ExtensionsDirectory from './ExtensionsDirectory'
import EnvironmentsEditor from './EnvironmentsEditor'
import DeploymentsEditor from './DeploymentsEditor'
import { useEffect, useMemo, useState } from 'react'
import { ExternalLink, Minus, Plus, X } from 'lucide-react'
import WorkspacePanel from './WorkspacePanel'
import { DELETE_ASK, DESTROY_ASK } from './WorkspacesPage'
import PageHeader from './PageHeader'
import { Note, PageBody, Row, Rows, Section } from './page'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { NativeSelect } from '@/components/ui/native-select'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Textarea } from '@/components/ui/textarea'
import type { Kind, KindRule, LayerId, ProjectConfig, SectionConfig, Tech } from '../../../shared/types'
import { KIND_LABEL, KINDS, LAYER_NAME, LAYERS } from '../../../shared/types'
import TechPicker from './TechPicker'
import { plural } from '../util'
import type { SnapshotExtensions } from '../../../shared/extensions'

type Tab = 'general' | 'versions' | 'sections' | 'kinds' | 'environments' | 'deployments' | 'extensions' | 'json'

interface Props {
  project: ProjectConfig
  onSaved: (config: ProjectConfig) => void
  onDeleted: () => void
  configure?: { plugin: string; at: number } | null // open the Extensions tab at this plugin's Configure
}

const list = (s: string): string[] =>
  s
    .split(',')
    .map((x) => x.trim().replace(/\\/g, '/'))
    .filter(Boolean)

// The open workspace: its file, repos and versions (WorkspacePanel), and its nodes, test rules and JSON.
// Saved to the workspace's levels (shared/workspace.ts): edits here are hand edits, kept apart from what
// was mapped from the code.
export default function ProjectConfigView({ project, onSaved, onDeleted, configure }: Props): JSX.Element {
  const [tab, setTab] = useState<Tab>(configure ? 'extensions' : 'general')
  useEffect(() => void (configure && setTab('extensions')), [configure])
  const [draft, setDraft] = useState<ProjectConfig>(project)
  const [json, setJson] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  useEffect(() => setDraft(project), [project])

  // The read's guesses at what each section is, offered in the picker.
  const [guesses, setGuesses] = useState<Record<string, Tech>>({})
  const [lastRead, setLastRead] = useState<SnapshotExtensions | undefined>()
  useEffect(() => {
    void window.floodlight.getSnapshot().then(({ snapshot }) => {
      if (snapshot?.project !== project.id) return
      setGuesses(Object.fromEntries(snapshot.surfaces.filter((x) => x.techGuess).map((x) => [x.id, x.techGuess!])))
      setLastRead(snapshot.ext)
    })
  }, [project.id])
  const dirty = useMemo(() => JSON.stringify(draft) !== JSON.stringify(project), [draft, project])

  const openTab = (t: Tab): void => {
    if (t === 'json') setJson(JSON.stringify(draft, null, 2))
    setError(null)
    setTab(t)
  }

  const save = async (): Promise<void> => {
    setBusy(true)
    setError(null)
    const r = tab === 'json' ? await window.floodlight.saveProjectJson(json) : await window.floodlight.saveProject(draft)
    setBusy(false)
    if ('error' in r) return setError(r.error)
    setDraft(r.config)
    if (tab === 'json') setJson(JSON.stringify(r.config, null, 2))
    setNotice('Saved. The map reads the repo again with this configuration.')
    onSaved(r.config)
  }

  const remove = async (): Promise<void> => {
    if (!window.confirm(DELETE_ASK(project.name))) return
    await window.floodlight.deleteProject(project.id)
    onDeleted()
  }
  const destroy = async (): Promise<void> => {
    const file = (await window.floodlight.getWorkspaceState())?.file ?? 'its workspace file'
    if (!window.confirm(DESTROY_ASK(project.name, file))) return
    const r = await window.floodlight.destroyWorkspace(project.id)
    if ('error' in r && r.error) window.alert(r.error)
    onDeleted()
  }

  // ---- editing helpers ----
  const setSection = (id: string, patch: Partial<SectionConfig>): void => setDraft((d) => ({ ...d, sections: d.sections.map((s) => (s.id === id ? { ...s, ...patch } : s)) }))
  const removeSection = (id: string): void => setDraft((d) => ({ ...d, sections: d.sections.filter((s) => s.id !== id) }))
  const addSection = (): void =>
    setDraft((d) => ({ ...d, sections: [...d.sections, { id: `section-${Date.now().toString(36)}`, name: 'New section', layer: 'internal', enabled: true, source: 'user', paths: [] }] }))
  const setRule = (i: number, patch: Partial<KindRule>): void => setDraft((d) => ({ ...d, kindRules: d.kindRules.map((r, j) => (j === i ? { ...r, ...patch } : r)) }))
  const removeRule = (i: number): void => setDraft((d) => ({ ...d, kindRules: d.kindRules.filter((_, j) => j !== i) }))
  const addRule = (): void => setDraft((d) => ({ ...d, kindRules: [...d.kindRules, { path: '', kind: 'smoke' }] }))
  const onMap = draft.sections.filter((s) => s.enabled)
  const more = draft.sections.filter((s) => !s.enabled)
  const moreGroups = [...new Set(more.map((s) => s.group ?? LAYER_NAME[s.layer]))]

  const tabs: [Tab, string][] = [
    ['general', 'General'],
    ['sections', `Sections · ${onMap.length}`],
    ['kinds', 'Test kinds'],
    ['environments', 'Environments'],
    ['deployments', `Deployments${draft.deployments?.length ? ` · ${draft.deployments.length}` : ''}`],
    ['extensions', 'Extensions'],
    ['versions', 'Versions'],
    ['json', 'JSON']
  ]

  return (
    <main className="flex min-h-0 min-w-0 flex-col">
      <PageHeader
        title={draft.name}
        actions={
          <div className="flex items-center gap-2">
            <Button variant="ghost" onClick={() => setDraft(project)} disabled={!dirty || busy}>
              Discard
            </Button>
            <Button onClick={save} disabled={busy || (tab !== 'json' && !dirty)}>
              {busy ? 'Saving…' : 'Save'}
            </Button>
          </div>
        }
      >
        <span className="text-[13px] text-muted-foreground">Workspace</span>
        {dirty && <Badge variant="warn">Unsaved changes</Badge>}
      </PageHeader>

      <Tabs value={tab} onValueChange={(v) => openTab(v as Tab)} className="min-h-0 flex-1 gap-0">
        <div className="border-b px-5 py-2.5">
          <TabsList>
            {tabs.map(([t, label]) => (
              <TabsTrigger key={t} value={t} className="px-3">
                {label}
              </TabsTrigger>
            ))}
          </TabsList>
        </div>

        <PageBody width="wide">
          {error && <pre className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 font-mono text-xs whitespace-pre-wrap text-destructive">{error}</pre>}
          {notice && !error && <div className="rounded-md border border-lime-dim/60 bg-lime-bg px-3 py-2 text-xs text-lime">{notice}</div>}

          <TabsContent value="versions" className="flex flex-col gap-9">
            <WorkspacePanel part="versions" />
          </TabsContent>
          <TabsContent value="general" className="flex flex-col gap-9">
            <Section title="Workspace name">
              <Input className="max-w-md" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
            </Section>
            <WorkspacePanel />
            <Rows className="border-destructive/25">
              <Row label="Delete this workspace" hint="Floodlight forgets it on this device. Its file stays where it is, and other devices keep it.">
                <Button variant="outline" size="sm" onClick={remove}>
                  Delete
                </Button>
              </Row>
              <Row label="Destroy this workspace" hint="Floodlight forgets it and deletes its workspace file, for everyone who opens it from there. Can't be undone.">
                <Button variant="destructive" size="sm" onClick={destroy}>
                  Destroy
                </Button>
              </Row>
            </Rows>
          </TabsContent>

          <TabsContent value="sections" className="flex flex-col gap-9">
            <Section
              title="On the map"
              description={
                <>
                  A test file belongs to the section whose folder holds it (the deepest one wins). Sections matched by package count every test that imports the package, as mocked when the test <code className="font-mono text-text-2">vi.mock()</code>s it.
                </>
              }
            >
              {LAYERS.map((layer) => {
                const rows = onMap.filter((s) => s.layer === layer.id)
                if (!rows.length) return null
                return (
                  <div key={layer.id} className="flex flex-col gap-2">
                    <div className="text-[11px] font-semibold tracking-[0.08em] text-muted-foreground uppercase">{layer.label.split(' · ')[0]}</div>
                    <div className="divide-y rounded-lg border bg-card">
                      {rows.map((s) => (
                        <SectionRow key={s.id} s={s} guess={guesses[s.id]} onChange={(p) => setSection(s.id, p)} onRemove={() => removeSection(s.id)} onHide={() => setSection(s.id, { enabled: false })} />
                      ))}
                    </div>
                  </div>
                )
              })}
              <div>
                <Button variant="outline" size="sm" onClick={addSection}>
                  <Plus />
                  Add section
                </Button>
              </div>
            </Section>

            {more.length > 0 && (
              <Section title={`More found in the repo · ${more.length}`} description="Smaller parts Floodlight found but left off the map. Add the ones you want to see. A folder section takes its tests from the section above it (the deepest folder wins).">
                {moreGroups.map((g) => (
                  <div key={g} className="flex flex-col gap-2">
                    <div className="text-[11px] font-semibold tracking-[0.08em] text-muted-foreground uppercase">{g}</div>
                    <div className="flex flex-wrap gap-1.5">
                      {more
                        .filter((s) => (s.group ?? LAYER_NAME[s.layer]) === g)
                        .map((s) => (
                          <Button key={s.id} variant="outline" size="sm" className="h-7 rounded-full text-muted-2 hover:text-foreground" onClick={() => setSection(s.id, { enabled: true })} title={(s.paths ?? s.imports ?? []).join(', ')}>
                            <Plus className="size-3.5" />
                            {s.name}
                          </Button>
                        ))}
                    </div>
                  </div>
                ))}
              </Section>
            )}
          </TabsContent>

          <TabsContent value="kinds">
            <Section
              title="Test kinds"
              description={
                <>
                  Which folders hold which kind of test, read from Playwright projects. Anything not covered gets its kind from its folder name: <code className="font-mono text-text-2">regression/</code>, <code className="font-mono text-text-2">e2e/</code>,{' '}
                  <code className="font-mono text-text-2">harness/</code>, <code className="font-mono text-text-2">scripts/</code>, otherwise unit.
                </>
              }
            >
              {draft.kindRules.length === 0 ? (
                <Note>No Playwright projects found.</Note>
              ) : (
                <div className="overflow-hidden rounded-lg border bg-card">
                  <table className="w-full text-[13px]">
                    <thead>
                      <tr className="border-b text-left text-[11px] tracking-[0.06em] text-muted-foreground uppercase">
                        <th className="px-3 py-2 font-medium">Folder</th>
                        <th className="px-3 py-2 font-medium">Kind</th>
                        <th className="px-3 py-2 font-medium">Counts toward</th>
                        <th className="px-3 py-2 font-medium">Found in</th>
                        <th className="w-10" />
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {draft.kindRules.map((r, i) => (
                        <tr key={i}>
                          <td className="px-3 py-2">
                            <Input className="font-mono text-xs" value={r.path} placeholder="e2e/specs/smoke" onChange={(e) => setRule(i, { path: e.target.value.replace(/\\/g, '/') })} />
                          </td>
                          <td className="px-3 py-2">
                            <NativeSelect value={r.kind} onChange={(e) => setRule(i, { kind: e.target.value as Kind })}>
                              {KINDS.map((k) => (
                                <option key={k} value={k}>
                                  {KIND_LABEL[k]}
                                </option>
                              ))}
                            </NativeSelect>
                          </td>
                          <td className="px-3 py-2">
                            <NativeSelect value={r.section ?? ''} onChange={(e) => setRule(i, { section: e.target.value || undefined })} title="Which section these tests exercise">
                              <option value="">Its own folder</option>
                              {onMap.map((s) => (
                                <option key={s.id} value={s.id}>
                                  {s.name}
                                </option>
                              ))}
                            </NativeSelect>
                          </td>
                          <td className="px-3 py-2 text-xs text-muted-foreground">{r.source ?? 'Added by you'}</td>
                          <td className="px-2 py-2">
                            <Button variant="ghost" size="icon-sm" onClick={() => removeRule(i)} aria-label="Remove">
                              <X />
                            </Button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <div>
                <Button variant="outline" size="sm" onClick={addRule}>
                  <Plus />
                  Add folder
                </Button>
              </div>
            </Section>
          </TabsContent>

          <TabsContent value="environments" className="flex flex-col gap-9">
            <EnvironmentsEditor
              environments={configuredEnvironments(draft.environments)}
              leftOut={(id) => draft.sections.filter((c) => c.notIn?.includes(id)).length}
              onChange={(environments) =>
                setDraft((d) => {
                  // an environment removed: nothing is left out of it any more
                  const ids = new Set(environments.map((e) => e.id))
                  const keep = <T extends { notIn?: string[] }>(x: T): T => {
                    const notIn = x.notIn?.filter((n) => ids.has(n))
                    return { ...x, notIn: notIn?.length ? notIn : undefined }
                  }
                  return { ...d, environments, sections: d.sections.map(keep), edges: d.edges.map(keep) }
                })
              }
            />
          </TabsContent>

          <TabsContent value="deployments" className="flex flex-col gap-9">
            <DeploymentsEditor project={draft} environments={environmentsOf(draft.environments)} onChange={setDraft} />
          </TabsContent>

          <TabsContent value="extensions" className="flex flex-col gap-9">
            <ExtensionsDirectory
              focus={configure}
              value={draft.extensions}
              onChange={(extensions) => setDraft((d) => ({ ...d, extensions }))}
              stat={(id) => {
                const f = lastRead?.testing?.frameworks.find((x) => x.id === id)
                if (f) return `Last read: ${plural(f.tests, 'test')} in ${plural(f.files, 'file')}`
                if (id === 'pages' && lastRead?.pages) return `Last read: ${plural(lastRead.pages.pages, 'page')}, ${plural(lastRead.pages.apis, 'API route')}`
                return undefined
              }}
            />
          </TabsContent>

          <TabsContent value="json">
            <Section
              title="JSON"
              description="The whole workspace as the map sees it. Edit it here and save, or open the file in your editor. Floodlight checks it before saving."
              action={
                <Button variant="outline" size="sm" onClick={() => window.floodlight.openProjectFile()}>
                  <ExternalLink />
                  Open in editor
                </Button>
              }
            >
              <Textarea className="h-[60vh] resize-none font-mono text-xs leading-relaxed [field-sizing:fixed]" spellCheck={false} value={json} onChange={(e) => setJson(e.target.value)} />
            </Section>
          </TabsContent>
        </PageBody>
      </Tabs>
    </main>
  )
}

function SectionRow({ s, guess, onChange, onRemove, onHide }: { s: SectionConfig; guess?: Tech; onChange: (p: Partial<SectionConfig>) => void; onRemove: () => void; onHide: () => void }): JSX.Element {
  const byImport = !!s.imports && !s.paths?.length
  return (
    <div className="grid grid-cols-[minmax(140px,1.1fr)_150px_minmax(180px,2fr)_auto_44px_36px] items-center gap-2 px-3 py-2">
      <Input value={s.name} onChange={(e) => onChange({ name: e.target.value })} aria-label="Name" />
      <NativeSelect className="w-full" value={s.layer} onChange={(e) => onChange({ layer: e.target.value as LayerId })} aria-label="Layer">
        {LAYERS.map((l) => (
          <option key={l.id} value={l.id}>
            {LAYER_NAME[l.id]}
          </option>
        ))}
      </NativeSelect>
      <div className="flex min-w-0 items-center rounded-md border border-input bg-[var(--c-0e0e0e)] focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/50">
        <span className="shrink-0 border-r border-input px-2 text-[10.5px] tracking-wide text-muted-foreground uppercase">{byImport ? 'packages' : 'folders'}</span>
        <input
          className="h-8 min-w-0 flex-1 bg-transparent px-2 font-mono text-xs outline-none placeholder:text-muted-foreground"
          value={(byImport ? s.imports : s.paths)?.join(', ') ?? ''}
          placeholder={byImport ? '@clerk/nextjs, stripe' : 'apps/web, packages/ui'}
          onChange={(e) => onChange(byImport ? { imports: list(e.target.value) } : { paths: list(e.target.value) })}
        />
      </div>
      <TechPicker value={s.tech} guess={guess} onChange={(tech) => onChange({ tech })} />
      <span className="text-center text-[11px] text-muted-foreground">{s.source === 'user' ? 'yours' : 'found'}</span>
      {s.source === 'detected' ? (
        <Button variant="ghost" size="icon-sm" onClick={onHide} aria-label={`Take ${s.name} off the map`} title="Take off the map (keeps it under More found)">
          <Minus />
        </Button>
      ) : (
        <Button variant="ghost" size="icon-sm" onClick={onRemove} aria-label={`Remove ${s.name}`}>
          <X />
        </Button>
      )}
    </div>
  )
}
