import type { Environment } from '../../shared/environments'
import type { Edge, KindRule, ProjectConfig, SectionConfig, Tech } from '../../shared/types'
import type { ExtensionMeta, Finding, ResourceRef } from '../../shared/extensions'
import type { CodeIndex } from '../coverage'
import type { Source } from '../scan'

// The contracts an extension implements in the main process. See shared/extensions.ts for what they are.

// What one extension gives back: its data on each node (by node id, sections and what's inside them),
// its data on the whole read, lines it draws, and findings.
export interface ExtensionResult<Node, Data = undefined> {
  nodes: Record<string, Node>
  data?: Data
  edges?: Edge[] // lines it draws itself (Testing: which nodes' tests use which datastore)
  findings?: Finding[]
  needs?: Record<string, string> // by node: what it still needs before this extension can show anything there
}

// Everything a read gives an extension: the configuration, the code of one commit, and what the Code
// extension (required) works out from it, so no other extension reads the repo its own way.
export interface ReadContext {
  config: ProjectConfig
  sections: SectionConfig[] // the sections on the map, in this repo
  children: { config: SectionConfig; parent: SectionConfig }[] // smaller sections inside one on the map
  kindRules: KindRule[]
  source: Source
  read(path: string): string // a file's text, or '' when it can't be read
  nameOf(id: string): string
  // From Code:
  index: CodeIndex // source files, imports and aliases
  ownerOf(file: string): string | undefined // the section on the map whose folder holds a file (deepest wins)
  filesOf(id: string): string[] // a node's source files: its folders', or for a datastore, the files that use it
}

// Runs with each read of a commit.
export interface ReadExtension<Node, Data = undefined> {
  meta: ExtensionMeta
  run(ctx: ReadContext): ExtensionResult<Node, Data>
}

// Later (Cost, Performance): runs on a schedule against an outside service, for a window of time, with
// the device's credentials, and maps what it finds to nodes through each node's resources.
export interface ServiceContext {
  config: ProjectConfig
  nodes: { id: string; name: string; layer: string; tech?: Tech }[] // the nodes on the map
  links: { from: string; to: string }[] // the lines between them
  window: { from: number; to: number }
  credential(key: string): Promise<string | undefined>
  environment: Environment // the one whose numbers to read: its name in Sentry, later its AWS account
  resourcesOf(node: string): ResourceRef[]
}
export interface ServiceExtension<Node, Data = undefined> {
  meta: ExtensionMeta
  run(ctx: ServiceContext): Promise<ExtensionResult<Node, Data>>
}
