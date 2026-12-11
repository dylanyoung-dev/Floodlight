import { describe, expect, it } from 'vitest'
import { pathOf, route, type Box } from './route'

const crosses = (pts: { x: number; y: number }[], b: Box): boolean =>
  pts.slice(1).some((p, i) => {
    const a = pts[i]
    const [x0, x1, y0, y1] = [Math.min(a.x, p.x), Math.max(a.x, p.x), Math.min(a.y, p.y), Math.max(a.y, p.y)]
    return x1 > b.x && x0 < b.x + b.w && y1 > b.y && y0 < b.y + b.h
  })

describe('routing lines around groups', () => {
  // Top row at y 0..148; two rows of groups in between; the target group at y 672.
  const frontDoors = { x: 156, y: 224, w: 664, h: 148 }
  const inside = { x: 156, y: 448, w: 448, h: 148 }
  const data = { x: 156, y: 672, w: 664, h: 148 }

  it('goes straight down a clear gutter, across above the target, then in', () => {
    const pts = route({ x: 116, y: 148 }, { x: 488, y: 672 }, [frontDoors, inside, data])
    expect(pts).toEqual([
      { x: 116, y: 148 },
      { x: 116, y: 626 },
      { x: 488, y: 626 },
      { x: 488, y: 672 }
    ])
    expect(crosses(pts, frontDoors) || crosses(pts, inside)).toBe(false)
  })

  it('steps out to a side gutter when a group is right under the source', () => {
    const pts = route({ x: 400, y: 148 }, { x: 488, y: 672 }, [frontDoors, inside, data])
    expect(crosses(pts, frontDoors) || crosses(pts, inside)).toBe(false)
    expect(pts[pts.length - 1]).toEqual({ x: 488, y: 672 })
  })

  it('draws rounded corners', () => {
    expect(pathOf([{ x: 0, y: 0 }, { x: 0, y: 100 }, { x: 100, y: 100 }], 10)).toBe('M0,0 L0,90 Q0,100 10,100 L100,100')
  })

  it('goes around when the target was moved above the source', () => {
    const top = { x: 0, y: 0, w: 400, h: 148 }
    const below = { x: 0, y: 300, w: 400, h: 148 }
    const pts = route({ x: 100, y: 448 }, { x: 300, y: 0 }, [top, below])
    expect(pts[0]).toEqual({ x: 100, y: 448 })
    expect(pts[pts.length - 1]).toEqual({ x: 300, y: 0 })
    expect(crosses(pts.slice(1, -1), top)).toBe(false)
    expect(crosses(pts.slice(1, -1), below)).toBe(false)
  })
})
