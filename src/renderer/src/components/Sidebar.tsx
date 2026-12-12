import type { ComponentType, ReactNode } from 'react'
import { ClipboardList, GitBranch, Layers, Map as MapIcon, Plus, Route, Settings, Settings2, TriangleAlert, Users, Workflow, type LucideProps } from 'lucide-react'
import type { ProjectSummary } from '../../../shared/types'
import type { GroupBy } from '../flow/layout'
import { cn } from '@/lib/utils'

// The map's views, as sub-items of Map.
export const MAP_VIEWS: { id: GroupBy; label: string; hint: string; icon: ComponentType<LucideProps> }[] = [
  { id: 'flow', label: 'Flow', hint: 'Laid out from the links: the architecture diagram', icon: Workflow },
  { id: 'cicd', label: 'CI/CD', hint: 'The workflows in .github/workflows and the nodes each one touches', icon: GitBranch },
  { id: 'reach', label: 'Audiences', hint: 'The layers, with the public parts split by who uses them: customers, staff, developers…', icon: Users },
  { id: 'layer', label: 'Layers', hint: 'Arranged by hand, by layer', icon: Layers }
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
  flowsPage: boolean // Map → Saved flows is up
  flowCount: number
  onFlowsPage: () => void
}

// A colour per workspace, in order: lime, blue, amber, coral, violet.
const DOTS = ['#C8F250', '#8AB4FF', '#F2B950', '#FF7A6B', '#B79CFF']

// Below the wide breakpoint the sidebar folds to icons: labels hide (each item keeps its title for hover).
const label = 'max-wide:hidden truncate'

function NavItem({ active, quiet, onClick, title, icon: Icon, children }: { active?: boolean; quiet?: boolean; onClick: () => void; title: string; icon: ComponentType<LucideProps>; children: ReactNode }): JSX.Element {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      aria-current={active ? 'page' : undefined}
      className={cn(
        'flex h-9 w-full cursor-pointer items-center gap-2.5 rounded-md px-2.5 text-left text-[13px] font-medium text-muted-2 transition-colors outline-none hover:bg-sidebar-accent hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 max-wide:justify-center',
        quiet && 'h-8 text-muted-foreground',
        active && 'bg-[#222] text-foreground hover:bg-[#222]'
      )}
    >
      <Icon className="size-4 shrink-0" strokeWidth={2} />
      <span className={cn('flex-1', label)}>{children}</span>
    </button>
  )
}

export default function Sidebar({ view, onView, projects, activeId, onSwitch, mapView, onMapView, flowsPage, flowCount, onFlowsPage }: Props): JSX.Element {
  const sub = (on: boolean, title: string, Icon: ComponentType<LucideProps>, text: string, onClick: () => void, count?: number): JSX.Element => (
    <button
      type="button"
      onClick={onClick}
      title={title}
      aria-current={on ? 'page' : undefined}
      className={cn(
        'flex h-7 w-full cursor-pointer items-center gap-2 rounded-md px-2.5 text-left text-[12.5px] text-[#8a8a85] transition-colors outline-none hover:bg-sidebar-accent hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 max-wide:justify-center',
        on && 'bg-[#12160a] text-lime hover:bg-[#12160a] hover:text-lime'
      )}
    >
      <Icon className="size-3.5 shrink-0" />
      <span className={cn('flex-1', label)}>{text}</span>
      {!!count && <span className={cn('text-[10.5px] text-muted-2 tabular-nums', label)}>{count}</span>}
    </button>
  )
  return (
    <nav data-tw className="flex flex-col gap-1 border-r border-sidebar-border bg-sidebar px-3 py-4 text-sidebar-foreground [-webkit-app-region:drag] max-wide:px-2.5 [&_button]:[-webkit-app-region:no-drag]" aria-label="Main">
      <div className="flex items-center gap-2.5 px-2 pt-1 pb-4 max-wide:justify-center">
        <span className="flex size-7 shrink-0 items-center justify-center rounded-md bg-lime shadow-[0_0_18px_rgba(200,242,80,0.18)]" aria-hidden="true">
          <svg width="16" height="16" viewBox="0 0 28 28" fill="none" stroke="#0E1400" strokeWidth="3" strokeLinecap="round">
            <path d="M5 5 L11 11" />
            <path d="M3 12 L10 14" />
            <path d="M12 3 L14 10" />
            <circle cx="18" cy="18" r="7" fill="#0E1400" stroke="none" />
          </svg>
        </span>
        <span className={cn('text-[15px] font-bold tracking-tight text-foreground', label)}>Floodlight</span>
      </div>

      {activeId && (
        <>
          <NavItem active={view === 'map'} onClick={() => onView('map')} title="Map" icon={MapIcon}>
            Map
          </NavItem>
          <div className="mb-1 ml-[17px] flex flex-col gap-px border-l border-sidebar-border pl-1 max-wide:ml-0 max-wide:border-l-0 max-wide:pl-0" role="group" aria-label="Map views">
            {MAP_VIEWS.map((m) => {
              const on = view === 'map' && !flowsPage && mapView === m.id
              return <span key={m.id}>{sub(on, m.hint, m.icon, m.label, () => (onMapView(m.id), onView('map')))}</span>
            })}
            {/* Saved flows: questions about the platform, answered across the map. They have a page of their own. */}
            {sub(view === 'map' && flowsPage, 'Questions about the platform, answered as steps across the map. Claude makes them.', Route, 'Saved flows', () => (onFlowsPage(), onView('map')), flowCount)}
          </div>
          <NavItem active={view === 'specs'} onClick={() => onView('specs')} title="Tests" icon={ClipboardList}>
            Tests
          </NavItem>
          <NavItem active={view === 'gaps'} onClick={() => onView('gaps')} title="Gaps" icon={TriangleAlert}>
            Gaps
          </NavItem>
        </>
      )}

      <div className={cn('px-2.5 pt-5 pb-1.5 text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase', label)}>Workspaces</div>
      <div className="hidden h-4 max-wide:block" />
      {projects.map((p, i) => {
        const active = p.id === activeId
        const configuring = active && view === 'project'
        return (
          <div
            key={p.id}
            className={cn('group flex h-[34px] items-center rounded-md [-webkit-app-region:no-drag] hover:bg-[#141414] max-wide:h-auto max-wide:flex-col max-wide:gap-0.5', active && 'bg-[#141414]')}
          >
            <button
              type="button"
              className={cn(
                'flex h-full min-w-0 flex-1 cursor-pointer items-center gap-2.5 px-2.5 text-left text-[13px] font-medium text-muted-2 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 max-wide:h-8 max-wide:w-full max-wide:justify-center',
                active && 'text-foreground'
              )}
              onClick={() => (active ? onView('map') : onSwitch(p.id))}
              title={`${p.name}\n${p.path}`}
            >
              <span className="size-2 shrink-0 rounded-[3px]" style={{ background: DOTS[i % DOTS.length] }} aria-hidden="true" />
              <span className={label}>{p.name}</span>
            </button>
            <button
              type="button"
              className={cn(
                'mr-0.5 flex size-[30px] shrink-0 cursor-pointer items-center justify-center rounded-[5px] text-muted-foreground opacity-0 transition-opacity outline-none group-hover:opacity-100 hover:bg-[#222] hover:text-lime focus-visible:opacity-100 focus-visible:ring-[3px] focus-visible:ring-ring/50 max-wide:mr-0 max-wide:w-full',
                active && 'opacity-100',
                configuring && 'bg-[#222] text-lime',
                !active && 'max-wide:hidden'
              )}
              onClick={() => (active ? onView('project') : onSwitch(p.id, 'project'))}
              aria-label={`${p.name} configuration`}
              title="Workspace configuration"
            >
              <Settings2 className="size-4" />
            </button>
          </div>
        )
      })}
      <NavItem quiet active={view === 'new-project'} onClick={() => onView('new-project')} title="New workspace, or open a workspace file" icon={Plus}>
        New workspace
      </NavItem>

      <div className="mt-auto flex flex-col">
        <NavItem active={view === 'settings'} onClick={() => onView('settings')} title="Settings" icon={Settings}>
          Settings
        </NavItem>
      </div>
    </nav>
  )
}
