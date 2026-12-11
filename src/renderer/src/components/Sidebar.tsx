import type { ProjectSummary } from '../../../shared/types'

export type View = 'map' | 'specs' | 'gaps' | 'project' | 'new-project' | 'settings'

interface Props {
  view: View
  onView: (v: View) => void
  projects: ProjectSummary[]
  activeId: string | null
  onSwitch: (id: string, then?: View) => void
}

// Icon paths from the design (24×24, 2px stroke).
const ICON = {
  map: 'M3 6l6-3 6 3 6-3v15l-6 3-6-3-6 3zM9 3v15M15 6v15',
  specs: 'M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2M9 3h6v4H9zM9 12h6M9 16h4',
  gaps: 'M12 9v4M12 17h.01M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z',
  plus: 'M12 5v14M5 12h14',
  gear: 'M12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1'
}

function Icon({ d, children }: { d?: string; children?: JSX.Element }): JSX.Element {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {d && <path d={d} />}
      {children}
    </svg>
  )
}

const Gear = (): JSX.Element => (
  <Icon d={ICON.gear}>
    <circle cx="12" cy="12" r="3" />
  </Icon>
)

// A colour per project, in order: lime, blue, amber, coral, violet.
const DOTS = ['#C8F250', '#8AB4FF', '#F2B950', '#FF7A6B', '#B79CFF']

export default function Sidebar({ view, onView, projects, activeId, onSwitch }: Props): JSX.Element {
  const item = (v: View, label: string, d: string): JSX.Element => (
    <button type="button" className={`nav-item${view === v ? ' active' : ''}`} onClick={() => onView(v)} title={label}>
      <Icon d={d} />
      <span className="nav-text">{label}</span>
    </button>
  )
  return (
    <nav className="sidebar" aria-label="Main">
      <div className="brand">
        <span className="brand-mark" aria-hidden="true">
          <svg width="16" height="16" viewBox="0 0 28 28" fill="none" stroke="#0E1400" strokeWidth="3" strokeLinecap="round">
            <path d="M5 5 L11 11" />
            <path d="M3 12 L10 14" />
            <path d="M12 3 L14 10" />
            <circle cx="18" cy="18" r="7" fill="#0E1400" stroke="none" />
          </svg>
        </span>
        <span className="nav-text">Floodlight</span>
      </div>

      {activeId && (
        <>
          {item('map', 'Map', ICON.map)}
          {item('specs', 'Tests', ICON.specs)}
          {item('gaps', 'Gaps', ICON.gaps)}
        </>
      )}

      <div className="nav-label">Projects</div>
      {projects.map((p, i) => {
        const active = p.id === activeId
        return (
          <div key={p.id} className={`project-row${active ? ' active' : ''}${active && view === 'project' ? ' configuring' : ''}`}>
            <button type="button" className="project-name" onClick={() => (active ? onView('map') : onSwitch(p.id))} title={`${p.name}\n${p.path}`}>
              <span className="project-dot" style={{ background: DOTS[i % DOTS.length] }} aria-hidden="true" />
              <span className="nav-text">{p.name}</span>
            </button>
            <button type="button" className="project-gear" onClick={() => (active ? onView('project') : onSwitch(p.id, 'project'))} aria-label={`${p.name} configuration`} title="Project configuration">
              <Gear />
            </button>
          </div>
        )
      })}
      <button type="button" className={`nav-item quiet${view === 'new-project' ? ' active' : ''}`} onClick={() => onView('new-project')} title="New project">
        <Icon d={ICON.plus} />
        <span className="nav-text">New project</span>
      </button>

      <div className="sidebar-foot">
        <button type="button" className={`nav-item${view === 'settings' ? ' active' : ''}`} onClick={() => onView('settings')} title="Settings">
          <Gear />
          <span className="nav-text">Settings</span>
        </button>
      </div>
    </nav>
  )
}
