import { useState } from 'react'
import type { FolderInfo, ProjectConfig } from '../../../shared/types'

interface Props {
  onCreated: (config: ProjectConfig) => void
  onCancel?: () => void
  first?: boolean // no projects yet: this is the welcome
}

// A new project: a name, and its repo: a folder on this machine, a name for it, and its git remote.
// Today one repo per project (usually a monorepo).
export default function NewProject({ onCreated, onCancel, first }: Props): JSX.Element {
  const [name, setName] = useState('')
  const [folder, setFolder] = useState<FolderInfo | null>(null)
  const [repoName, setRepoName] = useState('')
  const [remote, setRemote] = useState('')
  const [branch, setBranch] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const browse = async (): Promise<void> => {
    const info = await window.floodlight.pickFolder()
    if (!info) return
    setFolder(info)
    setError(info.existingId ? `${info.path} is already a project.` : null)
    setRepoName(info.name)
    if (!name) setName(info.name)
    setRemote(info.git.remote ?? '')
    setBranch(info.git.branch ?? '')
  }

  const create = async (): Promise<void> => {
    if (!folder) return
    setBusy(true)
    setError(null)
    const r = await window.floodlight.createProject({
      name,
      repo: { name: repoName, path: folder.path, git: { remote: remote.trim() || undefined, branch: branch.trim() || undefined } }
    })
    setBusy(false)
    if ('error' in r) setError(r.error)
    else onCreated(r)
  }

  return (
    <main className="main">
      <header className="topbar">
        <div className="topbar-title">{!first && <h1>New project</h1>}</div>
      </header>
      <div className="welcome">
        <div className="welcome-card">
          {first && (
            <>
              <div className="welcome-lamp" aria-hidden="true">
                <span className="lamp" />
                <span className="beam" />
              </div>
              <h1>Welcome to Floodlight</h1>
              <p className="welcome-lede">See which parts of your platform are tested, how, and what changed since last time. Start with a project: the repo you want to map.</p>
            </>
          )}

          <div className="form">
            <label className="field">
              <span>Project name</span>
              <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="AmplifyUp" />
            </label>

            <div className="form-group">
              <div className="form-group-head">
                <b>Repo</b>
                <span className="muted small">One repo for now, usually a monorepo.</span>
              </div>
              <label className="field">
                <span>Folder</span>
                <div className="field-row">
                  <input className="input mono" value={folder?.path ?? ''} readOnly placeholder="Choose the repo folder on this machine" />
                  <button type="button" className="btn" onClick={browse}>
                    Browse…
                  </button>
                </div>
              </label>
              {folder && (
                <>
                  <label className="field">
                    <span>Repo name</span>
                    <input className="input" value={repoName} onChange={(e) => setRepoName(e.target.value)} />
                  </label>
                  <div className="field-pair">
                    <label className="field">
                      <span>Git remote</span>
                      <input className="input mono" value={remote} onChange={(e) => setRemote(e.target.value)} placeholder="https://github.com/org/repo.git" />
                    </label>
                    <label className="field narrow">
                      <span>Branch</span>
                      <input className="input mono" value={branch} onChange={(e) => setBranch(e.target.value)} placeholder="main" />
                    </label>
                  </div>
                  <span className="muted small">{folder.isGitRepo ? 'Filled in from the repo. Change them if they’re wrong.' : 'This folder isn’t a git repo. Add the remote if it has one.'}</span>
                </>
              )}
            </div>
          </div>

          {error && <div className="welcome-error">{error}</div>}
          <div className="welcome-actions">
            <button type="button" className="btn primary" onClick={create} disabled={!folder || !name.trim() || busy || !!folder.existingId}>
              {busy ? 'Looking at the repo…' : 'Create project'}
            </button>
            {onCancel && (
              <button type="button" className="btn" onClick={onCancel}>
                Cancel
              </button>
            )}
          </div>
          <p className="muted small">
            Floodlight then finds the sections of the repo (apps, packages, API routes, Lambdas, the services it uses) and the kinds of test from your Playwright projects. You check them in Project configuration. The configuration is kept by Floodlight as JSON; nothing is written into the repo.
          </p>
        </div>
      </div>
    </main>
  )
}
