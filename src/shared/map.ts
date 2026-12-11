import type { Audience, LayerId } from './types'
import { AUDIENCES, LAYERS } from './types'

// What the map's groups mean, shared by the canvas and the MCP server.
// Floodlight's own groups come from a section's layer (and, for the top row, who reaches it). Groups the
// person adds live in layout.json and only change the map.

export interface BuiltinGroup {
  id: string
  label: string
  hint: string
  layer: LayerId
  audience?: Audience
}

// Floodlight's groups as "Group by: Who reaches it" draws them, top row first.
export const BUILTIN_GROUPS: BuiltinGroup[] = [
  ...AUDIENCES.map((a) => ({ id: `who-${a.id}`, label: a.label, hint: a.hint, layer: 'public' as LayerId, audience: a.id })),
  { id: 'interfaces', label: 'Front doors', hint: 'public endpoints, anything on the internet can call these', layer: 'interfaces' },
  { id: 'outside', label: 'Outside services', hint: 'unit tested only', layer: 'outside' },
  { id: 'internal', label: 'Inside', hint: 'no public address, only reached through a front door', layer: 'internal' },
  { id: 'data', label: 'Data', hint: 'where it ends up', layer: 'data' },
  { id: 'shared', label: 'Shared code', hint: 'test counts', layer: 'shared' },
  { id: 'tooling', label: 'Tooling', hint: 'test counts', layer: 'tooling' }
]

// What dropping a section into a group means: a layer (and who reaches it, for the top row), or one of
// the person's own groups.
export type Target = { custom: string } | { layer: LayerId; audience?: Audience }
export function targetOf(groupId: string): Target | undefined {
  if (groupId.startsWith('who-')) return { layer: 'public', audience: groupId.slice(4) as Audience }
  if (groupId.startsWith('inside-')) return undefined
  if (LAYERS.some((l) => l.id === groupId)) return { layer: groupId as LayerId }
  return { custom: groupId }
}

// The Floodlight group a section sits in by its layer.
export const builtinGroupOf = (layer: LayerId, audience?: Audience): string => (layer === 'public' ? `who-${audience ?? 'team'}` : layer)

// The platform a node runs on or is part of, from its stack: what the flow view collapses into one node.
export const PLATFORMS = ['AWS', 'Cloudflare', 'Vercel'] as const
const AWS_SERVICES = new Set(['AWS', 'AWS Lambda', 'DynamoDB', 'S3', 'SES', 'KMS', 'RDS', 'SQS', 'SNS', 'EventBridge', 'Kinesis Firehose', 'Athena', 'Glue', 'API Gateway', 'CloudFront', 'Cognito'])
export function platformOf(stack: string[] = []): string | undefined {
  for (const s of stack) {
    if (AWS_SERVICES.has(s) || s.startsWith('AWS ') || s.startsWith('Amazon ')) return 'AWS'
    if (s.startsWith('Cloudflare')) return 'Cloudflare'
    if (s === 'Vercel') return 'Vercel'
  }
  return undefined
}
