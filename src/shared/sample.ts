import type { Snapshot } from './types'

// The snapshot from the "Graphite and lime · real test surfaces" mock. Shown until a repo is chosen
// in Settings, so the map has something on it from the first launch.
export const SAMPLE: Snapshot = {
  repo: 'AmplifyUp',
  branch: 'releases/dec-2026',
  commit: '31b763e',
  takenAt: Date.UTC(2026, 11, 10),
  sample: true,
  gaps: [
    { text: 'dashboard routes with no test', missing: 74, of: 118 },
    { text: 'API routes with no unit test', missing: 197, of: 326 },
    { text: 'Lambdas with no unit tests', missing: 14, of: 17 },
    { text: 'features with stub only smoke', missing: 16, of: 38 }
  ],
  surfaces: [
    {
      id: 'dashboard',
      name: 'Dashboard UI',
      layer: 'public',
      group: 'Control Plane · Vercel',
      path: 'apps/orchestrator',
      blurb: 'Next.js on Vercel: dashboard screens and Composer',
      tests: { unit: 520, smoke: 179, regression: 16 },
      files: { unit: 69, smoke: 93, regression: 11 },
      gaps: [{ text: 'routes with no test', missing: 74, of: 118 }],
      features: [
        { name: 'composer', unit: 884, smoke: 50, regression: 7, screens: 1 },
        { name: 'campaigns', unit: 279, smoke: 20, regression: 0, screens: 11 },
        { name: 'journeys', unit: 173, smoke: 9, regression: 2, screens: 5 },
        { name: 'brand-dna', unit: 139, smoke: 12, regression: 0, screens: 3 },
        { name: 'sites', unit: 23, smoke: 'stub', regression: 0, screens: 3 },
        { name: 'signals', unit: 0, smoke: 'stub', regression: 0, screens: 4 }
      ],
      specs: [
        { path: 'regression/composer/rte-slash.spec.ts', kind: 'regression', tests: 6 },
        { path: 'regression/composer/publish-locks.spec.ts', kind: 'regression', tests: 1 },
        { path: 'control-plane/composer/canvas.spec.ts', kind: 'smoke', tests: 8 },
        { path: 'control-plane/composer/layers.spec.ts', kind: 'smoke', tests: 5 }
      ]
    },
    { id: 'marketing', name: 'Marketing site', layer: 'public', tests: { unit: 21, smoke: 5 } },
    { id: 'demo', name: 'Demo fixture site', layer: 'public', tests: { smoke: 64, regression: 7, e2e: 4 }, reach: { real: 38 } },
    { id: 'sdk', name: 'Customer SDK', layer: 'public', tests: { unit: 276, e2e: 4, tooling: 36 }, reach: { real: 3 } },

    { id: 'api', name: 'API routes', layer: 'interfaces', group: 'Control Plane · Vercel', path: 'apps/orchestrator/app/api', blurb: 'Called by the dashboard and by anything holding a key.', tests: { unit: 1155, smoke: 179, regression: 16 }, files: { unit: 99, smoke: 93, regression: 11 }, gaps: [{ text: 'routes untested', missing: 163, of: 326 }] },
    { id: 'mcp', name: 'MCP server', layer: 'interfaces', tests: { unit: 309, regression: 2 }, reach: { real: 2 } },
    { id: 'edge', name: 'Edge worker', layer: 'interfaces', tests: { unit: 538, smoke: 179, regression: 3, e2e: 4 }, reach: { mocked: 97, real: 6 } },
    { id: 'ingest', name: 'Ingestion gateway', layer: 'interfaces', group: 'AWS', tests: { smoke: 179, regression: 4 }, reach: { mocked: 97, real: 4 } },

    { id: 'server', name: 'Server logic', layer: 'internal', group: 'Control Plane · Vercel', tests: { unit: 4728 } },
    { id: 'canvas', name: 'Canvas agent', layer: 'internal', tests: { unit: 25, tooling: 9 } },
    { id: 'lambdas', name: 'AWS Lambdas', layer: 'internal', group: 'AWS', tests: { unit: 19, regression: 4 }, reach: { real: 4 }, gaps: [{ text: 'Lambdas with no unit tests', missing: 14, of: 17 }] },

    { id: 'neon', name: 'Neon Postgres', layer: 'data', tests: { unit: 1472, smoke: 179, regression: 16, tooling: 17 }, reach: { real: 108 } },
    { id: 'dynamo', name: 'DynamoDB', layer: 'data', group: 'AWS', tests: { unit: 235, smoke: 17, regression: 2, e2e: 2 }, reach: { mocked: 5, real: 3 } },
    { id: 's3', name: 'S3 data lake', layer: 'data', group: 'AWS', tests: { unit: 175, regression: 3 }, reach: { real: 3 } },

    { id: 'clerk', name: 'Clerk', layer: 'outside', tests: { unit: 534, smoke: 179, regression: 16, tooling: 4 } },
    { id: 'stripe', name: 'Stripe', layer: 'outside', tests: { unit: 141 } },
    { id: 'ses', name: 'SES email', layer: 'outside', tests: { unit: 3 } },
    { id: 'kms', name: 'KMS', layer: 'outside', tests: { unit: 19 } },
    { id: 'ai', name: 'AI models', layer: 'outside', tests: { unit: 42 } },
    { id: 'contentful', name: 'Contentful', layer: 'outside', tests: { unit: 186, smoke: 2, tooling: 3 } },
    { id: 'sanity', name: 'Sanity', layer: 'outside', tests: { unit: 384, smoke: 1 } },
    { id: 'linear', name: 'Linear', layer: 'outside', tests: { unit: 7, tooling: 163 } },

    { id: 'edge-shared', name: 'edge-shared', layer: 'shared', tests: { unit: 1490, tooling: 30 } },
    { id: 'forms', name: 'forms', layer: 'shared', tests: { unit: 55, tooling: 9 } },
    { id: 'layout', name: 'layout', layer: 'shared', tests: { unit: 31, tooling: 9 } },
    { id: 'component-types', name: 'component-types', layer: 'shared', tests: { unit: 25, tooling: 9 } },

    { id: 'eslint', name: 'ESLint rules', layer: 'tooling', tests: { unit: 84 } },
    { id: 'ci', name: 'CI scripts', layer: 'tooling', tests: { tooling: 296 } },
    { id: 'hooks', name: 'Claude hooks', layer: 'tooling', tests: { tooling: 181 } },
    { id: 'e2e-harness', name: 'E2E harness', layer: 'tooling', tests: { tooling: 129 } }
  ],
  edges: [
    { from: 'dashboard', to: 'api' },
    { from: 'api', to: 'server' },
    { from: 'server', to: 'neon', label: 'real · 108 files' },
    { from: 'server', to: 'dynamo', label: 'config push', mocked: true },
    { from: 'demo', to: 'edge' },
    { from: 'edge', to: 'dynamo' },
    { from: 'sdk', to: 'ingest' },
    { from: 'ingest', to: 'lambdas' },
    { from: 'lambdas', to: 's3' }
  ]
}
