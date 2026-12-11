import { useEffect, useMemo, useState } from 'react'
import type { Kind, KindRule, LayerId, ProjectConfig, RepoRef, SectionConfig, Tech } from '../../../shared/types'
import { KIND_LABEL, KINDS, LAYER_NAME, LAYERS } from '../../../shared/types'
import TechPicker from './TechPicker'

type Tab = 'general' | 'sections' | 'kinds' | 'json'

interface Props {
  project: ProjectConfig
  onSaved: (config: ProjectConfig) => void
  onDeleted: () => void
}

const list = (s: string): string[] =>
  s
    .split(',')
    .map((x) => x.trim().replace(/\\/g, '/'))
    .filter(Boolean)

// One project's configuration. Saved by Floodlight as JSON (projects\<id>\config.json); nothing is
// written into the repo.
export default function ProjectConfigView({ project, onSaved, onDeleted }: Props): JSX.Element {
  const [tab, setTab] = useState<Tab>('general')
  const [draft, setDraft] = useState<ProjectConfig>(project)
  const [json, setJson] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  useEffect(() => setDraft(project), [project])

  // The read's guesses at what each section is, offered in the picker.
  const [guesses, setGuesses] = useState<Record<string, Tech>>({})
  useEffect(() => {
    void window.floodlight.getSnapshot().then(({ snapshot }) => {
      if (snapshot?.project !== project.id) return
      setGuesses(Object.fromEntries(snapshot.surfaces.filter((x) => x.techGuess).map((x) => [x.id, x.techGuess!])))
    })
  }, [project.id])
  const dirty = useMemo(() => JSON.stringify(draft) !== JSON.stringify(project), [draft, project])
  const repo = draft.repos[0]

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

  const detect = async (): Promise<void> => {
    setBusy(true)
    setError(null)
    const r = await window.floodlight.detectProject()
    setBusy(false)
    if ('error' in r) return setError(r.error)
    const added = r.sections.length - draft.sections.length
    setDraft(r)
    setNotice(added > 0 ? `Found ${added} new ${added === 1 ? 'section' : 'sections'} in the repo, turned off. See “More found in the repo”.` : 'Nothing new in the repo.')
    setTab('sections')
  }

  const remove = async (): Promise<void> => {
    if (!window.confirm(`Remove the project "${project.name}" from Floodlight? Its configuration and snapshots are deleted. The repo isn't touched.`)) return
    await window.floodlight.deleteProject(project.id)
    onDeleted()
  }

  // ---- editing helpers ----
  const setRepo = (patch: Partial<RepoRef>): void => setDraft((d) => ({ ...d, repos: d.repos.map((r, i) => (i === 0 ? { ...r, ...patch } : r)) }))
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

  return (
    <main className="main">
      <header className="topbar">
        <div className="topbar-title">
          <h1>{draft.name}</h1>
          <span className="muted">Project configuration</span>
          {dirty && <span className="pill warn">Unsaved changes</span>}
        </div>
        <button type="button" className="btn" onClick={detect} disabled={busy} title="Look at the repo again; keeps your changes and adds anything new, turned off">
          Detect again
        </button>
        <button type="button" className="btn" onClick={() => setDraft(project)} disabled={!dirty || busy}>
          Discard
        </button>
        <button type="button" className="btn primary" onClick={save} disabled={busy || (tab !== 'json' && !dirty)}>
          {busy ? 'Saving…' : 'Save'}
        </button>
      </header>

      <div className="tabs" role="tablist">
        {(
          [
            ['general', 'General'],
            ['sections', `Sections · ${onMap.length}`],
            ['kinds', 'Test kinds'],
            ['json', 'JSON']
          ] as [Tab, string][]
        ).map(([t, label]) => (
          <button key={t} type="button" role="tab" aria-selected={tab === t} className={tab === t ? 'on' : ''} onClick={() => openTab(t)}>
            {label}
          </button>
        ))}
      </div>

      <div className="setup">
        {error && <pre className="welcome-error">{error}</pre>}
        {notice && !error && <div className="notice">{notice}</div>}

        {tab === 'general' && repo && (
          <>
            <section className="setup-section form">
              <label className="field">
                <span>Project name</span>
                <input className="input" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
              </label>
            </section>
            <section className="setup-section form">
              <div className="setup-head">
                <h2>Repo</h2>
                <span className="muted">One repo per project for now. A project will be able to span several repos later.</span>
              </div>
              <label className="field">
                <span>Repo name</span>
                <input className="input" value={repo.name} onChange={(e) => setRepo({ name: e.target.value })} />
              </label>
              <label className="field">
                <span>Folder</span>
                <div className="field-row">
                  <input className="input mono" value={repo.path} onChange={(e) => setRepo({ path: e.target.value })} />
                  <button
                    type="button"
                    className="btn"
                    onClick={async () => {
                      const info = await window.floodlight.pickFolder()
                      if (info) setRepo({ path: info.path, git: { remote: repo.git.remote || info.git.remote, branch: repo.git.branch || info.git.branch } })
                    }}
                  >
                    Browse…
                  </button>
                </div>
              </label>
              <div className="field-pair">
                <label className="field">
                  <span>Git remote</span>
                  <input className="input mono" value={repo.git.remote ?? ''} onChange={(e) => setRepo({ git: { ...repo.git, remote: e.target.value || undefined } })} placeholder="https://github.com/org/repo.git" />
                </label>
                <label className="field narrow">
                  <span>Branch</span>
                  <input className="input mono" value={repo.git.branch ?? ''} onChange={(e) => setRepo({ git: { ...repo.git, branch: e.target.value || undefined } })} placeholder="checked out" />
                </label>
              </div>
            </section>
            <section className="setup-section">
              <div className="setting-row">
                <span>
                  Configuration file <span className="muted small">· JSON, kept by Floodlight</span>
                </span>
                <button type="button" className="btn" onClick={() => window.floodlight.openProjectFile()}>
                  Open in editor
                </button>
              </div>
              <div className="setting-row danger">
                <span>Remove this project from Floodlight. The repo isn’t touched.</span>
                <button type="button" className="btn" onClick={remove}>
                  Remove project
                </button>
              </div>
            </section>
          </>
        )}

        {tab === 'sections' && (
          <>
            <section className="setup-section">
              <div className="setup-head">
                <h2>On the map</h2>
                <span className="muted">
                  A test file belongs to the section whose folder holds it (the deepest one wins). Sections matched by package count every test that imports the package, as mocked when the test{' '}
                  <span className="mono">vi.mock()</span>s it.
                </span>
              </div>
              {LAYERS.map((layer) => {
                const rows = onMap.filter((s) => s.layer === layer.id)
                if (!rows.length) return null
                return (
                  <div key={layer.id} className="setup-layer">
                    <div className="eyebrow">{layer.label.split(' · ')[0]}</div>
                    <table className="table setup-table">
                      <tbody>
                        {rows.map((s) => (
                          <SectionRow key={s.id} s={s} guess={guesses[s.id]} onChange={(p) => setSection(s.id, p)} onRemove={() => removeSection(s.id)} onHide={() => setSection(s.id, { enabled: false })} />
                        ))}
                      </tbody>
                    </table>
                  </div>
                )
              })}
              <button type="button" className="btn small-btn" onClick={addSection}>
                + Add section
              </button>
            </section>

            {more.length > 0 && (
              <section className="setup-section">
                <div className="setup-head">
                  <h2>More found in the repo · {more.length}</h2>
                  <span className="muted">Smaller parts Floodlight found but left off the map. Add the ones you want to see. A folder section takes its tests from the section above it (the deepest folder wins).</span>
                </div>
                {moreGroups.map((g) => (
                  <div key={g} className="setup-layer">
                    <div className="eyebrow">{g}</div>
                    <div className="more-list">
                      {more
                        .filter((s) => (s.group ?? LAYER_NAME[s.layer]) === g)
                        .map((s) => (
                          <button key={s.id} type="button" className="more-chip" onClick={() => setSection(s.id, { enabled: true })} title={(s.paths ?? s.imports ?? []).join(', ')}>
                            + {s.name}
                          </button>
                        ))}
                    </div>
                  </div>
                ))}
              </section>
            )}
          </>
        )}

        {tab === 'kinds' && (
          <section className="setup-section">
            <div className="setup-head">
              <h2>Test kinds</h2>
              <span className="muted">
                Which folders hold which kind of test, read from Playwright projects. Anything not covered gets its kind from its folder name: <span className="mono">regression/</span>, <span className="mono">e2e/</span>, <span className="mono">harness/</span>,{' '}
                <span className="mono">scripts/</span>, otherwise unit.
              </span>
            </div>
            {draft.kindRules.length === 0 && <div className="muted">No Playwright projects found.</div>}
            {draft.kindRules.length > 0 && (
              <table className="table setup-table">
                <thead>
                  <tr>
                    <th>Folder</th>
                    <th>Kind</th>
                    <th>Counts toward</th>
                    <th>Found in</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {draft.kindRules.map((r, i) => (
                    <tr key={i}>
                      <td>
                        <input className="input mono" value={r.path} placeholder="e2e/specs/smoke" onChange={(e) => setRule(i, { path: e.target.value.replace(/\\/g, '/') })} />
                      </td>
                      <td>
                        <select className="input" value={r.kind} onChange={(e) => setRule(i, { kind: e.target.value as Kind })}>
                          {KINDS.map((k) => (
                            <option key={k} value={k}>
                              {KIND_LABEL[k]}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td>
                        <select className="input" value={r.section ?? ''} onChange={(e) => setRule(i, { section: e.target.value || undefined })} title="Which section these tests exercise">
                          <option value="">Its own folder</option>
                          {onMap.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.name}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="muted small">{r.source ?? 'Added by you'}</td>
                      <td className="col-x">
                        <button type="button" className="icon-btn" onClick={() => removeRule(i)} aria-label="Remove">
                          ×
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            <button type="button" className="btn small-btn" onClick={addRule}>
              + Add folder
            </button>
          </section>
        )}

        {tab === 'json' && (
          <section className="setup-section">
            <div className="setup-head">
              <h2>JSON</h2>
              <span className="muted">The whole project configuration. Edit it here and save, or open the file in your editor. Floodlight checks it before saving.</span>
            </div>
            <textarea className="json-editor mono" spellCheck={false} value={json} onChange={(e) => setJson(e.target.value)} />
            <div>
              <button type="button" className="btn small-btn" onClick={() => window.floodlight.openProjectFile()}>
                Open in editor
              </button>
            </div>
          </section>
        )}
      </div>
    </main>
  )
}

function SectionRow({ s, guess, onChange, onRemove, onHide }: { s: SectionConfig; guess?: Tech; onChange: (p: Partial<SectionConfig>) => void; onRemove: () => void; onHide: () => void }): JSX.Element {
  const byImport = !!s.imports && !s.paths?.length
  return (
    <tr>
      <td className="col-name">
        <input className="input" value={s.name} onChange={(e) => onChange({ name: e.target.value })} />
      </td>
      <td className="col-layer">
        <select className="input" value={s.layer} onChange={(e) => onChange({ layer: e.target.value as LayerId })}>
          {LAYERS.map((l) => (
            <option key={l.id} value={l.id}>
              {LAYER_NAME[l.id]}
            </option>
          ))}
        </select>
      </td>
      <td>
        <div className="match">
          <span className="match-tag">{byImport ? 'packages' : 'folders'}</span>
          <input
            className="input mono"
            value={(byImport ? s.imports : s.paths)?.join(', ') ?? ''}
            placeholder={byImport ? '@clerk/nextjs, stripe' : 'apps/web, packages/ui'}
            onChange={(e) => onChange(byImport ? { imports: list(e.target.value) } : { paths: list(e.target.value) })}
          />
        </div>
      </td>
      <td className="col-tech">
        <TechPicker value={s.tech} guess={guess} onChange={(tech) => onChange({ tech })} />
      </td>
      <td className="col-src muted small">{s.source === 'user' ? 'yours' : 'found'}</td>
      <td className="col-x">
        {s.source === 'detected' ? (
          <button type="button" className="icon-btn" onClick={onHide} aria-label={`Take ${s.name} off the map`} title="Take off the map (keeps it under More found)">
            −
          </button>
        ) : (
          <button type="button" className="icon-btn" onClick={onRemove} aria-label={`Remove ${s.name}`}>
            ×
          </button>
        )}
      </td>
    </tr>
  )
}
