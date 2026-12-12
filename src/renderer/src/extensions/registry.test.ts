import { describe, expect, it } from 'vitest'
import type { Snapshot } from '../../../shared/types'
import { lensById, lensesFor, pagesFor, viewsFor } from '.'

const snap = (ran?: Snapshot['ext']): Snapshot => ({ repo: 'r', repoPath: '/r', takenAt: 0, surfaces: [], edges: [], findings: [], ...(ran ? { ext: ran } : {}) })
const node = { id: 'a', name: 'A', layer: 'public' as const, ext: { testing: { counts: { unit: 2, smoke: 1, regression: 1 }, files: {}, specs: [] } } }

describe('extension views', () => {
  it('shows only the extensions that ran, and all of them for an older read', () => {
    expect(viewsFor(snap({ ran: ['code'] })).map((v) => v.id)).toEqual([])
    expect(viewsFor(snap({ ran: ['code', 'testing'] })).map((v) => v.id)).toEqual(['testing'])
    expect(viewsFor(snap()).map((v) => v.id)).toEqual(['testing', 'pages'])
  })
  it('offers each lens that ran, then the plain map, and falls back to the first', () => {
    expect(lensesFor(snap({ ran: ['code', 'testing'] })).map((l) => l.id)).toEqual(['testing', 'plain'])
    expect(lensesFor(snap({ ran: ['code'] })).map((l) => l.id)).toEqual(['plain'])
    expect(lensById(snap({ ran: ['code'] }), 'testing').id).toBe('plain')
  })
  it('gives the pages of the extensions that ran', () => {
    expect(pagesFor(snap({ ran: ['code', 'testing'] })).map((p) => p.id)).toEqual(['tests'])
    expect(pagesFor(snap({ ran: ['code'] }))).toEqual([])
  })
  it('lights a card by its tests with the Testing lens, and not at all with the plain one', () => {
    const [testing, plain] = lensesFor(snap())
    expect(testing.card(node, { drift: { a: { unit: 2 } } })).toMatchObject({ status: 'good', line: '2 unit · 1 smoke · 1 regression', moved: 2 })
    expect(plain.card(node, {})).toMatchObject({ status: 'none' })
    expect(plain.card(node, {}).dim).toBeFalsy()
  })
})
