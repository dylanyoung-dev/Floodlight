import { describe, expect, it } from 'vitest'
import { SPEC_EXAMPLE, parseRoutes } from './openapi'

describe('parseRoutes', () => {
  it('reads the paths of an OpenAPI-style spec', () => {
    expect(parseRoutes(SPEC_EXAMPLE).routes).toEqual([
      { method: 'POST', path: '/v1/track', summary: 'Record an event' },
      { method: 'POST', path: '/v1/page', summary: 'Record a page view' }
    ])
  })
  it('takes a whole document or just the paths, with parameters, bodies and responses', () => {
    const r = parseRoutes(`openapi: 3.1.0
paths:
  /v1/profiles/{id}:
    parameters: [{ name: id, in: path }]
    get:
      description: "Read a profile\\nwith its traits"
      responses: { '200': {}, '404': {} }
    put:
      requestBody: { content: {} }`)
    expect(r.routes).toEqual([
      { method: 'GET', path: '/v1/profiles/{id}', summary: 'Read a profile', params: ['id'], responses: ['200', '404'] },
      { method: 'PUT', path: '/v1/profiles/{id}', params: ['id'], body: true }
    ])
    expect(parseRoutes('/health:\n  get: {}').routes).toEqual([{ method: 'GET', path: '/health' }])
  })
  it('says what is wrong', () => {
    expect(parseRoutes('paths:\n  v1/track:\n    post: {}').error).toMatch(/isn't a path/)
    expect(parseRoutes('paths: [').error).toBeTruthy()
    expect(parseRoutes('').routes).toEqual([])
  })
})
