// Routes a line around the groups instead of through them, the way diagram tools draw elbow connectors:
// down from the source group, along a gutter clear of every group in between, across in the gap just
// above the target group, then down into it. Pure, so it's tested without a canvas.

export interface Box {
  x: number
  y: number
  w: number
  h: number
}
export type Pt = { x: number; y: number }

const CLEAR = 20 // how far a gutter keeps from a group's side
export const LANE = 46 // how far above the target group the line runs across

// from: the source group's bottom edge under the card; to: the target group's top edge over the card.
export function route(from: Pt, to: Pt, boxes: Box[]): Pt[] {
  const lane = to.y - LANE
  if (lane <= from.y) return back(from, to, boxes)
  // Groups in the way: any group between the two rows that a vertical line at x would cross.
  const between = boxes.filter((b) => b.y < lane && b.y + b.h > from.y + 1)
  const blocked = (x: number, y0: number, y1: number): boolean => between.some((b) => x > b.x - 6 && x < b.x + b.w + 6 && b.y < y1 && b.y + b.h > y0)
  if (!blocked(from.x, from.y, lane) && !blocked(to.x, lane, to.y)) return tidy([from, { x: from.x, y: lane }, { x: to.x, y: lane }, to])
  // A gutter left or right of everything in the way; the one with less sideways travel.
  const left = Math.min(...between.map((b) => b.x)) - CLEAR
  const right = Math.max(...between.map((b) => b.x + b.w)) + CLEAR
  const cost = (gx: number): number => Math.abs(from.x - gx) + Math.abs(to.x - gx)
  const gx = cost(left) <= cost(right) ? left : right
  // Leave the source row in the gap under it before turning to the gutter.
  const exit = Math.min(...between.filter((b) => b.y >= from.y).map((b) => b.y), lane) - (CLEAR + 4)
  const out = Math.max(from.y + 12, Math.min(exit, from.y + 30))
  return tidy([from, { x: from.x, y: out }, { x: gx, y: out }, { x: gx, y: lane }, { x: to.x, y: lane }, to])
}

// The target sits level with or above the source (the person moved it there): out under the source,
// up a gutter beside every group between the two, across over the target, then down into it.
function back(from: Pt, to: Pt, boxes: Box[]): Pt[] {
  const out = from.y + 24
  const over = to.y - 24
  const between = boxes.filter((b) => b.y < out && b.y + b.h > over)
  if (!between.length) return tidy([from, { x: from.x, y: out }, { x: to.x, y: out }, to])
  const left = Math.min(...between.map((b) => b.x)) - CLEAR
  const right = Math.max(...between.map((b) => b.x + b.w)) + CLEAR
  const cost = (gx: number): number => Math.abs(from.x - gx) + Math.abs(to.x - gx)
  const gx = cost(left) <= cost(right) ? left : right
  return tidy([from, { x: from.x, y: out }, { x: gx, y: out }, { x: gx, y: over }, { x: to.x, y: over }, to])
}

// Drops points that don't turn (repeats, or in line with their neighbours).
function tidy(pts: Pt[]): Pt[] {
  const out: Pt[] = []
  for (const p of pts) {
    const a = out[out.length - 1]
    if (a && a.x === p.x && a.y === p.y) continue
    const b = out[out.length - 2]
    if (a && b && ((b.x === a.x && a.x === p.x) || (b.y === a.y && a.y === p.y))) out.pop()
    out.push(p)
  }
  return out
}

// An SVG path through the points, corners rounded by r (0 for sharp corners).
export function pathOf(pts: Pt[], r: number): string {
  if (pts.length < 2) return ''
  let d = `M${pts[0].x},${pts[0].y}`
  for (let i = 1; i < pts.length - 1; i++) {
    const [a, b, c] = [pts[i - 1], pts[i], pts[i + 1]]
    const k = Math.min(r, Math.hypot(b.x - a.x, b.y - a.y) / 2, Math.hypot(c.x - b.x, c.y - b.y) / 2)
    const p1 = towards(b, a, k)
    const p2 = towards(b, c, k)
    d += ` L${p1.x},${p1.y} Q${b.x},${b.y} ${p2.x},${p2.y}`
  }
  const z = pts[pts.length - 1]
  return d + ` L${z.x},${z.y}`
}
const towards = (from: Pt, to: Pt, k: number): Pt => {
  const len = Math.hypot(to.x - from.x, to.y - from.y) || 1
  return { x: from.x + ((to.x - from.x) / len) * k, y: from.y + ((to.y - from.y) / len) * k }
}
