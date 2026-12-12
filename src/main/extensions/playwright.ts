import { extensionMeta } from '../../shared/extensions'
import type { TestFrameworkPlugin } from './testing'
import type { ReadContext } from './types'

// Playwright: specs that use @playwright/test, *.spec.* files, and files under a folder a Playwright
// project's kind rule covers. Its kinds come from those rules (detect.ts reads playwright.config).
const SPEC = /\.spec\.[cm]?[jt]sx?$/
const USES = /['"`]@playwright\/test['"`]/

export const isPlaywright = (file: string, source: string, ctx: ReadContext): boolean =>
  SPEC.test(file) || USES.test(source) || ctx.kindRules.some((r) => r.source?.startsWith('Playwright') && (file === r.path || file.startsWith(r.path.replace(/\/$/, '') + '/')))

export const playwright: TestFrameworkPlugin = {
  meta: { ...extensionMeta('playwright'), id: 'playwright' },
  claims: isPlaywright
}
