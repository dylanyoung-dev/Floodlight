import type { KindRule, ProjectConfig, SectionConfig } from '../../shared/types'
import { extensionMeta, type CodeNode } from '../../shared/extensions'
import { buildIndex, type CodeIndex } from '../coverage'
import type { Source } from '../scan'
import type { ReadContext, ReadExtension } from './types'

// Code (required): reads the repo once per commit, for every other extension: the code index, which
// section owns which file, and each node's source files.

export const under = (file: string, dir: string): boolean => {
  const d = dir.replace(/\/$/, '')
  return d === '.' || file === d || file.startsWith(d + '/')
}

const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
// A string literal naming the module or one of its subpaths: '@clerk/nextjs', "stripe", 'ai/rsc'.
export const importPattern = (mods: string[]): RegExp => new RegExp(`['"\`](?:${mods.map(escape).join('|')})(?:/[^'"\`]*)?['"\`]`)
export const mockPattern = (mods: string[]): RegExp => new RegExp(`\\b(?:vi|jest)\\.(?:mock|doMock)\\(\\s*['"\`](?:${mods.map(escape).join('|')})(?:/[^'"\`]*)?['"\`]`)

function pathSectionFor(file: string, configs: SectionConfig[]): SectionConfig | undefined {
  let best: SectionConfig | undefined
  let len = -1
  for (const c of configs) {
    for (const p of c.paths ?? []) {
      const prefix = p.replace(/\/$/, '')
      if (under(file, prefix) && prefix.length > len) {
        best = c
        len = prefix.length
      }
    }
  }
  return best
}

// The folders a section's source files live in: its own, or where its imports point (an alias such as
// @/app/api, or a workspace package). Empty for a datastore or outside service.
export function dirsOf(c: SectionConfig, index: CodeIndex): string[] {
  return [...(c.paths ?? []).map((p) => p.replace(/\/$/, '')), ...(c.imports ?? []).map((i) => index.dirFor(i)).filter((d): d is string => !!d)]
}

export function createReadContext(input: {
  config: ProjectConfig
  sections: SectionConfig[]
  children: { config: SectionConfig; parent: SectionConfig }[]
  kindRules: KindRule[]
  source: Source
}): ReadContext {
  const { sections, children, source } = input
  const read = (p: string): string => {
    try {
      return source.read(p)
    } catch {
      return ''
    }
  }
  const index = buildIndex(source.others, read)

  // Each section's source files, the deepest folder winning.
  const owners = sections.map((c) => ({ c, dirs: dirsOf(c, index) }))
  const owned = new Map<string, string[]>()
  for (const u of index.units) {
    let best: string | undefined
    let len = -1
    for (const o of owners) for (const d of o.dirs) if (under(u, d) && d.length > len) ((best = o.c.id), (len = d.length))
    if (best) (owned.get(best) ?? owned.set(best, []).get(best)!).push(u)
  }
  // A datastore or outside service has no folder: its files are the ones that use it.
  const users = (c: SectionConfig): string[] => {
    const uses = importPattern(c.imports!)
    return [...index.units].filter((u) => uses.test(read(u)))
  }
  const files = new Map<string, string[]>()
  for (const o of owners) files.set(o.c.id, o.dirs.length ? (owned.get(o.c.id) ?? []) : o.c.imports?.length ? users(o.c) : [])
  for (const ch of children) {
    const dirs = dirsOf(ch.config, index)
    // What's inside counts every file under its folders (a file can count toward a child and its parent).
    files.set(ch.config.id, dirs.length ? [...index.units].filter((u) => dirs.some((d) => under(u, d))) : ch.config.imports?.length ? users(ch.config) : [])
  }

  const names = new Map([...sections, ...children.map((c) => c.config)].map((c) => [c.id, c.name]))
  const folders = sections.map((c) => (c.paths?.length ? c : { ...c, paths: dirsOf(c, index) }))
  return {
    ...input,
    read,
    nameOf: (id) => names.get(id) ?? (id === '_other' ? 'Everything else' : id),
    index,
    // A section reached through an alias (Orchestrator API routes, @/app/api) owns the folder the alias
    // points into, so the app around it doesn't claim those files (its routes are the API node's).
    ownerOf: (file) => pathSectionFor(file, folders)?.id,
    filesOf: (id) => files.get(id) ?? []
  }
}

export const codeExtension: ReadExtension<CodeNode> = {
  meta: extensionMeta('code'),
  run(ctx) {
    const nodes: Record<string, CodeNode> = {}
    for (const c of [...ctx.sections, ...ctx.children.map((x) => x.config)]) nodes[c.id] = { sourceFiles: ctx.filesOf(c.id).length }
    return { nodes }
  }
}
