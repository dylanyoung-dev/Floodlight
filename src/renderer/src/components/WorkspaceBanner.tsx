import { useEffect, useState, type ReactNode } from 'react'
import { FileQuestion, GitCompareArrows } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import type { WorkspaceState } from '../../../shared/types'

const when = (t: number): string => new Date(t).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })

// Shown over everything when the workspace file needs a decision: another device saved it since it was
// loaded while there are changes here (nothing is written until the person picks), or it isn't where
// this device last saw it.
export default function WorkspaceBanner({ onChanged }: { onChanged: () => void }): JSX.Element | null {
  const [s, setS] = useState<WorkspaceState | null>(null)
  useEffect(() => {
    void window.floodlight.getWorkspaceState().then(setS)
    return window.floodlight.onWorkspace(setS)
  }, [])
  if (!s) return null
  const c = s.conflict
  if (c)
    return (
      <Banner tone="warn" icon={<GitCompareArrows className="size-4 text-warn" />}>
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <b className="text-[13px] font-semibold">The workspace changed on another device.</b>
          <span className="text-xs text-text-2">
            Version {c.version} was saved {when(c.savedAt)} on {c.savedBy}
            {c.note ? ` ("${c.note}")` : ''}, after you opened version {s.version}. Your changes here aren't saved.
          </span>
          <span className="text-xs text-muted-foreground">
            Theirs changed: {c.theirs.join(', ') || 'nothing that shows'}. Yours: {c.mine.join(', ') || 'nothing that shows'}.
          </span>
        </div>
        <Button variant="outline" onClick={() => void window.floodlight.resolveConflict('theirs').then(onChanged)}>
          Use theirs
        </Button>
        <Button onClick={() => void window.floodlight.resolveConflict('mine').then(onChanged)} title="Saved as a new version after theirs; theirs stays in the history">
          Keep mine
        </Button>
      </Banner>
    )
  if (s.missing)
    return (
      <Banner tone="lime" icon={<FileQuestion className="size-4 text-lime" />}>
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <b className="text-[13px] font-semibold">The workspace file isn't there.</b>
          <span className="truncate font-mono text-xs text-text-2">{s.file}</span>
          <span className="text-xs text-muted-foreground">It may have moved, or not synced to this device yet.</span>
        </div>
        <Button
          onClick={async () => {
            const f = await window.floodlight.pickWorkspaceFile('open')
            if (f) await window.floodlight.locateWorkspace(f)
            onChanged()
          }}
        >
          Find it…
        </Button>
      </Banner>
    )
  return null
}

function Banner({ tone, icon, children }: { tone: 'warn' | 'lime'; icon: ReactNode; children: ReactNode }): JSX.Element {
  return (
    <div
      data-tw
      role="alert"
      className={cn(
        'fixed top-16 left-1/2 z-20 flex w-max max-w-[min(860px,calc(100vw-280px))] -translate-x-1/2 items-center gap-3 rounded-xl border bg-popover px-4 py-3 shadow-[0_12px_40px_rgba(0,0,0,0.6)] animate-in fade-in-0 slide-in-from-top-2',
        tone === 'warn' ? 'border-warn/50' : 'border-lime-dim'
      )}
    >
      <span className={cn('flex size-8 shrink-0 items-center justify-center rounded-lg', tone === 'warn' ? 'bg-warn/10' : 'bg-lime-bg')}>{icon}</span>
      {children}
    </div>
  )
}
