import { describe, expect, it } from 'vitest'
import { countTests, drift, kindOf } from './scan'
import type { Snapshot } from '../shared/types'

describe('kindOf', () => {
  it('reads the kind from the path', () => {
    expect(kindOf('apps/web/lib/x.test.ts')).toBe('unit')
    expect(kindOf('tests/regression/composer/rte.spec.ts')).toBe('regression')
    expect(kindOf('tests/e2e/flow.spec.ts')).toBe('e2e')
    expect(kindOf('tests/control-plane/canvas.spec.ts')).toBe('smoke')
    expect(kindOf('scripts/ci/check.test.mjs')).toBe('tooling')
  })
})

describe('countTests', () => {
  it('counts it() and test() calls, at least one per file', () => {
    expect(countTests("it('a', () => {})\n  test.skip('b', () => {})\n  it.each([1])('c', () => {})")).toBe(3)
    expect(countTests('// nothing here')).toBe(1)
  })
})

describe('drift', () => {
  const snap = (unit: number): Snapshot => ({ repo: 'r', repoPath: '/r', takenAt: 0, surfaces: [{ id: 'a', name: 'A', layer: 'public', tests: { unit } }], edges: [], gaps: [] })
  it('reports moved counts by surface', () => {
    expect(drift(snap(10), snap(13))).toEqual({ a: { unit: 3 } })
  })
  it('has nothing to compare against for a first snapshot', () => {
    expect(drift(null, snap(1))).toBeNull()
  })
})
