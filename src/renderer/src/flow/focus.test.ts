import { describe, expect, it } from 'vitest'
import type { Surface } from '../../../shared/types'
import type { Placed } from './layout'
import { bundleEnds, bundles, linkedTo, litNodes } from './focus'

const g = (id: string, x: number, ids: string[]): Placed => ({
  group: { id, label: id, hint: '', items: [] } as unknown as Placed['group'],
  box: { x, y: 0, w: 400, h: 100 },
  cards: ids.map((s, i) => ({ surface: { id: s, name: s, layer: 'internal', tests: {} } as Surface, x: i * 216, y: 40, col: i }))
})
const placed = [g('top', 0, ['a', 'b']), g('mid', 0, ['c', 'd']), g('low', 500, ['e'])]
const links = [
  { from: 'a', to: 'c' },
  { from: 'b', to: 'd', mocked: true },
  { from: 'a', to: 'e', mocked: true },
  { from: 'c', to: 'd' }
]

describe('focused lines', () => {
  it('bundles links into one line per pair of groups, skipping links inside a group', () => {
    expect(bundles(links, placed)).toEqual([
      { from: 'top', to: 'mid', count: 2, mocked: false, via: { from: 'a', to: 'c' } },
      { from: 'top', to: 'low', count: 1, mocked: true, via: { from: 'a', to: 'e' } }
    ])
  })

  it('lights the hovered or selected node, or every node of the selected group', () => {
    expect(litNodes(placed, {})).toBeNull()
    expect([...litNodes(placed, { selected: 'a', hover: 'e' })!]).toEqual(['a', 'e'])
    expect([...litNodes(placed, { group: 'mid' })!]).toEqual(['c', 'd'])
    expect(litNodes(placed, { selected: 'not-on-map' })).toBeNull()
  })

  it('keeps the nodes linked to the lit ones bright', () => {
    expect([...linkedTo(new Set(['c']), links)].sort()).toEqual(['a', 'c', 'd'])
  })

  it('spreads bundles leaving one group along its bottom edge, ordered by where they go', () => {
    const zones = new Map(placed.map((p) => [p.group.id, p.box]))
    zones.set('mid', { x: 0, y: 200, w: 400, h: 100 })
    zones.set('low', { x: 500, y: 200, w: 400, h: 100 })
    const list = bundles(links, placed)
    const ends = bundleEnds(list, zones)
    expect(list.map((b) => ends.get(b)!.out)).toEqual([
      { x: 133, y: 100 },
      { x: 267, y: 100 }
    ])
    expect(ends.get(list[1])!.in).toEqual({ x: 700, y: 200 })
  })
})
