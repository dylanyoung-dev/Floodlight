import { useState } from 'react'
import { FolderOpen } from 'lucide-react'
import PageHeader from './PageHeader'
import { Note } from './page'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

interface Props {
  onCreated: () => void // a workspace was made or opened, and is now the open one
  onCancel?: () => void
  first?: boolean // no workspaces on this device yet: this is the welcome
}

// A new workspace: a name, and where its file goes (a synced folder shares it with a small team). Or an
// existing workspace file, made on another device or by a teammate. Repos are connected afterwards, and
// Claude maps them.
export default function NewProject({ onCreated, onCancel, first }: Props): JSX.Element {
  const [name, setName] = useState('')
  const [file, setFile] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const choose = async (): Promise<void> => {
    const f = await window.floodlight.pickWorkspaceFile('save', name.trim() || undefined)
    if (f) setFile(f)
  }
  const create = async (): Promise<void> => {
    setBusy(true)
    setError(null)
    const r = await window.floodlight.createWorkspace(name.trim(), file ?? undefined)
    setBusy(false)
    if ('error' in r) setError(r.error)
    else onCreated()
  }
  const open = async (): Promise<void> => {
    const f = await window.floodlight.pickWorkspaceFile('open')
    if (!f) return
    const r = await window.floodlight.openWorkspace(f)
    if ('error' in r) setError(r.error)
    else onCreated()
  }

  return (
    <main data-tw className="flex min-h-0 min-w-0 flex-col">
      <PageHeader title={first ? undefined : 'New workspace'} />
      <div className="grid flex-1 place-items-center overflow-auto px-5 py-10">
        <div className="flex w-full max-w-[560px] flex-col gap-6">
          {first && (
            <div className="flex flex-col gap-4">
              <div className="relative h-[84px] w-[120px]" aria-hidden="true">
                <span className="absolute top-0 left-1/2 -ml-[11px] size-[22px] rounded-full bg-lime shadow-[0_0_24px_rgba(200,242,80,0.7)]" />
                <span className="absolute inset-x-0 top-3.5 bottom-0 bg-gradient-to-b from-lime/45 to-lime/0 [clip-path:polygon(44%_0,56%_0,100%_100%,0_100%)]" />
              </div>
              <h1 className="text-[26px] font-semibold tracking-tight">Welcome to Floodlight</h1>
              <p className="text-[15px] leading-relaxed text-text-2">See your platform as a map: its apps, services, datastores and the lines between them, which parts are tested, and what changed. Start with a workspace, then connect the repos to map.</p>
            </div>
          )}

          <Card className="gap-5 px-5 py-5">
            <form
              className="flex flex-col gap-5"
              onSubmit={(e) => {
                e.preventDefault()
                if (name.trim() && !busy) void create()
              }}
            >
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="ws-name">Workspace name</Label>
                <Input id="ws-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="AmplifyUP" autoFocus />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label>Workspace file</Label>
                <div className="flex gap-2">
                  <Input className="font-mono text-xs" value={file ?? ''} readOnly placeholder="Documents\Floodlight\<name>.floodlight.json" />
                  <Button variant="outline" onClick={choose}>
                    Choose…
                  </Button>
                </div>
                <Note>The map is kept in this one file. Put it in a synced folder (OneDrive, Dropbox) to open it on your other devices, or share it with a small team.</Note>
              </div>

              {error && <div className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">{error}</div>}
              <div className="flex flex-wrap items-center gap-2">
                <Button type="submit" size="lg" disabled={!name.trim() || busy}>
                  {busy ? 'Creating…' : 'Create workspace'}
                </Button>
                <Button variant="outline" size="lg" onClick={open}>
                  <FolderOpen />
                  Open a workspace file…
                </Button>
                {onCancel && (
                  <Button variant="ghost" size="lg" onClick={onCancel}>
                    Cancel
                  </Button>
                )}
              </div>
            </form>
          </Card>
          <Note>Then connect its repositories. Claude maps each one (with Floodlight's MCP server): its apps, services, functions and datastores, and the lines between them. Nothing is written into a repo unless you make it a watched repo, and then only as a pull request.</Note>
        </div>
      </div>
    </main>
  )
}
