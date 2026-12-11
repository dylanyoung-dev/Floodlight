import { describe, expect, it } from 'vitest'
import { buildIndex, testedUnits } from './coverage'

const repo: Record<string, string> = {
  'apps/web/tsconfig.json': '{ "compilerOptions": { "paths": { "@/*": ["./*"] } } }',
  'packages/forms/package.json': '{ "name": "@acme/forms" }',
  'apps/web/lib/price.ts': 'export const price = 1',
  'apps/web/lib/tax.ts': 'export const tax = 1',
  'apps/web/lib/cart.ts': 'export const cart = 1',
  'apps/web/lib/db.ts': "import pg from 'pg'",
  'apps/web/app/api/users/route.ts': 'export function GET() {}',
  'apps/web/app/api/orders/route.ts': 'export function GET() {}',
  'apps/web/lib/types.d.ts': 'export type X = 1',
  'apps/web/next.config.ts': 'export default {}',
  'packages/forms/src/index.ts': 'export {}',
  'packages/forms/src/field.ts': 'export {}'
}
const index = buildIndex(Object.keys(repo), (p) => repo[p])

describe('potential coverage', () => {
  it('counts source files only: no type declarations, configs or tests', () => {
    expect([...index.units].sort()).not.toContain('apps/web/lib/types.d.ts')
    expect([...index.units]).not.toContain('apps/web/next.config.ts')
    expect(index.units.size).toBe(8)
  })

  it('marks files a test imports (relative, alias, package) or is named after, but not ones it only mocks', () => {
    const tested = testedUnits(index, [
      { path: 'apps/web/lib/price.test.ts', source: "it('x', () => {})" }, // named after price.ts
      { path: 'apps/web/tests/tax.test.ts', source: "import { tax } from '../lib/tax.js'\nimport { db } from '@/lib/db'\nvi.mock('@/lib/db')" },
      { path: 'apps/web/tests/api.test.ts', source: "import { GET } from '@/app/api/users/route'" },
      { path: 'apps/web/tests/forms.test.ts', source: "import { Field } from '@acme/forms/field'\nconst m = await import('@acme/forms')" }
    ])
    expect([...tested].sort()).toEqual([
      'apps/web/app/api/users/route.ts',
      'apps/web/lib/price.ts',
      'apps/web/lib/tax.ts',
      'packages/forms/src/field.ts',
      'packages/forms/src/index.ts'
    ])
  })

  it('finds the folder behind an alias or package', () => {
    expect(index.dirFor('@/app/api')).toBe('apps/web/app/api')
    expect(index.dirFor('@acme/forms')).toBe('packages/forms/src')
    expect(index.dirFor('pg')).toBeUndefined()
  })
})
