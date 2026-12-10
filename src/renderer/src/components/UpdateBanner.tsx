import { useEffect, useState } from 'react'
import type { UpdateState } from '../../../shared/types'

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
    <div className="update-banner" role="status">
      <div>
        <b>Update ready, restart to install</b>
        <div className="muted small">Floodlight {state.available} is downloaded. Otherwise it installs when you quit.</div>
      </div>
      <button className="btn primary" type="button" onClick={() => window.floodlight.installUpdate()}>
        Restart
      </button>
      <button className="btn" type="button" onClick={() => setHidden(state.available ?? null)}>
        Later
      </button>
    </div>
  )
}
