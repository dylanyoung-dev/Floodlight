import type { Addressing, ExtensionView } from '../extensions/types'
import type { Deployment } from '../../../shared/deployments'
import DeploymentPicker from './DeploymentPicker'
import type { ResourceRef } from '../../../shared/extensions'
import type { Environment } from '../../../shared/environments'
import { EnvironmentToggles } from '../flow/EnvironmentStack'
import { useEffect, useState } from 'react'
import GearMenu, { EditField } from './GearMenu'
import TechIcons from '../flow/TechIcons'
import Links from './Links'
import type { ComponentProps } from 'react'
import type { Counts, NodeCategory, NodeRole, SectionConfig, Surface, Tech } from '../../../shared/types'
import { NODE_CATEGORIES, NODE_ROLES, categoryOf } from '../../../shared/types'
import TechPicker from './TechPicker'
import { SCHEMA_KINDS, type SchemaSummary } from '../../../shared/schema'
import { fmt } from '../util'
import { roleOf } from '../flow/layout'
import { Database, Maximize2, Play } from 'lucide-react'
import { Pane, PaneBlock, PaneHead, PaneNote, PaneSub, PaneTitle, Pills, Prop, Props as PropList } from './pane'
import { Button } from '@/components/ui/button'

interface Props {
  surface: Surface
  views: ExtensionView[] // the extensions that ran: each adds its blocks
  onResources?: (resources: ResourceRef[]) => void // its links to outside services
  environments?: Environment[] // the workspace's, top of the stack first
  onNotIn?: (notIn: string[]) => void // the environments it isn't deployed in
  environment?: Environment // the one picked
  addressing?: Addressing // its address in the picked environment
  deployments?: Deployment[] // the workspace's
  onDeployments?: (ids: string[]) => void // the ones it ships in
  onNewDeployment?: (name: string) => void // a new one, with it in
  drift?: Counts
  inside?: Surface[] // its smaller sections, when it has any and its own map isn't already open
  others: { name: string; parts: number; noun: string }[] // other sections with their own map, for the note
  onOpen: () => void
  onSelect: (id: string) => void
  section?: SectionConfig // its configuration, when it's a section of the map (not a smaller one inside)
  onRename?: (name: string) => void
  onRemove?: () => void
  startRename?: boolean // just added on the map: the name is ready to type
  onRenameStarted?: () => void
  onRole?: (role: NodeRole | undefined) => void // set by hand: where it sits in the flow view
  onCategory?: (category: NodeCategory) => void // part of the product, an integration, or code and tooling
  onTech?: (tech: Tech | undefined) => void // its type and stack
  schema?: SchemaSummary // its schema, when Claude has given it one
  onOpenSchema?: () => void
  links?: Omit<ComponentProps<typeof Links>, 'id' | 'picking' | 'onPicked' | 'onSelect'> // its lines to other nodes, when it's on the map
}

// The right-hand pane, as FlowMap.dc.html draws it: what's selected and what it is, then each extension's
// blocks (Testing: its tests by kind and coverage), its links, and the extensions' details (what's inside it).
export default function DetailPanel({ surface: s, views, onResources, environments, onNotIn, environment, addressing, deployments, onDeployments, onNewDeployment, drift, inside, others, onOpen, onSelect, section, onRename, onRemove, startRename, onRenameStarted, links, onRole, onCategory, onTech, schema, onOpenSchema }: Props): JSX.Element {
  const [renaming, setRenaming] = useState(false)
  const [picking, setPicking] = useState(false)
  useEffect(() => setRenaming(false), [s.id])
  useEffect(() => {
    if (startRename) {
      setRenaming(true)
      onRenameStarted?.()
    }
  }, [startRename, s.id]) // eslint-disable-line react-hooks/exhaustive-deps
  const deletes = section?.source === 'user' && !section.paths?.length && !section.imports?.length
  const sub = [s.blurb, s.path].filter(Boolean).join(' ')
  const note = others.filter((o) => o.name !== s.name).slice(0, 3)
  const kindOf = SCHEMA_KINDS.find((k) => k.id === schema?.kind)
  // A datastore's map is its schema: one "Open its map" opens it (unless it has parts of its own inside).
  const schemaIsMap = !!schema && !!onOpenSchema && !inside?.length
  const openMap = schemaIsMap ? onOpenSchema! : onOpen

  return (
    <Pane>
      <PaneHead
        eyebrow={`Selected · ${roleOf(s)}`}
        action={
          section && (
            <GearMenu
              label="Section options"
              items={[
                onRename && { label: 'Rename', onClick: () => setRenaming(true) },
                links && { label: 'Link to another node', onClick: () => setPicking(true) },
                inside?.length || schemaIsMap ? { label: 'Open its map', onClick: openMap } : undefined,
                onRemove && { label: deletes ? 'Delete section' : 'Remove from map', onClick: onRemove, danger: true, title: deletes ? undefined : 'Turn it back on in Project configuration → Sections' }
              ]}
            />
          )
        }
        title={renaming && onRename ? <EditField value={s.name} placeholder="Name" onDone={(v) => (setRenaming(false), v && v !== s.name && onRename(v))} /> : <PaneTitle>{s.name}</PaneTitle>}
      >
        {s.tech && (
          <div className="flex flex-wrap gap-1.5" title="Detected from its package.json, config files and modules, or set by hand under Type & stack.">
            <TechIcons tech={s.tech} size={14} labels />
          </div>
        )}
        {sub && <PaneSub>{sub}</PaneSub>}
      </PaneHead>

      {/* What it is: set by hand, and what the flow map is laid out by. */}
      {section && (onTech || onRole || onCategory || onDeployments) && (
        <PropList>
          {onTech && (
            <Prop label="Type & stack" stacked>
              <TechPicker inline value={section.tech ?? s.tech} onChange={onTech} />
            </Prop>
          )}
          {onCategory && (
            <Prop label="Classification">
              <Pills label="Classification" options={NODE_CATEGORIES} value={categoryOf(section)} onPick={(c) => onCategory(c)} />
            </Prop>
          )}
          {onRole && (
            <Prop label="Role">
              <Pills
                label="Role in the flow"
                options={NODE_ROLES.map((r) => ({ ...r, hint: `${r.hint}. Click again to clear.` }))}
                value={section.role}
                onPick={(r) => onRole(section.role === r ? undefined : r)}
              />
            </Prop>
          )}
          {onDeployments && onNewDeployment && (
            <Prop label="Deployment">
              <DeploymentPicker all={deployments ?? []} value={section.deployments ?? []} onChange={onDeployments} onNew={onNewDeployment} />
            </Prop>
          )}
        </PropList>
      )}

      {/* Its schema: its own level, drawn from what Claude read (set_node_schema). */}
      {schemaIsMap ? null : schema && onOpenSchema ? (
        <button
          type="button"
          className="group flex cursor-pointer items-center justify-between gap-3 rounded-lg border border-lime-dim/70 bg-lime-bg/40 px-3.5 py-2.5 text-left outline-none transition-colors hover:border-lime focus-visible:ring-[3px] focus-visible:ring-ring/50"
          onClick={onOpenSchema}
        >
          <span className="flex items-center gap-3">
            <Database className="size-4 shrink-0 text-lime" />
            <span className="flex flex-col gap-0.5">
              <b className="text-[13px] font-semibold">Open the schema</b>
              <span className="text-xs text-muted-foreground">
                {kindOf?.label} · {schema.count} {schema.count === 1 ? kindOf?.noun[0] : kindOf?.noun[1]}
                {schema.source ? ` · from ${schema.source}` : ''}
              </span>
            </span>
          </span>
          <Maximize2 className="size-4 text-muted-foreground transition-colors group-hover:text-lime" />
        </button>
      ) : (
        (s.tech?.type === 'Database' || section?.tech?.type === 'Database') && (
          <PaneNote>No schema yet. Ask Claude to read this database's schema (from migrations, models or infrastructure code) and set it with set_node_schema; it opens here as an ERD.</PaneNote>
        )
      )}

      {/* What you can do with it: open its own map, run its specs. */}
      <div className="grid grid-cols-[1fr_auto] gap-2">
        <Button size="lg" onClick={openMap} disabled={!inside?.length && !schemaIsMap} title={inside?.length || schemaIsMap ? undefined : 'Nothing found inside this section'}>
          <Maximize2 />
          Open its map
        </Button>
        <Button size="lg" variant="outline" disabled title="Running specs comes next">
          <Play />
          Run
        </Button>
      </div>
      {views.map((v) => v.Summary && <v.Summary key={v.id} surface={s} drift={drift} inside={inside} section={section} onSelect={onSelect} onResources={section ? onResources : undefined} environment={environment} addressing={section ? addressing : undefined} onOpen={onOpen} ran={views.map((x) => x.id)} />)}

      {links && <Links id={s.id} {...links} picking={picking} onPicked={() => setPicking(false)} onSelect={onSelect} />}

      {section && onNotIn && environments && environments.length > 1 && (
        <PaneBlock title="Environments" meta={section.notIn?.length ? `not in ${section.notIn.length}` : 'in every one'}>
          <EnvironmentToggles environments={environments} notIn={section.notIn} onChange={onNotIn} />
        </PaneBlock>
      )}

      {views.map((v) => v.Details && <v.Details key={v.id} surface={s} drift={drift} inside={inside} section={section} onSelect={onSelect} />)}

      {note.length > 0 && <PaneNote>Every node opens its own map the same way: {note.map((o) => `${o.name} opens its ${fmt(o.parts)} ${o.noun}`).join(', ')}.</PaneNote>}
    </Pane>
  )
}
