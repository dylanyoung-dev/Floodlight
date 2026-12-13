import { describe, expect, it } from 'vitest'
import { layoutKv, sharedKeys } from './kv'

const tables = [
  { name: 'visitor_events', partitionKey: { name: 'profileId' }, sortKey: { name: 'sk' } },
  { name: 'trait_pending', partitionKey: { name: 'trackingId' }, sortKey: { name: 'profileId' } },
  { name: 'profile_identifiers', partitionKey: { name: 'pk' }, indexes: [{ name: 'profileId-index', partitionKey: { name: 'profileId' } }] },
  { name: 'site_lookup', partitionKey: { name: 'trackingId' } },
  { name: 'notes', partitionKey: { name: 'pk' }, attributes: [{ name: 'colour' }] },
  { name: 'drafts', partitionKey: { name: 'pk' }, attributes: [{ name: 'colour' }] }
]

describe('the keys key-value tables share', () => {
  it('finds a key two or more tables use, and how each uses it', () => {
    const keys = sharedKeys(tables)
    expect(keys.map((k) => k.name)).toEqual(['profileId', 'trackingId'])
    expect(keys[0].uses).toEqual([
      { table: 'visitor_events', role: 'PK' },
      { table: 'trait_pending', role: 'SK' },
      { table: 'profile_identifiers', role: 'index', index: 'profileId-index', part: 'PK' }
    ])
  })
  it('leaves out generic key names, and names only ever shared as plain attributes', () => {
    const names = sharedKeys(tables).map((k) => k.name)
    expect(names).not.toContain('pk')
    expect(names).not.toContain('colour')
  })
  it('lays keys out left of their tables, and puts tables sharing nothing below', async () => {
    const r = await layoutKv(tables)
    const at = (id: string) => r.items.find((i) => i.id === id)!
    expect(at('key:profileId').x).toBeLessThan(at('visitor_events').x)
    expect(r.lines).toHaveLength(5)
    const linkedBottom = Math.max(...r.items.filter((i) => i.id !== 'notes' && i.id !== 'drafts').map((i) => i.y + i.h))
    expect(at('notes').y).toBeGreaterThan(linkedBottom)
  })
})
