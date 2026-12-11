import { describe, expect, it } from 'vitest'
import { labelSpot } from './nodes'

describe('labelSpot', () => {
  it('uses the last stretch along the flow that fits the label', () => {
    // long run, a drop, then a short final stretch into the target
    const pts = [{ x: 0, y: 0 }, { x: 300, y: 0 }, { x: 300, y: 80 }, { x: 330, y: 80 }]
    expect(labelSpot(pts, 'RIGHT', 'personalize, decide')).toEqual({ x: 300, y: 0 })
  })
  it('uses the final stretch when it is long enough', () => {
    expect(labelSpot([{ x: 0, y: 5 }, { x: 400, y: 5 }], 'RIGHT', 'track')).toEqual({ x: 400, y: 5 })
  })
  it('gives up when nothing fits', () => {
    expect(labelSpot([{ x: 0, y: 0 }, { x: 20, y: 0 }], 'RIGHT', 'form submissions')).toBeNull()
  })
  it('reads vertical stretches top to bottom', () => {
    expect(labelSpot([{ x: 10, y: 0 }, { x: 10, y: 120 }], 'DOWN', 'x')).toEqual({ x: 10, y: 120 })
  })
})
