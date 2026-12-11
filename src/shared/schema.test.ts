import { describe, expect, it } from 'vitest'
import { applyGroups, checkSchema, groupId, mergeSchema, schemaLevel, summaryOf, type NodeSchema, type Table } from './schema'

const relational = {
  kind: 'relational',
  source: 'migrate.js',
  tables: [
    { name: 'users', columns: [{ name: 'id', type: 'uuid', pk: true }, { name: 'email', type: 'varchar(255)', nullable: false, unique: true }] },
    { name: 'members', columns: [{ name: 'user_id', type: 'uuid', references: { table: 'users', column: 'id', onDelete: 'cascade' } }, { name: 'org_id', references: { table: 'orgs' } }] }
  ]
}

describe('checkSchema', () => {
  it('keeps a relational schema, and warns about a foreign key to a missing table', () => {
    const r = checkSchema(relational)
    expect(r.errors).toEqual([])
    expect(r.warnings).toEqual(['members.org_id references "orgs", which isn\'t in the schema.'])
    expect(r.schema).toMatchObject({ kind: 'relational', source: 'migrate.js' })
    expect((r.schema as Extract<NodeSchema, { kind: 'relational' }>).tables[0].columns[1]).toEqual({ name: 'email', type: 'varchar(255)', nullable: false, unique: true })
  })
  it('keeps a document schema; a key can be just its name', () => {
    const r = checkSchema({ kind: 'document', collections: [{ name: 'visitor_events', partitionKey: 'profileId', sortKey: { name: 'sk', type: 'string' }, ttl: 'ttl', indexes: [{ name: 'by-type', partitionKey: 'type' }] }] })
    expect(r.errors).toEqual([])
    expect(r.schema).toEqual({ kind: 'document', collections: [{ name: 'visitor_events', partitionKey: { name: 'profileId' }, sortKey: { name: 'sk', type: 'string' }, ttl: 'ttl', indexes: [{ name: 'by-type', partitionKey: { name: 'type' } }] }] })
  })
  it('says what is wrong', () => {
    expect(checkSchema({ kind: 'graph' }).errors[0]).toMatch(/isn't a kind of schema/)
    expect(checkSchema({ kind: 'relational', tables: [{ name: 'a', columns: [] }, { name: 'a', columns: [] }] }).errors).toEqual(['Table "a" is there twice.'])
    expect(checkSchema({ kind: 'relational', tables: [{ columns: [] }] }).errors).toEqual(['tables[0] has no name.'])
  })
})

describe('mergeSchema', () => {
  it('adds tables, replacing ones with the same name', () => {
    const a = checkSchema(relational).schema!
    const b = checkSchema({ kind: 'relational', tables: [{ name: 'users', columns: [{ name: 'id' }] }, { name: 'orgs', columns: [{ name: 'id' }] }] }).schema!
    const m = mergeSchema(a, b) as Extract<NodeSchema, { kind: 'relational' }>
    expect(m.tables.map((t) => t.name)).toEqual(['members', 'users', 'orgs'])
    expect(m.tables.find((t) => t.name === 'users')!.columns).toEqual([{ name: 'id' }])
    expect(summaryOf('pg', m)).toMatchObject({ node: 'pg', kind: 'relational', count: 3 })
  })
})

describe('groups', () => {
  const t = (name: string, group?: string, ...refs: string[]): Table => ({ name, ...(group ? { group } : {}), columns: [{ name: 'id', pk: true }, ...refs.map((r) => ({ name: `${r}_id`, references: { table: r } }))] })
  const tables = [t('users'), t('orgs', 'Accounts'), t('members', 'Accounts', 'users', 'orgs'), t('pages', 'Content/Pages', 'orgs'), t('blocks', 'Content/Pages', 'pages'), t('assets', 'Content', 'users')]

  it('shows the top level as its own tables and one box per group, with the keys between them', () => {
    const top = schemaLevel(tables, '')
    expect(top.tables.map((x) => x.name)).toEqual(['users'])
    expect(top.groups).toEqual([
      { path: 'Accounts', name: 'Accounts', tables: ['orgs', 'members'], groups: 0 },
      { path: 'Content', name: 'Content', tables: ['pages', 'blocks', 'assets'], groups: 1 }
    ])
    expect(top.links).toEqual([
      { from: groupId('Accounts'), to: 'users', keys: [{ column: 'members.users_id', references: 'users.id' }] },
      { from: groupId('Content'), to: groupId('Accounts'), keys: [{ column: 'pages.orgs_id', references: 'orgs.id' }] },
      { from: groupId('Content'), to: 'users', keys: [{ column: 'assets.users_id', references: 'users.id' }] }
    ])
  })
  it('opens a group: its tables, its groups, and only the keys inside it', () => {
    const c = schemaLevel(tables, 'Content')
    expect(c.tables.map((x) => x.name)).toEqual(['assets'])
    expect(c.groups.map((g) => g.path)).toEqual(['Content/Pages'])
    expect(c.links).toEqual([])
    expect(schemaLevel(tables, 'Content/Pages').links).toEqual([{ from: 'blocks', to: 'pages', keys: [{ column: 'pages_id', references: 'pages.id' }] }])
  })
  it('regroups tables by name, and tidies paths', () => {
    const s = checkSchema({ kind: 'relational', tables: tables.map(({ group: _g, ...x }) => x) }).schema!
    const r = applyGroups(s, { ' Accounts / Members ': ['members', 'nope'], '': ['users'] })
    expect(r.moved).toBe(2)
    expect(r.unknown).toEqual(['nope'])
    expect((r.schema as Extract<NodeSchema, { kind: 'relational' }>).tables.find((x) => x.name === 'members')!.group).toBe('Accounts/Members')
  })
})
