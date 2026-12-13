import { describe, expect, it } from 'vitest'
import { nameFromUrl } from './WorkspacePanel'

describe('a repo name from its URL', () => {
  it('takes the last part, in proper case, without hyphens', () => {
    expect(nameFromUrl('https://github.com/acme/billing-service')).toBe('Billing Service')
    expect(nameFromUrl('https://github.com/acme/billing-service.git')).toBe('Billing Service')
    expect(nameFromUrl('git@github.com:acme/web_app.git')).toBe('Web App')
    expect(nameFromUrl('https://github.com/sveltejs/realworld/')).toBe('Realworld')
    expect(nameFromUrl('')).toBe('')
  })
})
