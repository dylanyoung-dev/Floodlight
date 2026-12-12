import { describe, expect, it } from 'vitest'
import { activate, activeIn, deactivate, dependentsOf, EXTENSIONS, requirementsOf } from './extensions'

describe('adding and removing extensions', () => {
  it('knows what each builds on and what builds on it', () => {
    expect(requirementsOf('nextjs')).toEqual(['code', 'pages'])
    expect(dependentsOf('pages')).toEqual(['nextjs', 'aspnet', 'sitemap', 'screenshots'])
    expect(dependentsOf('code')).toContain('playwright')
  })
  it('adds what a plugin builds on, and removes what builds on a removed one', () => {
    const noPages = deactivate(undefined, 'pages')
    expect(noPages).toEqual({ off: ['pages', 'nextjs', 'aspnet', 'sitemap'] })
    expect(activeIn(noPages).has('nextjs')).toBe(false)
    // Adding Next.js back brings Pages, not the other plugins.
    const back = activate(noPages, 'nextjs')
    expect([...activeIn(back)].filter((x) => ['pages', 'nextjs', 'aspnet', 'sitemap'].includes(x))).toEqual(['pages', 'nextjs'])
    // Screenshots is off by default: adding it is "on"; removing Pages takes it too.
    const shots = activate(undefined, 'screenshots')
    expect(shots).toEqual({ on: ['screenshots'] })
    expect(activeIn(deactivate(shots, 'pages')).has('screenshots')).toBe(false)
    expect(deactivate(shots, 'pages').on).toBeUndefined()
  })
  it("never removes a required one", () => {
    expect(deactivate(undefined, 'testing')).toEqual({})
    expect(EXTENSIONS.every((e) => e.category)).toBe(true)
  })
})
