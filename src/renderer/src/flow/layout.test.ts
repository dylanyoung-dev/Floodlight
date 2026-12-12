import { describe, expect, it } from 'vitest'
import type { Surface } from '../../../shared/types'
import { arrange, countsText, groupRows, layout, reachText, targetOf, visibleEdges } from './layout'
import { emptyLayout } from '../../../shared/types'

const sf = (id: string, layer: Surface['layer'], extra: Partial<Surface> = {}): Surface => ({ id, name: id, layer, ext: { testing: { counts: { unit: 1 }, files: {}, specs: [] } }, ...extra })

describe('canvas layout', () => {
  const surfaces = [
    sf('dash', 'public', { audience: 'team' }),
    sf('demo', 'public', { audience: 'customers' }),
    sf('mcp', 'public', { audience: 'ai' }),
    sf('api', 'interfaces'),
    sf('clerk', 'outside'),
    sf('logic', 'internal'),
    sf('pg', 'data'),
    sf('forms', 'shared'),
    sf('scripts', 'tooling')
  ]

  it('groups by who reaches it: audiences on top, and every node as a card, outside services and shared code too', () => {
    const rows = groupRows(surfaces, 'reach')
    expect(rows.map((r) => r.map((g) => g.id))).toEqual([['who-team', 'who-customers', 'who-ai'], ['interfaces', 'outside'], ['internal'], ['data'], ['shared']])
    expect(rows[4][0].items.map((s) => s.id)).toEqual(['forms', 'scripts'])
    expect(rows.flat().some((g) => g.chips)).toBe(false)
  })

  it('uses the design grid: 200px cards on a 216px pitch in 148px zones, 20px apart', () => {
    const placed = layout(groupRows(surfaces, 'reach'))
    const team = placed.find((p) => p.group.id === 'who-team')!
    expect(team.box).toEqual({ x: 0, y: 0, w: 232, h: 148 })
    expect(team.cards[0]).toMatchObject({ x: 16, y: 48 })
    expect(placed.find((p) => p.group.id === 'who-customers')!.box.x).toBe(252)
    expect(placed.find((p) => p.group.id === 'interfaces')!.box).toMatchObject({ x: 156, y: 224 })
  })

  it('puts a card under the card its line comes from', () => {
    const rows = groupRows([sf('a', 'interfaces'), sf('b', 'interfaces'), sf('x', 'data'), sf('y', 'data')], 'reach')
    const placed = layout(rows, [{ from: 'b', to: 'y' }])
    const data = placed.find((p) => p.group.id === 'data')!
    // y sits in b's column (1), x takes the first free one (0)
    expect(data.cards.map((c) => [c.surface.id, c.col])).toEqual([
      ['x', 0],
      ['y', 1]
    ])
  })

  it('places rows top to bottom without overlap, and draws lines to every node, outside services included', () => {
    const placed = layout(groupRows(surfaces, 'reach'))
    for (const a of placed)
      for (const b of placed) {
        if (a === b) continue
        const overlap = a.box.x < b.box.x + b.box.w && b.box.x < a.box.x + a.box.w && a.box.y < b.box.y + b.box.h && b.box.y < a.box.y + a.box.h
        expect(overlap, `${a.group.id} overlaps ${b.group.id}`).toBe(false)
      }
    const edges = visibleEdges(
      [
        { from: 'api', to: 'pg' },
        { from: 'api', to: 'clerk' },
        { from: 'api', to: 'not-on-the-map' }
      ],
      placed
    )
    expect(edges).toEqual([
      { from: 'api', to: 'pg' },
      { from: 'api', to: 'clerk' }
    ])
  })

  it('spells out counts and reach', () => {
    expect(countsText({ unit: 1155, smoke: 179, regression: 16 })).toBe('1,155 unit · 179 smoke · 16 regression')
    expect(reachText(sf('pg', 'data', { ext: { testing: { counts: {}, files: {}, specs: [], reach: { mocked: 5, real: 3 } } } }))).toBe('mocked 5 · real 3')
    expect(reachText(sf('s3', 'data', { ext: { testing: { counts: {}, files: {}, specs: [], reach: { real: 3 } } } }))).toBe('real in 3 files')
  })

  it('puts groups and cards where the person moved them, and grows a group around its cards', () => {
    const saved = { ...emptyLayout(), views: { reach: { groups: { internal: { x: 900, y: 40 } }, cards: { logic: { x: 300, y: 120 } } } } }
    const inside = arrange(surfaces, [], 'reach', saved).find((p) => p.group.id === 'internal')!
    expect(inside.box.x).toBe(900)
    expect(inside.box.y).toBe(40)
    expect(inside.cards[0]).toMatchObject({ x: 300, y: 120 })
    expect(inside.box.w).toBe(300 + 200 + 16)
    expect(inside.box.h).toBe(120 + 84 + 16)
  })

  it('draws groups the person added, with the sections they put in them taken out of their own group', () => {
    const saved = { ...emptyLayout(), groups: [{ id: 'g-1', label: 'Billing' }, { id: 'g-2', label: 'Empty' }], members: { logic: 'g-1', clerk: 'g-1' } }
    const placed = arrange(surfaces, [], 'reach', saved)
    const billing = placed.find((p) => p.group.id === 'g-1')!
    expect(billing.group.custom).toBe(true)
    expect(billing.cards.map((c) => c.surface.id)).toEqual(['clerk', 'logic'])
    expect(placed.some((p) => p.group.id === 'internal')).toBe(false) // its only section moved out
    expect(placed.find((p) => p.group.id === 'outside')).toBeUndefined()
    expect(placed.find((p) => p.group.id === 'g-2')!.box.w).toBeGreaterThan(400) // empty, still big enough to drop into
  })

  it('knows what dropping into a group means', () => {
    expect(targetOf('who-ai')).toEqual({ layer: 'public', audience: 'ai' })
    expect(targetOf('data')).toEqual({ layer: 'data' })
    expect(targetOf('g-abc')).toEqual({ custom: 'g-abc' })
    expect(targetOf('inside-orch')).toBeUndefined()
  })

  it('moves the other cards out of the way of one the person put down', () => {
    const two = [sf('pg', 'data'), sf('dyn', 'data'), sf('s3', 'data')]
    const saved = { ...emptyLayout(), views: { reach: { groups: {}, cards: { s3: { x: 16, y: 48 } } } } }
    const data = arrange(two, [], 'reach', saved).find((p) => p.group.id === 'data')!
    const xs = data.cards.map((c) => c.x)
    expect(new Set(xs).size).toBe(3)
    expect(data.cards.find((c) => c.surface.id === 's3')!.x).toBe(16)
  })
})
