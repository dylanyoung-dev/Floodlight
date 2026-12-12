import { extensionMeta } from '../../shared/extensions'
import { isPlaywright } from './playwright'
import type { TestFrameworkPlugin } from './testing'

// Vitest / Jest: every *.test.* file that isn't Playwright's, whether or not Playwright is on.
export const unit: TestFrameworkPlugin = {
  meta: { ...extensionMeta('unit'), id: 'unit' },
  claims: (file, source, ctx) => !isPlaywright(file, source, ctx)
}
