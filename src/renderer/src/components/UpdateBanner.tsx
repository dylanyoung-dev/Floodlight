import { useEffect, useState } from 'react'
import { Download } from 'lucide-react'
import type { UpdateState } from '../../../shared/types'
import { Button } from '@/components/ui/button'

// "Update ready" toast. Never forces a restart: ignoring it installs the update on the next quit.
export default function UpdateBanner(): JSX.Element | null {
  const [state, setState] = useState<UpdateState | null>(null)
  const [hidden, setHidden] = useState<string | null>(null)

  useEffect(() => {
    void window.floodlight.getUpdateState().then(setState)
    return window.floodlight.onUpdateState(setState)
  }, [])

  if (!state || state.status !== 'ready' || hidden === state.available) return null
  return (
    <div
     
      role="status"
      className="fixed right-5 bottom-5 z-50 flex max-w-[460px] items-center gap-3 rounded-xl border border-lime-dim bg-popover py-3 pr-3 pl-3.5 shadow-[0_12px_32px_rgba(0,0,0,0.55)] animate-in fade-in slide-in-from-bottom-2"
    >
      <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-lime-bg text-lime">
        <Download className="size-4" />
      </span>
      <div className="flex min-w-0 flex-col gap-0.5">
        <b className="text-[13px] font-semibold">Update ready, restart to install</b>
        <span className="text-xs text-muted-foreground">Floodlight {state.available} is downloaded. Otherwise it installs when you quit.</span>
      </div>
      <div className="flex shrink-0 gap-1.5">
        <Button size="sm" onClick={() => window.floodlight.installUpdate()}>
          Restart
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setHidden(state.available ?? null)}>
          Later
        </Button>
      </div>
    </div>
  )
}
