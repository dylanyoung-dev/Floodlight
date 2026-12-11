import { describe, expect, it } from 'vitest'
import { findTests } from './testnames'

describe('test names', () => {
  it('finds tests under their describe blocks, with lines and skips', () => {
    const src = [
      "import { x } from './x'",
      "describe('Cart', () => {",
      "  describe(\"totals\", () => {",
      "    it('adds tax (incl. \\'VAT\\')', () => { expect(fn(')')).toBe(1) })",
      '    it.skip(`rounds ${n}`, () => {})',
      '  })',
      "  test('empties', async () => {})",
      '})',
      "// it('commented out', () => {})",
      "it.each([[1], [2]])('row %s', () => {})",
      "test.describe('Playwright', () => { test('loads', async ({ page }) => {}) })"
    ].join('\n')
    expect(findTests(src)).toEqual([
      { name: "adds tax (incl. 'VAT')", suite: ['Cart', 'totals'], line: 4 },
      { name: 'rounds ${n}', suite: ['Cart', 'totals'], line: 5, skip: true },
      { name: 'empties', suite: ['Cart'], line: 7 },
      { name: 'row %s', suite: [], line: 10 },
      { name: 'loads', suite: ['Playwright'], line: 11 }
    ])
  })
})
