import { useEffect, useState } from 'react'
import type { Kind, KindRule, LayerId, RepoConfig, SurfaceConfig } from '../../../shared/types'
import { KIND_LABEL, KINDS, LAYER_NAME, LAYERS } from '../../../shared/types'

interface Props {
  repoPath: string
  existing: RepoConfig | null // null: first setup, start from a detected draft
  onSaved: (config: RepoConfig) => void
  onCancel?: () => void // only when there's a saved setup to go back to
}

const list = (s: string): string[] =>
  s
    .split(',')
    .map((x) => x.trim().replace(/\\/g, '/'))
    .filter(Boolean)

// Review and edit how Floodlight reads a repo. Saved by Floodlight for this repo on this machine;
// nothing is written into the repo.
export default function SetupView({ repoPath, existing, onSaved, onCancel }: Props): JSX.Element {
  const [draft, setDraft] = useState<RepoConfig | null>(existing)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const detect = async (): Promise<void> => {
    setBusy(true)
    setError(null)
    const r = await window.floodlight.detectRepoConfig()
    setBusy(false)
    if ('error' in r) setError(r.error)
    else setDraft(r)
  }
  useEffect(() => {
    if (!existing) void detect()
  }, [existing])

  const save = async (): Promise<void> => {
    if (!draft) return
    await window.floodlight.saveRepoConfig(draft)
    onSaved(draft)
  }

  const setSurface = (i: number, patch: Partial<SurfaceConfig>): void =>
    setDraft((d) => d && { ...d, surfaces: d.surfaces.map((s, j) => (j === i ? { ...s, ...patch } : s)) })
  const removeSurface = (i: number): void => setDraft((d) => d && { ...d, surfaces: d.surfaces.filter((_, j) => j !== i) })
  const addSurface = (): void =>
    setDraft((d) => d && { ...d, surfaces: [...d.surfaces, { id: `surface-${Date.now().toString(36)}`, name: 'New surface', layer: 'internal', paths: [] }] })
  const setRule = (i: number, patch: Partial<KindRule>): void =>
    setDraft((d) => d && { ...d, kindRules: d.kindRules.map((r, j) => (j === i ? { ...r, ...patch } : r)) })
  const removeRule = (i: number): void => setDraft((d) => d && { ...d, kindRules: d.kindRules.filter((_, j) => j !== i) })
  const addRule = (): void => setDraft((d) => d && { ...d, kindRules: [...d.kindRules, { path: '', kind: 'smoke' }] })

  const name = repoPath.split(/[\\/]/).pop()

  return (
    <main className="main">
      <header className="topbar">
        <div className="topbar-title">
          <h1>Set up {name}</h1>
          <span className="mono muted">{repoPath}</span>
        </div>
        <button type="button" className="btn" onClick={detect} disabled={busy} title="Look at the repo again and replace this draft">
          {busy ? 'Looking…' : 'Detect again'}
        </button>
        {onCancel && (
          <button type="button" className="btn" onClick={onCancel}>
            Cancel
          </button>
        )}
        <button type="button" className="btn primary" onClick={save} disabled={!draft || busy}>
          Save and read repo
        </button>
      </header>

      <div className="setup">
        <p className="setup-lede">
          This is what Floodlight found in the repo. Change anything that's wrong, then save. The setup is kept by Floodlight on this machine. Nothing is written into the repo.
        </p>
        {error && <div className="welcome-error">{error}</div>}
        {!draft && busy && <div className="muted">Looking at the repo…</div>}

        {draft && (
          <>
            <section className="setup-section">
              <div className="setup-head">
                <h2>Test kinds</h2>
                <span className="muted">
                  Which folders hold which kind of test. Read from Playwright projects. Anything not covered here gets its kind from its folder name: <span className="mono">regression/</span>, <span className="mono">e2e/</span>, <span className="mono">scripts/</span>, otherwise unit.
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
                          <select className="input" value={r.surface ?? ''} onChange={(e) => setRule(i, { surface: e.target.value || undefined })} title="Which part of the platform these tests exercise">
                            <option value="">Its own folder</option>
                            {draft.surfaces.map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.name}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="muted small">{r.source ?? 'Added by you'}</td>
                        <td>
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

            <section className="setup-section">
              <div className="setup-head">
                <h2>Surfaces</h2>
                <span className="muted">
                  The boxes on the map. A test file belongs to the surface whose folder holds it (the deepest one wins). Datastores and outside services are matched by package instead: any test that imports one counts toward it, as mocked if it <span className="mono">vi.mock()</span>s it.
                </span>
              </div>
              {LAYERS.map((layer) => {
                const rows = draft.surfaces.map((s, i) => ({ s, i })).filter(({ s }) => s.layer === layer.id)
                if (!rows.length) return null
                return (
                  <div key={layer.id} className="setup-layer">
                    <div className="eyebrow">{layer.label.split(' · ')[0]}</div>
                    <table className="table setup-table">
                      <tbody>
                        {rows.map(({ s, i }) => {
                          const byImport = !!s.imports && !s.paths?.length
                          return (
                            <tr key={s.id}>
                              <td className="col-name">
                                <input className="input" value={s.name} onChange={(e) => setSurface(i, { name: e.target.value })} />
                              </td>
                              <td className="col-layer">
                                <select className="input" value={s.layer} onChange={(e) => setSurface(i, { layer: e.target.value as LayerId })}>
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
                                    onChange={(e) => setSurface(i, byImport ? { imports: list(e.target.value) } : { paths: list(e.target.value) })}
                                  />
                                </div>
                              </td>
                              <td className="col-x">
                                <button type="button" className="icon-btn" onClick={() => removeSurface(i)} aria-label={`Remove ${s.name}`}>
                                  ×
                                </button>
                              </td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                )
              })}
              <button type="button" className="btn small-btn" onClick={addSurface}>
                + Add surface
              </button>
            </section>
          </>
        )}
      </div>
    </main>
  )
}
