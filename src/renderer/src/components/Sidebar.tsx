import type { ProjectSummary } from '../../../shared/types'
import type { GroupBy } from '../flow/layout'

// The map's views, as sub-items of Map.
// (Each with an icon: 24×24, 2px stroke, like the rest of the nav.)
export const MAP_VIEWS: { id: GroupBy; label: string; hint: string; icon: string }[] = [
  { id: 'flow', label: 'Flow', hint: 'Laid out from the links: the architecture diagram', icon: 'M5 6h4v4H5zM15 14h4v4h-4zM15 4h4v4h-4zM9 8h3v8h3M12 6h3' },
  { id: 'cicd', label: 'CI/CD', hint: 'The workflows in .github/workflows and the nodes each one touches', icon: 'M6 3v12M6 15a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM18 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM18 9a9 9 0 0 1-9 9' },
  { id: 'reach', label: 'Audiences', hint: 'The layers, with the public parts split by who uses them: customers, staff, developers…', icon: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8' },
  { id: 'layer', label: 'Layers', hint: 'Arranged by hand, by layer', icon: 'M12 2 2 7l10 5 10-5zM2 17l10 5 10-5M2 12l10 5 10-5' }
]

export type View = 'map' | 'specs' | 'gaps' | 'project' | 'new-project' | 'settings'

interface Props {
  view: View
  onView: (v: View) => void
  projects: ProjectSummary[]
  activeId: string | null
  onSwitch: (id: string, then?: View) => void
  mapView: GroupBy
  onMapView: (v: GroupBy) => void
}

// Icon paths from the design (24×24, 2px stroke).
const ICON = {
  map: 'M3 6l6-3 6 3 6-3v15l-6 3-6-3-6 3zM9 3v15M15 6v15',
  specs: 'M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2M9 3h6v4H9zM9 12h6M9 16h4',
  gaps: 'M12 9v4M12 17h.01M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z',
  plus: 'M12 5v14M5 12h14',
  gear: 'M12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1'
}

function Icon({ d, children, size = 16 }: { d?: string; children?: JSX.Element; size?: number }): JSX.Element {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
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

export default function Sidebar({ view, onView, projects, activeId, onSwitch, mapView, onMapView }: Props): JSX.Element {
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
          <div className="nav-sub" role="group" aria-label="Map views">
            {MAP_VIEWS.map((m) => (
              <button
                key={m.id}
                type="button"
                className={`nav-subitem${view === 'map' && mapView === m.id ? ' active' : ''}`}
                onClick={() => (onMapView(m.id), onView('map'))}
                title={m.hint}
                aria-current={view === 'map' && mapView === m.id ? 'page' : undefined}
              >
                <Icon d={m.icon} size={14} />
                <span className="nav-text">{m.label}</span>
              </button>
            ))}
          </div>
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
