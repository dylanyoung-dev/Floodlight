// A node's schema, in a general shape per kind of technology: not tied to a vendor or a file format.
// Floodlight doesn't read schemas itself. Claude (over MCP) reads whatever there is (SQL migrations,
// ORM models, Terraform, a live database) and converts it to one of these, and Floodlight draws it:
//
//   relational   tables, columns, keys, foreign keys, indexes             → an ERD
//   document     collections (or key-value tables) with their keys,
//                attributes and secondary indexes                          → tables and their shared keys
//
// More kinds (event topics, object stores…) can join later without changing these.

export type SchemaKind = 'relational' | 'document'

export interface Column {
  name: string
  type?: string // as the database names it: "uuid", "varchar(255)", "jsonb"…
  pk?: boolean // part of the primary key
  nullable?: boolean // false: NOT NULL
  unique?: boolean
  default?: string
  references?: { table: string; column?: string; onDelete?: string } // a foreign key
  description?: string
}
export interface Table {
  name: string
  group?: string // where it sits in the schema's tree of groups: "Billing" or "Content/Pages"
  description?: string
  columns: Column[]
  indexes?: { name?: string; columns: string[]; unique?: boolean }[]
}

export interface KeyPart {
  name: string
  type?: string // "string", "number", "binary"…
}
export interface Collection {
  name: string
  group?: string // as for tables: "Analytics/Events"
  description?: string
  partitionKey?: KeyPart // the hash key, or the document id
  sortKey?: KeyPart // the range key, if any
  attributes?: { name: string; type?: string; description?: string }[] // the other fields worth knowing
  indexes?: { name: string; partitionKey?: KeyPart; sortKey?: KeyPart; projection?: string }[] // secondary indexes
  ttl?: string // the attribute that expires items
  notes?: string // access patterns, streams, anything else
}

interface Common {
  source?: string // where it was read from, e.g. "apps/orchestrator/scripts/migrate.js"
  notes?: string
  updatedAt?: number
}
export type NodeSchema = Common & ({ kind: 'relational'; tables: Table[] } | { kind: 'document'; collections: Collection[] })

export interface SchemaSummary {
  node: string
  kind: SchemaKind
  count: number // tables or collections
  source?: string
  updatedAt?: number
}

export const SCHEMA_KINDS: { id: SchemaKind; label: string; noun: [string, string] }[] = [
  { id: 'relational', label: 'Relational', noun: ['table', 'tables'] },
  { id: 'document', label: 'Document / key-value', noun: ['collection', 'collections'] }
]

export const summaryOf = (node: string, s: NodeSchema): SchemaSummary => ({
  node,
  kind: s.kind,
  count: s.kind === 'relational' ? s.tables.length : s.collections.length,
  ...(s.source ? { source: s.source } : {}),
  ...(s.updatedAt ? { updatedAt: s.updatedAt } : {})
})

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v)
const text = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v.trim() : undefined)
// "Content / Pages/" → "Content/Pages"; empty → undefined.
export const cleanGroup = (v: unknown): string | undefined => {
  if (typeof v !== 'string') return undefined
  const parts = v
    .split('/')
    .map((p) => p.trim())
    .filter(Boolean)
  return parts.length ? parts.join('/') : undefined
}
const keep = <T extends object>(o: T): T => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && !(Array.isArray(v) && !v.length))) as T

// Checks and tidies a schema handed over (by Claude, as JSON). Errors stop it; warnings (a foreign key
// to a table that isn't there, say) are reported but it's kept.
export function checkSchema(input: unknown): { schema?: NodeSchema; errors: string[]; warnings: string[] } {
  const errors: string[] = []
  const warnings: string[] = []
  if (!isObj(input)) return { errors: ['A schema is an object with a kind ("relational" or "document").'], warnings }
  const common: Common = keep({ source: text(input.source), notes: text(input.notes) })
  if (input.kind === 'relational') {
    if (!Array.isArray(input.tables)) return { errors: ['A relational schema has tables: [{ name, columns: [{ name, type, … }] }].'], warnings }
    const tables: Table[] = []
    const seen = new Set<string>()
    input.tables.forEach((t, i) => {
      if (!isObj(t) || !text(t.name)) return errors.push(`tables[${i}] has no name.`)
      const name = text(t.name)!
      if (seen.has(name)) return errors.push(`Table "${name}" is there twice.`)
      seen.add(name)
      if (!Array.isArray(t.columns)) return errors.push(`Table "${name}" has no columns list.`)
      const columns: Column[] = []
      t.columns.forEach((c, j) => {
        if (!isObj(c) || !text(c.name)) return errors.push(`${name}.columns[${j}] has no name.`)
        const ref = isObj(c.references) && text(c.references.table) ? keep({ table: text(c.references.table)!, column: text(c.references.column), onDelete: text(c.references.onDelete) }) : undefined
        columns.push(
          keep({
            name: text(c.name)!,
            type: text(c.type),
            pk: c.pk === true || undefined,
            nullable: c.nullable === false ? false : undefined,
            unique: c.unique === true || undefined,
            default: c.default === undefined || c.default === null ? undefined : String(c.default),
            references: ref,
            description: text(c.description)
          })
        )
      })
      const indexes = Array.isArray(t.indexes)
        ? t.indexes.flatMap((x) => (isObj(x) && Array.isArray(x.columns) ? [keep({ name: text(x.name), columns: x.columns.map(String), unique: x.unique === true || undefined })] : []))
        : undefined
      tables.push({ ...keep({ name, group: cleanGroup(t.group), description: text(t.description), indexes }), columns })
    })
    for (const t of tables)
      for (const c of t.columns) {
        const r = c.references
        if (!r) continue
        const target = tables.find((x) => x.name === r.table)
        if (!target) warnings.push(`${t.name}.${c.name} references "${r.table}", which isn't in the schema.`)
        else if (r.column && !target.columns.some((x) => x.name === r.column)) warnings.push(`${t.name}.${c.name} references ${r.table}.${r.column}, which isn't a column there.`)
      }
    return errors.length ? { errors, warnings } : { schema: { ...common, kind: 'relational', tables }, errors, warnings }
  }
  if (input.kind === 'document') {
    if (!Array.isArray(input.collections)) return { errors: ['A document schema has collections: [{ name, partitionKey: { name, type }, sortKey?, attributes?, indexes? }].'], warnings }
    const key = (v: unknown): KeyPart | undefined => (isObj(v) && text(v.name) ? keep({ name: text(v.name)!, type: text(v.type) }) : typeof v === 'string' && v.trim() ? { name: v.trim() } : undefined)
    const collections: Collection[] = []
    const seen = new Set<string>()
    input.collections.forEach((c, i) => {
      if (!isObj(c) || !text(c.name)) return errors.push(`collections[${i}] has no name.`)
      const name = text(c.name)!
      if (seen.has(name)) return errors.push(`Collection "${name}" is there twice.`)
      seen.add(name)
      collections.push(
        keep({
          name,
          group: cleanGroup(c.group),
          description: text(c.description),
          partitionKey: key(c.partitionKey),
          sortKey: key(c.sortKey),
          attributes: Array.isArray(c.attributes)
            ? c.attributes.flatMap((a) => (isObj(a) && text(a.name) ? [keep({ name: text(a.name)!, type: text(a.type), description: text(a.description) })] : []))
            : undefined,
          indexes: Array.isArray(c.indexes)
            ? c.indexes.flatMap((x) => (isObj(x) && text(x.name) ? [keep({ name: text(x.name)!, partitionKey: key(x.partitionKey), sortKey: key(x.sortKey), projection: text(x.projection) })] : []))
            : undefined,
          ttl: text(c.ttl),
          notes: text(c.notes)
        })
      )
    })
    return errors.length ? { errors, warnings } : { schema: { ...common, kind: 'document', collections }, errors, warnings }
  }
  return { errors: [`"${String(input.kind)}" isn't a kind of schema. Use "relational" (tables) or "document" (collections, key-value tables).`], warnings }
}

// Adds to a schema (a big one can come in parts): tables or collections with the same name are replaced.
export function mergeSchema(old: NodeSchema | null, next: NodeSchema): NodeSchema {
  if (!old || old.kind !== next.kind) return next
  if (old.kind === 'relational' && next.kind === 'relational') {
    const names = new Set(next.tables.map((t) => t.name))
    return { ...old, ...next, tables: [...old.tables.filter((t) => !names.has(t.name)), ...next.tables] }
  }
  if (old.kind === 'document' && next.kind === 'document') {
    const names = new Set(next.collections.map((t) => t.name))
    return { ...old, ...next, collections: [...old.collections.filter((t) => !names.has(t.name)), ...next.collections] }
  }
  return next
}

// Puts tables (or collections) in groups: { "Billing": ["plans", "invoices"], "Content/Pages": [...] }.
// A group of "" (or null) takes them out of their group. Names not in the schema come back in unknown.
export function applyGroups(schema: NodeSchema, groups: Record<string, unknown>): { schema: NodeSchema; moved: number; unknown: string[] } {
  const to = new Map<string, string | undefined>()
  for (const [g, names] of Object.entries(groups)) for (const n of Array.isArray(names) ? names : []) if (typeof n === 'string') to.set(n.trim(), cleanGroup(g))
  const items: { name: string; group?: string }[] = schema.kind === 'relational' ? schema.tables : schema.collections
  const known = new Set(items.map((t) => t.name))
  const unknown = [...to.keys()].filter((n) => !known.has(n))
  let moved = 0
  const regroup = <T extends { name: string; group?: string }>(t: T): T => {
    if (!to.has(t.name)) return t
    moved++
    const { group: _old, ...rest } = t
    const g = to.get(t.name)
    return (g ? { ...rest, group: g } : rest) as T
  }
  const next: NodeSchema = schema.kind === 'relational' ? { ...schema, tables: schema.tables.map(regroup) } : { ...schema, collections: schema.collections.map(regroup) }
  return { schema: next, moved, unknown }
}

// One level of a relational schema's tree of groups, for the ERD: the tables directly in it, its
// groups (each standing for everything under it), and the foreign keys between them, drawn once per
// pair. Keys to tables outside this level aren't lines here: a table's panel lists them.
export interface SchemaGroup {
  path: string // "Content/Pages"
  name: string // "Pages"
  tables: string[] // every table under it, at any depth
  groups: number // its groups, one level down
}
export interface LevelLink {
  from: string // the item holding the keys: a table name, or "group:<path>"
  to: string // the item they reference
  keys: { column: string; references: string }[] // "user_id" → "users.id"
}
export interface SchemaLevel {
  path: string // "" for the top
  tables: Table[]
  groups: SchemaGroup[]
  links: LevelLink[]
  grouped: boolean // whether the schema has groups at all
}
export const groupId = (path: string): string => `group:${path}`

export function schemaLevel(tables: Table[], path: string): SchemaLevel {
  const depth = path ? path.split('/').length : 0
  const under = (g: string | undefined): boolean => !path || g === path || (g ?? '').startsWith(path + '/')
  // A table's item at this level: itself, the group one level down that holds it, or none (outside).
  const itemOf = new Map<string, string>()
  const groups = new Map<string, SchemaGroup>()
  for (const t of tables) {
    if (!under(t.group)) continue
    const parts = (t.group ?? '').split('/').filter(Boolean)
    if (parts.length <= depth) {
      itemOf.set(t.name, t.name)
      continue
    }
    const gp = parts.slice(0, depth + 1).join('/')
    const g = groups.get(gp) ?? { path: gp, name: parts[depth], tables: [], groups: 0 }
    g.tables.push(t.name)
    groups.set(gp, g)
    itemOf.set(t.name, groupId(gp))
  }
  for (const g of groups.values()) g.groups = new Set(tables.filter((t) => t.group?.startsWith(g.path + '/')).map((t) => t.group!.slice(g.path.length + 1).split('/')[0])).size
  const links = new Map<string, LevelLink>()
  for (const t of tables) {
    const from = itemOf.get(t.name)
    if (!from) continue
    for (const c of t.columns) {
      const r = c.references
      const to = r && itemOf.get(r.table)
      if (!r || !to || to === from) continue
      const id = `${from}>${to}`
      const l = links.get(id) ?? { from, to, keys: [] }
      l.keys.push({ column: from.startsWith('group:') ? `${t.name}.${c.name}` : c.name, references: `${r.table}.${r.column ?? 'id'}` })
      links.set(id, l)
    }
  }
  return {
    path,
    tables: tables.filter((t) => itemOf.get(t.name) === t.name),
    groups: [...groups.values()].sort((a, b) => a.name.localeCompare(b.name)),
    links: [...links.values()],
    grouped: tables.some((t) => t.group)
  }
}
