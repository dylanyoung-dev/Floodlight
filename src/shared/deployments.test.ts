import { describe, expect, it } from 'vitest'
import { addressOf, deploymentId } from './deployments'

const p = { deployments: [{ id: 'app', name: 'App', host: 'Vercel', urls: { default: 'https://app.acme.com/', dev: 'http://localhost:3000' } }, { id: 'site', name: 'Site' }] }

describe('a node\'s address', () => {
  it("is its deployment's, plus its path", () => {
    expect(addressOf(p, { deployments: ['app'] }, 'default')).toMatchObject({ url: 'https://app.acme.com', from: 'deployment' })
    expect(addressOf(p, { deployments: ['app'], urlPath: '/api' }, 'dev')?.url).toBe('http://localhost:3000/api')
  })
  it('is its own when it has one there, and nothing when neither has', () => {
    expect(addressOf(p, { deployments: ['app'], urls: { default: 'https://api.acme.com' }, urlPath: '/api' }, 'default')).toEqual({ url: 'https://api.acme.com', from: 'node' })
    expect(addressOf(p, { deployments: ['app'] }, 'uat')).toBeUndefined()
    // in two deployments: the first with an address there
    expect(addressOf(p, { deployments: ['site', 'app'] }, 'default')?.deployment?.id).toBe('app')
  })
  it('gives deployments ids from their names', () => {
    expect(deploymentId('AmplifyUP app', [])).toBe('amplifyup-app')
    expect(deploymentId('App', ['app'])).toBe('app-2')
  })
})
