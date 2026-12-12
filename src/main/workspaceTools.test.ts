import { describe, expect, it } from 'vitest'
import { treeOf } from './workspaceTools'

describe("reading a repo's tree for Claude", () => {
  const files = ['README.md', 'web/package.json', 'web/src/a.ts', 'web/src/b/c.ts', 'api/main.py'].map((path) => ({ path, size: 10 }))
  it('shows files to the depth asked, and deeper folders as one entry with their file count', () => {
    expect(treeOf(files, '', 1)).toEqual([
      { path: 'api/', type: 'folder', files: 1 },
      { path: 'web/', type: 'folder', files: 3 },
      { path: 'README.md', type: 'file', size: 10 }
    ])
    expect(treeOf(files, 'web', 2).map((e) => e.path)).toEqual(['web/src/b/', 'web/package.json', 'web/src/a.ts'])
  })
})
