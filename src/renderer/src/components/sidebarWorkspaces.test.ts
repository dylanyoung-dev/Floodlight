import { describe, expect, it } from 'vitest'
import { sidebarWorkspaces } from './Sidebar'

const ws = (name: string, favorite = false) => ({ id: name, name, path: `${name}.json`, ...(favorite ? { favorite } : {}) })

describe('the workspaces in the sidebar', () => {
  const all = [ws('Zeta'), ws('alpha'), ws('Delta', true), ws('Beta'), ws('Gamma'), ws('Echo', true), ws('Omega')]
  it('shows five: the favorites, then the rest alphabetically', () => {
    expect(sidebarWorkspaces(all, 'alpha').map((p) => p.name)).toEqual(['Delta', 'Echo', 'alpha', 'Beta', 'Gamma'])
  })
  it('keeps the open workspace in the fifth place when it would be left out', () => {
    expect(sidebarWorkspaces(all, 'Zeta').map((p) => p.name)).toEqual(['Delta', 'Echo', 'alpha', 'Beta', 'Zeta'])
  })
  it('shows fewer when there are fewer', () => {
    expect(sidebarWorkspaces(all.slice(0, 2), null).map((p) => p.name)).toEqual(['alpha', 'Zeta'])
  })
})
