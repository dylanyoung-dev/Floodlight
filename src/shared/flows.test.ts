import { describe, expect, it } from 'vitest'
import { checkFlow, flowNodes, slug, type FlowWorld } from './flows'

const world: FlowWorld = {
  nodes: new Map([
    ['amplifyup-sdk', 'amplifyup-sdk'],
    ['api-gateway', 'API Gateway'],
    ['gateway-lambda', 'gateway (Lambda)'],
    ['firehose', 'Firehose'],
    ['s3', 'S3']
  ]),
  lines: new Set(['amplifyup-sdk>api-gateway', 'api-gateway>gateway-lambda', 'gateway-lambda>firehose'])
}

const ingest = {
  title: 'How data is ingested',
  summary: 'The SDK posts events to the gateway, which streams them to the lake.',
  steps: [
    { from: 'amplifyup-sdk', to: 'api-gateway', label: 'POST /v1/track', kind: 'api', timing: 'realtime', data: 'page-view events' },
    { from: 'api-gateway', to: 'gateway-lambda', label: 'invoke' },
    { from: 'gateway-lambda', to: 'firehose', label: 'PutRecordBatch', kind: 'stream', timing: 'async', source: 'infrastructure/lambda-functions/gateway/src/index.js' },
    { from: 'firehose', to: 's3', label: 'every 60s', timing: 'batch' }
  ],
  notes: { 'gateway-lambda': 'Validates and enriches each event.' }
}

describe('checkFlow', () => {
  it('keeps a flow of real nodes, and says which steps the map has no line for', () => {
    const r = checkFlow(ingest, world, 5)
    expect(r.errors).toEqual([])
    expect(r.warnings).toEqual([expect.stringMatching(/no line from firehose to s3/)])
    expect(r.flow).toMatchObject({ id: 'how-data-is-ingested', createdAt: 5, updatedAt: 5, notes: { 'gateway-lambda': 'Validates and enriches each event.' } })
    expect(r.flow!.steps[0]).toEqual({ from: 'amplifyup-sdk', to: 'api-gateway', label: 'POST /v1/track', kind: 'api', timing: 'realtime', data: 'page-view events' })
    expect(flowNodes(r.flow!)).toEqual(['amplifyup-sdk', 'api-gateway', 'gateway-lambda', 'firehose', 's3'])
  })
  it('refuses nodes that are not on the map, and suggests close ones', () => {
    const r = checkFlow({ ...ingest, steps: [{ from: 'sdk', to: 'gateway', label: 'x' }] }, world)
    expect(r.flow).toBeUndefined()
    expect(r.errors).toEqual([expect.stringMatching(/"sdk" isn't a node on the map; did you mean amplifyup-sdk/), expect.stringMatching(/"gateway" isn't a node/)])
  })
  it('checks kinds, timings and the title', () => {
    const r = checkFlow({ steps: [{ from: 's3', to: 'firehose', label: 'x', kind: 'carrier pigeon', timing: 'weekly' }] }, world)
    expect(r.errors).toEqual([expect.stringMatching(/needs a title/), expect.stringMatching(/kind "carrier pigeon"/), expect.stringMatching(/timing "weekly"/)])
  })
  it('keeps the id and created time when saved again', () => {
    const first = checkFlow(ingest, world, 1).flow!
    const again = checkFlow({ ...ingest, title: 'Ingestion, revised' }, world, 9, first).flow!
    expect(again).toMatchObject({ id: 'how-data-is-ingested', title: 'Ingestion, revised', createdAt: 1, updatedAt: 9 })
    expect(slug('  Events → Lake!  ')).toBe('events-lake')
  })
})
