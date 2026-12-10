export type View = 'map' | 'settings' | 'setup'

export default function Sidebar({ view, onView }: { view: View; onView: (v: View) => void }): JSX.Element {
  return (
    <nav className="sidebar">
      <div className="brand">
        <span className="brand-lamp" aria-hidden="true" />
        Floodlight
      </div>
      <button type="button" className={`nav-item${view === 'map' ? ' active' : ''}`} onClick={() => onView('map')}>
        Coverage map
      </button>
      <div className="sidebar-foot">
        <button type="button" className={`nav-item${view === 'settings' ? ' active' : ''}`} onClick={() => onView('settings')}>
          Settings
        </button>
        <div className="runner">
          <span className="dot" aria-hidden="true" />
          Local runner <span className="muted">0 of 3 busy</span>
        </div>
      </div>
    </nav>
  )
}
