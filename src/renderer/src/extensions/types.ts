import type { ComponentType, ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'
import type { Counts, Drift, ProjectConfig, SectionConfig, Snapshot, Surface } from '../../../shared/types'
import type { ExtensionId, ResourceRef, Status } from '../../../shared/extensions'
import type { Environment } from '../../../shared/environments'
import type { Deployment } from '../../../shared/deployments'

// How an extension shows in the app, beside its data (shared/extensions.ts) and what collects it
// (main/extensions). An extension gives any of: a lens for the map, blocks for the node pane, and pages.

// One part of a card's last line, coloured by tone.
export interface CardPart {
  text: string
  tone: 'real' | 'mocked' | 'accent' | 'muted' | 'bad'
}

// How a node's card looks with a lens on.
export interface CardFace {
  status: Status // good: lit; fair: half lit; poor and none: plain
  dim?: boolean // nothing to show: faded
  badge?: ReactNode // left of the name (Testing: the ring)
  badgeTitle?: string
  line?: string // the mono line under the name
  parts?: CardPart[] // the last line
  moved?: number // change since the previous read, in the lens's own unit
  chipTitle?: string // a node shown as a chip in a cluster: its tooltip line
  setup?: boolean // line is what the extension still needs on this node, not data
}

export interface LensContext {
  drift?: Drift
}

// One way of colouring the map. One lens is on at a time; the map bar picks it.
export interface MapLens {
  id: string
  label: string // in the picker: "Tests"
  card(s: Surface, ctx: LensContext): CardFace
  legend?: ReactNode // the map bar's key while it's on
  edges?: boolean // whether real/mocked lines are its own (the key shows them)
}

export interface PaneProps {
  surface: Surface
  drift?: Counts
  inside?: Surface[] // its smaller sections, when its own map isn't open
  section?: SectionConfig
  onSelect: (id: string) => void
  onResources?: (resources: ResourceRef[]) => void // link it to outside services (its Sentry project…)
  environment?: Environment // the one picked: its address, its screenshots
  addressing?: Addressing // its address in the picked environment, and where it comes from
  onOpen?: () => void // open its inner view
  ran?: ExtensionId[] // the extensions that ran
}

// A node's address in the picked environment: its deployment's base address plus its path, or its own.
// The on… edits are there when it can be changed.
export interface Addressing {
  url?: string // what it comes to, when it has one
  from?: 'node' | 'deployment'
  deployment?: Deployment // the deployment it builds on (the first of its own)
  own?: string // its own address here, which wins over its deployment's
  path?: string // its path under its deployment's address ("/api")
  onOwn?: (url: string | undefined) => void
  onPath?: (path: string | undefined) => void
  onBase?: (url: string | undefined) => void // the deployment's address here
}

export interface PageProps {
  snapshot: Snapshot
  project: ProjectConfig
  onPick: (id: string) => void // show a node on the map
}

// A page of its own in the sidebar.
export interface ExtensionPage {
  id: string
  title: string
  icon: LucideIcon
  Component: ComponentType<PageProps>
}

// An extension's row on a node in the Flow view: one line under the node's header. Every extension that
// ran gets a row on every node, in the same order, so the rows line up across the map.
export interface Slot {
  label: string // short, the same on every node: "Tests"
  status: Status // colours the text
  badge?: ReactNode // 14px, before the text
  text: string
  title?: string
  setup?: boolean // text is what the extension still needs on this node, not data
}

export interface ExtensionView {
  id: ExtensionId
  lens?: MapLens
  slot?: (s: Surface) => Slot // its row on a node
  groupSlot?: (members: Surface[]) => Slot // its row on a collapsed group (AWS · 4 nodes): the members together
  Summary?: ComponentType<PaneProps> // the node pane, above its links
  Details?: ComponentType<PaneProps> // the node pane, below its links
  pages?: ExtensionPage[]
}
