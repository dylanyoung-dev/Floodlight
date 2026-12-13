import { testsOf, testFilesOf, coverageOf, type Coverage } from '../shared/extensions'
import { addressOf, deploymentId, deploymentsOf, type Deployment } from '../shared/deployments'
import type { ErrorsNode } from '../shared/extensions'
import { configuredEnvironments, environmentsOf } from '../shared/environments'
import { activate, deactivate, EXTENSIONS, type ExtensionId } from '../shared/extensions'
import { enabledExtensions } from './extensions'
import type { Pipeline, PipelineNote, Kind, KindRule, Edge, LinkKind, LinkTiming, Audience, MapLayout, NodeCategory, NodeRole, ProjectConfig, SectionConfig, Snapshot, Surface, Tech } from '../shared/types'
import { KINDS, LINK_KINDS, timingOf, LAYERS, TECH_SERVICES, TECH_TYPES, categoryOf, total } from '../shared/types'
import { BUILTIN_GROUPS, builtinGroupOf, targetOf } from '../shared/map'
import { parseRoutes } from '../shared/openapi'
import { applyGroups, checkSchema, mergeSchema, summaryOf, type NodeSchema } from '../shared/schema'
import { checkFlow, slug, summaryOfFlow, type SavedFlow } from '../shared/flows'

// The map's groups and nodes as tools for Claude (see mcpServer.ts). A node is a section of the project
// configuration; a group is one of Floodlight's (from a node's layer) or one the person added (layout.json).
// Changes go through the same saves as the app, so the window shows them at once.

export interface MapOps {
  project(): ProjectConfig | null
  snapshot(): Snapshot | null
  layout(): MapLayout
  saveProject(c: ProjectConfig): { ok: true; config: ProjectConfig } | { error: string }
  saveLayout(l: MapLayout): void
  getSchema(node: string): NodeSchema | null // a node's schema (see shared/schema.ts)
  saveSchema(node: string, schema: NodeSchema | null): void // null: remove it
  flows(): SavedFlow[] // the saved flows (see shared/flows.ts)
  saveFlow(flow: SavedFlow): void
  draft(): SavedFlow | null // the flow shown on the fly, not saved
  showFlow(flow: SavedFlow): void // shows it in the window at once, without saving it
  deleteFlow(id: string): boolean
  sentry?(): { connected: boolean; org?: string } // this device's Sentry connection (never its token)
  connected?(id: string): boolean // a plugin's service is connected on this device
  screenshot?(node: string): Promise<unknown> // a web app's pages, now, in the picked environment
  environment?(): string // the environment picked on this device (its id)
  pipelines?(): Pipeline[] // the CI/CD: workflow files with what's been said about them (main/pipelines.ts)
}

type Args = Record<string, unknown>
// A node's errors for Claude: the totals and its top issues, and where they came from.
const errorsSummary = (e: ErrorsNode): Record<string, unknown> => ({
  last7Days: e.events,
  weekBefore: e.previous,
  users: e.users,
  ...(e.source ? { source: e.source } : {}),
  topIssues: e.issues.slice(0, 5).map((i) => ({ title: i.title, level: i.level, events: i.events, users: i.users, ...(i.id ? { id: i.id } : {}) }))
})
const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '')
const list = (v: unknown): string[] | undefined => (Array.isArray(v) ? v.map(str).filter(Boolean) : undefined)
const has = (a: Args, k: string): boolean => Object.prototype.hasOwnProperty.call(a, k) && a[k] !== undefined
const TYPES = new Set<string>(TECH_TYPES)
const SERVICES = new Set(TECH_SERVICES.flatMap((g) => g.items))

const GROUP_PROP = {
  type: 'string',
  description: "A group id from get_map: one of Floodlight's (who-team, who-public, who-customers, who-ai, interfaces, internal, data, outside, shared, tooling), which sets the node's layer, or one you added (g-…), which only changes the map."
}
const TECH_PROPS = {
  type: { type: ['string', 'null'], enum: [...TECH_TYPES, null], description: 'The broad kind of node (get_node_types). null clears it.' },
  stack: { type: 'array', items: { type: 'string' }, description: 'What it is built on, specific first-class names (Next.js, Cloudflare Workers, Neon, DynamoDB…), shown as icons. Replaces the whole list; [] clears it.' },
  category: {
    type: ['string', 'null'],
    enum: ['product', 'integration', 'code', null],
    description: "What it is to the product: product (built into the platform), integration (a third-party service the product connects to for its customers, e.g. a CMS like Contentful), code (shared libraries, test suites, scripts). The flow map shows product nodes and the rest on request. null goes back to the default (code for shared and tooling, else product)."
  },
  role: {
    type: ['string', 'null'],
    enum: ['entry', 'service', 'end', null],
    description: "Its place in the flow view: entry (where people, sites or other systems come in; laid out first), service (does the work for others), end (where things end up, e.g. data stores and outside services; laid out last). null clears it. Only set it when you're sure; the person sets most by hand."
  }
}

const NODE_FIELDS = ['config', 'links', 'tests', 'coverage', 'deployments', 'schema', 'inside', 'pages', 'screenshots', 'errors'] as const

export const MAP_TOOLS = [
  {
    name: 'get_map',
    description:
      "The active project's architectural map: every group (Floodlight's, from the nodes' layers, and the ones added by hand) with the nodes in it, and each node's id, name, type, stack, layer, deployments, test counts and share of files with a test; every line with its details; the environments and deployments (host, base address per environment, nodes); where it was read from (commit, when); and the nodes not on the map. Start here. Change environments with set_environment_stack, deployments with set_deployment, a node's or line's environments with set_environments.",
    inputSchema: { type: 'object', properties: {} }
  },
  {
    name: 'get_node_types',
    description: 'The node types and services a node can be (its type and stack), the layers, and what each of Floodlight’s groups means.',
    inputSchema: { type: 'object', properties: {} }
  },
  {
    name: 'get_node',
    description: 'One node in full: its configuration (folders, imports, type, stack), its group, tests by kind, the files without a test, its lines in and out with their details, its deployments and address, and its pages and screenshots. fields limits it to what you need.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        fields: { type: 'array', items: { type: 'string', enum: [...NODE_FIELDS] }, description: 'Only these parts (its id, name, type and stack always come back): config (folders, imports, blurb, group), links, tests, coverage, deployments (and address), schema, inside, pages, screenshots, errors. Default: all.' }
      },
      required: ['id']
    }
  },
  {
    name: 'create_node',
    description: 'Add a node (a section) to the map. With no folders or imports it counts no tests until it gets some.',
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string' },
        group: { ...GROUP_PROP, description: `${GROUP_PROP.description} Default internal.` },
        ...TECH_PROPS,
        blurb: { type: 'string', description: 'One line shown when it is selected.' },
        paths: { type: 'array', items: { type: 'string' }, description: 'Repo folders whose test files count toward it, e.g. apps/billing.' },
        imports: { type: 'array', items: { type: 'string' }, description: 'Modules whose importing test files count toward it, e.g. @aws-sdk/client-s3.' },
        repo: { type: 'string', description: "The workspace repo it's in (get_settings for the ids). Default: the first repo." },
        on_map: { type: 'boolean', description: 'false: a part inside another node (shown inside its parent, found by its folders), not on the map itself. Default true.' },
        basis: { type: 'string', enum: ['code', 'inferred'], description: 'code: the code shows it directly; inferred: your reasoned guess (config, names, docs).' },
        evidence: { type: 'array', items: { type: 'string' }, description: 'The files that show it, repo-relative.' },
      },
      required: ['name']
    }
  },
  {
    name: 'update_node',
    description: "Change a node: rename it, move it to another group, set its type and stack, its blurb, folders or imports. Leave out what shouldn't change.",
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        name: { type: 'string' },
        group: GROUP_PROP,
        ...TECH_PROPS,
        blurb: { type: 'string' },
        paths: { type: 'array', items: { type: 'string' } },
        imports: { type: 'array', items: { type: 'string' } },
        on_map: { type: 'boolean', description: 'false: show it inside its parent instead of on the map.' },
        basis: { type: 'string', enum: ['code', 'inferred'], description: 'code: the code shows it directly; inferred: your reasoned guess (config, names, docs).' },
        evidence: { type: 'array', items: { type: 'string' }, description: 'The files that show it, repo-relative.' },
      },
      required: ['id']
    }
  },
  {
    name: 'get_configuration',
    description: "The workspace's configuration in one place: its name, its environments (top of the stack first, with their Sentry names), every extension (on or off, required, sample data), the test-kind rules for folders, and whether Sentry is connected on this device. Read it before changing any of them.",
    inputSchema: { type: 'object', properties: {} }
  },
  {
    name: 'rename_workspace',
    description: 'Rename the open workspace.',
    inputSchema: { type: 'object', properties: { name: { type: 'string' } }, required: ['name'] }
  },
  {
    name: 'set_environment_stack',
    description: "Define the workspace's environments, the whole list in order: the top of the stack first (Production), down to the bottom (Dev). They're shared by every repo in the workspace: standardize on one set (Dev, UAT, Production) even when repos name them differently, and say so in each one's description if it helps. Keep an existing one's id to keep what's left out of it and its data; one without an id gets one from its name. An environment dropped from the list takes its notIn entries with it.",
    inputSchema: {
      type: 'object',
      properties: {
        environments: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              id: { type: 'string', description: "An existing one's id (get_configuration); leave out for a new one." },
              name: { type: 'string' },
              sentry: { type: ['string', 'null'], description: 'Its name in Sentry (e.g. "production"), so Errors counts only its errors; null: every Sentry environment.' }
            },
            required: ['name']
          }
        }
      },
      required: ['environments']
    }
  },
  {
    name: 'set_extensions',
    description: "Add extensions to the workspace or remove them, for everyone on it (get_configuration lists them all, by category). Adding one adds what it builds on (a plugin adds its base); removing one removes what builds on it. Required ones can't be removed. A plugin with needsConfiguration doesn't run until it's set up; a service connection (Sentry's token) is made by the person beside the plugin, never through you.",
    inputSchema: {
      type: 'object',
      properties: {
        on: { type: 'array', items: { type: 'string' }, description: 'Extension ids to turn on.' },
        off: { type: 'array', items: { type: 'string' }, description: 'Extension ids to turn off.' }
      }
    }
  },
  {
    name: 'set_test_kind_rule',
    description: 'Say what kind of tests are under a folder (unit, smoke, regression, e2e…), and optionally which node they count toward instead of their folder\'s. The deepest matching folder wins. Replaces a rule for the same folder and repo.',
    inputSchema: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'The folder, repo-relative, e.g. tests/smoke.' },
        kind: { type: 'string', enum: [...KINDS] },
        node: { type: 'string', description: "Optional: count these tests toward this node instead of their folder's." },
        repo: { type: 'string', description: 'Which repo; the first when left out.' }
      },
      required: ['path', 'kind']
    }
  },
  {
    name: 'remove_test_kind_rule',
    description: 'Remove the test-kind rule for a folder.',
    inputSchema: { type: 'object', properties: { path: { type: 'string' }, repo: { type: 'string' } }, required: ['path'] }
  },
  {
    name: 'set_deployment',
    description: `Add or change a deployment: one thing built and shipped as a unit (a Vercel project, a Lambda stack, a Cloudflare Worker). Two Vercel projects are two deployments, even in one repo. Nodes name the deployments they ship in; a shared package bundled into two apps is in both. A deployment holds its host and its base address in each environment, which the nodes in it use (plus their path, set_node_url { path }), so set the address here once rather than on each node. Read them from vercel.json, Terraform, wrangler.toml, deploy workflows. Keep an id to change one; leave it out for a new one. nodes, when given, is the whole list of nodes in it.`,
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        name: { type: 'string', description: 'e.g. "AmplifyUP app"; needed for a new one' },
        host: { type: ['string', 'null'], description: 'Vercel, AWS, Cloudflare…' },
        urls: { type: 'object', description: 'Its base address by environment id: { "default": "https://app.acme.com", "dev": "http://localhost:3000" }. null for an environment clears it.', additionalProperties: { type: ['string', 'null'] } },
        nodes: { type: 'array', items: { type: 'string' }, description: 'node ids (get_map)' }
      }
    }
  },
  {
    name: 'get_pipelines',
    description: "The CI/CD: each GitHub Actions workflow read from the repos (its triggers, jobs, what it deploys, the nodes it touches) and the pipelines added with set_pipeline, with the deployments and environments each ships to.",
    inputSchema: { type: 'object', properties: {} }
  },
  {
    name: 'set_pipeline',
    description: "Say what a pipeline ships: which deployments (set_deployment) to which environments, and the nodes it touches. Give a workflow's id (get_pipelines) to add to what its file shows, or leave the id out to add one with no workflow file, like a host's git integration (Vercel deploying main to Production, previews on pull requests); that needs a name. Leave out what shouldn't change; null or [] clears a field.",
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: "A pipeline's id (get_pipelines): a workflow's, or one added here." },
        name: { type: 'string' },
        repo: { type: 'string', description: 'The repo it builds (get_settings); default the first.' },
        trigger: { type: ['string', 'null'], description: 'When it runs, e.g. "Push → main", "Pull request".' },
        deployments: { type: ['array', 'null'], items: { type: 'string' }, description: 'Deployment ids it ships.' },
        environments: { type: ['array', 'null'], items: { type: 'string' }, description: 'Environment ids it ships to (get_map).' },
        nodes: { type: ['array', 'null'], items: { type: 'string' }, description: "The nodes it touches; replaces what a workflow's filters matched." },
        notes: { type: ['string', 'null'] }
      }
    }
  },
  {
    name: 'remove_pipeline',
    description: "Remove a pipeline added with set_pipeline, or what was said about a workflow (the workflow itself stays: it's read from its file).",
    inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] }
  },
  {
    name: 'remove_deployment',
    description: 'Remove a deployment; its nodes stay on the map, just no longer in it.',
    inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] }
  },
  {
    name: 'set_node_url',
    description: "A node's address in an environment, where Screenshots opens its pages. Usually the node's deployment has the base address (set_deployment) and the node needs at most its path under it (path: \"/api\"); give url only when it lives at an address of its own (https://shop.acme.com in Production, http://localhost:3000 in Dev), which wins over its deployment's. null clears either.",
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        environment: { type: 'string', description: "An environment id (get_configuration); the one picked on this device when left out. Only for url." },
        url: { type: ['string', 'null'] },
        path: { type: ['string', 'null'], description: 'its path under its deployment\'s address, the same in every environment' }
      },
      required: ['id']
    }
  },
  {
    name: 'take_screenshots',
    description: "Open each page of a web app in a browser at its address in the environment picked on this device, and keep a picture of each. Needs the Screenshots extension on and the node's address (set_node_url). Pages behind a sign-in come back as 'sign in first': the person signs in once from the app (Pages → Sign in). Dynamic routes need an example path (from generateStaticParams, a spec, or set by hand).",
    inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] }
  },
  {
    name: 'set_environments',
    description: "Say which environments a node or a line is deployed in, so each environment's flow shows only what it has (Dev is often slimmer; UAT close to Production). Give a node's id, or a line's from and to. in: the environment ids it's in (get_workspace lists them, top of the stack first); every one when left out. The others leave it out.",
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'A node.' },
        from: { type: 'string', description: 'Or a line: the node it starts at…' },
        to: { type: 'string', description: '…and the one it ends at.' },
        in: { type: 'array', items: { type: 'string' }, description: 'The environment ids it is in.' }
      }
    }
  },
  {
    name: 'connect_service',
    description: "Ask the person to connect a plugin's outside service on this device (plugin: 'sentry'), when get_configuration says it needsConfiguration. You never see or handle the secret: Floodlight asks your client to open its own page (MCP URL mode elicitation), where the person types it, or opens the plugin's Configure in the Floodlight window. Don't ask for a token in the chat, and don't accept one pasted there: send them to the page instead. Answers connected: true once it's done.",
    inputSchema: {
      type: 'object',
      required: ['plugin'],
      properties: { plugin: { type: 'string', description: "The plugin's id, from get_configuration (sentry)." } }
    }
  },
  {
    name: 'link_node_to_sentry',
    description: "Link a node to its Sentry project, so the Errors extension shows that project's errors on it. Use the project's slug (find it with Sentry's own tools: find_projects). When several nodes share one project, give each a filter: a Sentry search that picks its part, such as transaction:/api/orders* or tags[service]:worker. project: '' unlinks it. Link the nodes running your own code (apps, APIs, workers); datastores and outside services have no Sentry project.",
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        project: { type: 'string', description: "The Sentry project's slug; '' to unlink." },
        filter: { type: 'string', description: 'Optional Sentry search for the part of the project that is this node.' }
      },
      required: ['id', 'project']
    }
  },
  {
    name: 'remove_node',
    description: 'Take a node off the map: it is turned off (it can be turned back on), or deleted with delete: true when it is gone from the code. One added by hand with no folders or imports is deleted.',
    inputSchema: { type: 'object', properties: { id: { type: 'string' }, delete: { type: 'boolean', description: "true: it's gone from the code (a refresh): delete it from the repo's structure, not only take it off the map." } }, required: ['id'] }
  },
  {
    name: 'create_group',
    description: "Add a group of your own to the map, optionally moving nodes into it. It only changes the map, not the nodes' layers.",
    inputSchema: {
      type: 'object',
      properties: { label: { type: 'string' }, hint: { type: 'string', description: 'A short description shown after the name.' }, nodes: { type: 'array', items: { type: 'string' }, description: 'Node ids to move into it.' } },
      required: ['label']
    }
  },
  {
    name: 'update_group',
    description: "Rename a group you added, or change its description. Floodlight's own groups can't be renamed.",
    inputSchema: { type: 'object', properties: { id: { type: 'string' }, label: { type: 'string' }, hint: { type: 'string' } }, required: ['id'] }
  },
  {
    name: 'link_nodes',
    description:
      'Link two nodes, which draws a line on the map from one to the other: "from" uses, calls or depends on "to". Linking an already linked pair updates it: only the fields given change (null clears one). Also describes the link: how (kind), when (timing), what it uses (endpoints: API routes, events, queues, tables), a schedule for batch work, and notes. Read the code to fill these in. A line Floodlight found from tests (fromTests in get_map) becomes a link of yours when you describe it.',
    inputSchema: {
      type: 'object',
      properties: {
        from: { type: 'string', description: 'The node that uses the other.' },
        to: { type: 'string', description: 'The node it uses.' },
        label: { type: 'string', description: 'Shown on the line, e.g. "REST", "queue", "reads".' },
        mocked: { type: 'boolean', description: 'A dashed line: this hop is mocked in tests.' },
        kind: { type: ['string', 'null'], enum: [...LINK_KINDS.map((k) => k.id), null], description: 'How "from" reaches "to": api, webhook, event, queue, stream, database, storage, job (scheduled), sdk (a library call).' },
        timing: { type: ['string', 'null'], enum: ['realtime', 'async', 'batch', null], description: "When: realtime (request and response), async (soon after, through an event, queue or stream), batch (on a schedule). Leave it out when the kind implies it (api, webhook, database, sdk: realtime; event, queue, stream, storage: async; job: batch)." },
        spec: { type: ['string', 'null'], description: 'For an api or webhook link: the routes it calls, as OpenAPI-style YAML. A paths: map of path → method → { summary, parameters, requestBody, responses }, e.g. "paths:\n  /v1/track:\n    post:\n      summary: Record an event". Only the routes this link uses, not the whole API. Replaces the spec.' },
        endpoints: { type: ['array', 'null'], items: { type: 'string' }, description: 'For other links: what it uses, e.g. events, queues, tables or buckets. Replaces the list.' },
        schedule: { type: ['string', 'null'], description: 'For batch work: when it runs, e.g. "every 5 minutes" or "cron(0 2 * * ? *)".' },
        notes: { type: ['string', 'null'], description: 'Anything else worth knowing about the link.' },
        basis: { type: 'string', enum: ['code', 'inferred'], description: 'code: the code shows it directly; inferred: your reasoned guess (config, names, docs).' },
        evidence: { type: 'array', items: { type: 'string' }, description: 'The files that show it, repo-relative.' },
      },
      required: ['from', 'to']
    }
  },
  {
    name: 'unlink_nodes',
    description: "Remove a link between two nodes that was added by hand or with link_nodes. Lines Floodlight found from tests can't be removed here (hide them on the map).",
    inputSchema: { type: 'object', properties: { from: { type: 'string' }, to: { type: 'string' } }, required: ['from', 'to'] }
  },
  {
    name: 'delete_group',
    description: "Delete a group you added. Its nodes go back to Floodlight's groups (by their layer).",
    inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] }
  },
  {
    name: 'set_node_schema',
    description: [
      "Give a node (usually a database) its schema, which Floodlight draws as the node's own level: an ERD for a relational schema, for a document or key-value one, its tables and the keys they share.",
      "Floodlight doesn't read schemas itself: read them from wherever they are (SQL migrations replayed in order, ORM models such as Prisma or Drizzle, Terraform, CloudFormation, DDL, a live database) and convert them to one of these shapes, in JSON:",
      'relational: { kind: "relational", source?, notes?, tables: [{ name, group?, description?, columns: [{ name, type?, pk?, nullable? (false = NOT NULL), unique?, default?, references?: { table, column?, onDelete? }, description? }], indexes?: [{ name?, columns: [..], unique? }] }] }',
      'document: { kind: "document", source?, notes?, collections: [{ name, group?, description?, partitionKey?: { name, type? }, sortKey?: { name, type? }, attributes?: [{ name, type?, description? }], indexes?: [{ name, partitionKey?, sortKey?, projection? }], ttl?, notes? }] }',
      'source says where it was read from (a file path). Give the schema as it is now: after every migration, without dropped tables or columns. For a big schema, send the tables in parts with mode "merge" (same-named tables are replaced); mode "replace" (the default) starts over.',
      'group puts a table in a tree of groups, by its path: "Billing" or "Content/Pages". Floodlight shows one level at a time (groups as boxes, with the keys between them), so group a schema of more than about 25 tables by what the tables are for (its domains); group_schema regroups without sending the schema again.'
    ].join('\n'),
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'The node (see get_map).' },
        schema: { type: 'object', description: 'The schema, in one of the shapes above.' },
        mode: { type: 'string', enum: ['replace', 'merge'], description: 'replace (default) or merge (add to what is there).' }
      },
      required: ['id', 'schema']
    }
  },
  {
    name: 'group_schema',
    description:
      'Put tables (or collections) of a node\'s schema in groups, a tree by path ("Billing", "Content/Pages"), without sending the schema again. groups maps each path to the names that go there; "" takes them out of their group. Tables not named keep theirs.',
    inputSchema: {
      type: 'object',
      properties: { id: { type: 'string' }, groups: { type: 'object', additionalProperties: { type: 'array', items: { type: 'string' } }, description: '{ "Billing": ["plans", "invoices"], "Content/Pages": ["pages", "blocks"] }' } },
      required: ['id', 'groups']
    }
  },
  {
    name: 'save_flow',
    description: [
      'Save a flow: one question about the platform ("How is data ingested?", "What happens when a form is submitted?") answered as the steps across the map, in order. Floodlight lists it under Map and draws it as a diagram of only those nodes, with numbered steps to walk through.',
      'Build it from what is really there: get_map for the nodes and lines, get_node for a node\'s details and the nodes inside it (their ids work here too, to show a flow at a finer grain), and the code for what each step does. Every from and to must be a node id Floodlight knows; unknown ids are refused. A step between nodes the map has no line for is kept but marked as not on the map: add the line with link_nodes if it is real.',
      'Each step is one hop: { from, to, label (a few words, shown on the line), detail? (what happens), data? (what moves), kind? (api, webhook, event, queue, stream, database, storage, job, sdk), timing? (realtime, async, batch), source? (the file that shows it) }. notes gives a node its part in this flow: { "<node id>": "Validates and enriches each event." }. summary answers the question in a sentence or two.',
      'To edit a saved flow, read it with get_flows { id }, change it and save it with the same id (or, without an id, the same title): it replaces the old one and stays a favorite if it was one. Keep a flow to one question and roughly 3 to 15 steps; split a bigger story into several flows.',
      'To show a flow without keeping it (a quick answer, or a draft to look at first), use show_flow instead.'
    ].join('\n'),
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Optional: a short id, to replace a flow saved before. Defaults to a slug of the title.' },
        title: { type: 'string', description: 'The question it answers, e.g. "How data is ingested".' },
        summary: { type: 'string' },
        steps: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              from: { type: 'string' },
              to: { type: 'string' },
              label: { type: 'string' },
              detail: { type: 'string' },
              data: { type: 'string' },
              kind: { type: 'string' },
              timing: { type: 'string', enum: ['realtime', 'async', 'batch'] },
              source: { type: 'string' }
            },
            required: ['from', 'to', 'label']
          }
        },
        notes: { type: 'object', additionalProperties: { type: 'string' } },
        favorite: { type: 'boolean', description: 'Star it on the Saved flows page (the person usually does this).' }
      },
      required: ['title', 'steps']
    }
  },
  {
    name: 'show_flow',
    description:
      'Show a flow in the Floodlight window at once, without saving it: same shape and checks as save_flow (real node ids only). It opens marked as not saved, and the person can save or discard it; save_flow saves it too. Use it to answer a question on the fly, or to show a draft before saving. Showing another replaces it.',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'The question it answers, e.g. "How data is ingested".' },
        summary: { type: 'string' },
        steps: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              from: { type: 'string' },
              to: { type: 'string' },
              label: { type: 'string' },
              detail: { type: 'string' },
              data: { type: 'string' },
              kind: { type: 'string' },
              timing: { type: 'string', enum: ['realtime', 'async', 'batch'] },
              source: { type: 'string' }
            },
            required: ['from', 'to', 'label']
          }
        },
        notes: { type: 'object', additionalProperties: { type: 'string' } }
      },
      required: ['title', 'steps']
    }
  },
  {
    name: 'get_flows',
    description: 'The saved flows (id, title, steps and nodes, whether starred) and the one shown on the fly, if any. Pass an id for one flow in full, to read or edit it ("draft" for the one shown on the fly).',
    inputSchema: { type: 'object', properties: { id: { type: 'string' } } }
  },
  {
    name: 'delete_flow',
    description: 'Delete a saved flow.',
    inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] }
  },
  {
    name: 'get_node_schema',
    description: "A node's schema, as set with set_node_schema.",
    inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] }
  },
  {
    name: 'clear_node_schema',
    description: "Remove a node's schema.",
    inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] }
  }
]

const pct = (c?: Coverage): number | null => (c?.files ? Math.round((c.tested / c.files) * 100) : null)

// A link as the tools show it: its ends, and whatever describes it.
export function linkOut(e: Edge): Record<string, unknown> {
  const t = timingOf(e)
  return {
    from: e.from,
    to: e.to,
    ...(e.label ? { label: e.label } : {}),
    ...(e.mocked ? { mocked: true } : {}),
    ...(e.auto ? { fromTests: true } : {}),
    ...(e.kind ? { kind: e.kind } : {}),
    ...(t.timing ? { timing: t.timing, ...(t.implied ? { timingFromKind: true } : {}) } : {}),
    ...(e.spec ? { spec: e.spec, routes: parseRoutes(e.spec).routes.map((r) => `${r.method} ${r.path}${r.summary ? ` (${r.summary})` : ''}`) } : {}),
    ...(e.endpoints?.length ? { endpoints: e.endpoints } : {}),
    ...(e.schedule ? { schedule: e.schedule } : {}),
    ...(e.notes ? { notes: e.notes } : {})
  }
}

// The details given to link_nodes: only the fields present change; null (or empty) clears one.
function linkDetails(a: Record<string, unknown>): Partial<Edge> {
  const out: Partial<Edge> = {}
  const given = (k: string): boolean => Object.prototype.hasOwnProperty.call(a, k)
  const text = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v.trim() : undefined)
  if (given('kind')) {
    if (a.kind != null && a.kind !== '' && !LINK_KINDS.some((k) => k.id === a.kind)) throw new Error(`"${String(a.kind)}" isn't a kind of link. Use ${LINK_KINDS.map((k) => k.id).join(', ')}.`)
    out.kind = (text(a.kind) as LinkKind | undefined) ?? undefined
  }
  if (given('timing')) {
    if (a.timing != null && a.timing !== '' && !['realtime', 'async', 'batch'].includes(String(a.timing))) throw new Error(`"${String(a.timing)}" isn't a timing. Use realtime, async or batch.`)
    out.timing = (text(a.timing) as LinkTiming | undefined) ?? undefined
  }
  if (given('endpoints')) {
    const list = Array.isArray(a.endpoints) ? a.endpoints.map((x) => String(x).trim()).filter(Boolean) : []
    out.endpoints = list.length ? list : undefined
  }
  if (given('spec')) {
    const spec = typeof a.spec === 'string' && a.spec.trim() ? a.spec.replace(/\s+$/, '') : undefined
    const r = parseRoutes(spec)
    if (r.error) throw new Error(`The spec isn't readable: ${r.error}`)
    out.spec = spec
  }
  if (given('schedule')) out.schedule = text(a.schedule)
  if (given('notes')) out.notes = text(a.notes)
  return out
}

// Thrown when a tool needs a service the person has to connect: the MCP server turns it into a URL mode
// elicitation (Floodlight's own page), or opens the plugin's Configure in the window. Never a secret in Claude.
export class NeedsConnection extends Error {
  constructor(
    public plugin: ExtensionId,
    public connection: string,
    public service: string
  ) {
    super(`${service} isn't connected on this device. The person connects it in Floodlight; never ask them for the token.`)
  }
}

export function callMapTool(ops: MapOps, name: string, a: Args): unknown {
  const project = ops.project()
  if (!project) throw new Error('Floodlight has no project open. Create one in the app first.')
  const snap = ops.snapshot()
  const layout = ops.layout()
  const counted = new Map<string, Surface>([...Object.values(snap?.children ?? {}).flat(), ...(snap?.surfaces ?? [])].map((s) => [s.id, s]))
  const custom = new Map(layout.groups.map((g) => [g.id, g]))
  // Who reaches a top-row node: as configured, or as the read worked it out from its name.
  const audienceOf = (c: SectionConfig): Audience | undefined => c.audience ?? counted.get(c.id)?.audience
  const groupOf = (c: SectionConfig): string => (custom.has(layout.members[c.id] ?? '') ? layout.members[c.id] : builtinGroupOf(c.layer, audienceOf(c)))
  const onMap = project.sections.filter((c) => c.enabled)
  const node = (c: SectionConfig): Record<string, unknown> => {
    const s = counted.get(c.id)
    return {
      id: c.id,
      name: c.name,
      group: groupOf(c),
      layer: c.layer,
      ...(c.layer === 'public' ? { audience: audienceOf(c) ?? 'team' } : {}),
      type: c.tech?.type ?? null,
      stack: c.tech?.stack ?? [],
      ...(c.blurb ? { blurb: c.blurb } : {}),
      ...(c.role ? { role: c.role } : {}),
      ...(c.notIn?.length ? { notIn: c.notIn } : {}),
      ...(c.deployments?.length ? { deployments: c.deployments } : {}),
      category: categoryOf(c),
      tests: s ? total(testsOf(s)) : 0,
      filesTestedPct: pct((s && coverageOf(s))),
      ...(project.repos.length > 1 && c.repo ? { repo: c.repo } : {}),
      ...(c.enabled ? {} : { onMap: false }),
      ...(c.basis === 'hand' || (c.source === 'user' && !c.basis) ? { addedByHand: true } : c.basis ? { basis: c.basis } : {})
    }
  }
  const find = (id: string): SectionConfig => {
    const c = project.sections.find((x) => x.id === id)
    if (!c) throw new Error(`No node "${id}". Use get_map for the ids.`)
    return c
  }
  const groupCheck = (id: string): void => {
    if (!targetOf(id) || (!BUILTIN_GROUPS.some((g) => g.id === id) && !custom.has(id) && !LAYERS.some((l) => l.id === id))) throw new Error(`No group "${id}". Use get_map for the ids.`)
  }
  // Read from code or inferred, and the files that show it: given, else as it was.
  const provenance = (prev: { basis?: SectionConfig['basis']; evidence?: string[] } | undefined): { basis?: SectionConfig['basis']; evidence?: string[] } => {
    const basis = a.basis === 'code' || a.basis === 'inferred' ? a.basis : prev?.basis
    const evidence = has(a, 'evidence') ? list(a.evidence) : prev?.evidence
    return { ...(basis ? { basis } : {}), ...(evidence?.length ? { evidence } : {}) }
  }
  const techOf = (prev: Tech | undefined): Tech | undefined => {
    if (!has(a, 'type') && !has(a, 'stack')) return prev
    const type = has(a, 'type') ? (a.type === null ? undefined : str(a.type) || undefined) : prev?.type
    if (type && !TYPES.has(type)) throw new Error(`"${type}" isn't a node type. Types: ${TECH_TYPES.join(', ')}.`)
    const stack = has(a, 'stack') ? (list(a.stack) ?? []) : (prev?.stack ?? [])
    return type || stack.length ? { ...(type ? { type } : {}), stack } : undefined
  }
  const roleOf = (): NodeRole | undefined => {
    if (a.role === null || a.role === undefined || a.role === '') return undefined
    if (!['entry', 'service', 'end'].includes(str(a.role))) throw new Error(`"${str(a.role)}" isn't a role. Roles: entry, service, end.`)
    return str(a.role) as NodeRole
  }
  const categoryArg = (): NodeCategory | undefined => {
    if (a.category === null || a.category === undefined || a.category === '') return undefined
    if (!['product', 'integration', 'code'].includes(str(a.category))) throw new Error(`"${str(a.category)}" isn't a classification. Use product, integration or code.`)
    return str(a.category) as NodeCategory
  }
  const unknownStack = (t?: Tech): string[] => (t?.stack ?? []).filter((x) => !SERVICES.has(x))
  // Puts a node in a group: a layer in the configuration for Floodlight's groups, a place in layout.json
  // for the person's own. Either way its card goes to the group's next free place.
  const place = (c: SectionConfig, groupId: string, l: MapLayout): { c: SectionConfig; l: MapLayout } => {
    groupCheck(groupId)
    const t = targetOf(groupId)!
    const members = { ...l.members }
    const views = Object.fromEntries(Object.entries(l.views).map(([k, v]) => [k, { ...v, cards: Object.fromEntries(Object.entries(v.cards).filter(([id]) => id !== c.id)) }]))
    if ('custom' in t) return { c, l: { ...l, views, members: { ...members, [c.id]: t.custom } } }
    delete members[c.id]
    return { c: { ...c, layer: t.layer, ...(t.audience ? { audience: t.audience } : {}) }, l: { ...l, views, members } }
  }
  const save = (sections: SectionConfig[]): void => {
    const r = ops.saveProject({ ...project, sections })
    if ('error' in r) throw new Error(r.error)
  }
  const slug = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'node'
  const freeId = (base: string, taken: Set<string>): string => {
    let id = base
    for (let i = 2; taken.has(id); i++) id = `${base}-${i}`
    return id
  }

  switch (name) {
    case 'get_map': {
      const nodes = onMap.map(node)
      const groups = [
        ...BUILTIN_GROUPS.map((g) => ({ id: g.id, label: g.label, hint: g.hint, kind: 'floodlight', layer: g.layer, ...(g.audience ? { audience: g.audience } : {}) })),
        ...layout.groups.map((g) => ({ id: g.id, label: g.label, ...(g.hint ? { hint: g.hint } : {}), kind: 'yours' }))
      ]
        .map((g) => ({ ...g, nodes: nodes.filter((n) => n.group === g.id).map((n) => n.id) }))
        .filter((g) => g.kind === 'yours' || g.nodes.length)
      const lines = (snap?.edges ?? []).map(linkOut)
      const off = project.sections.filter((c) => !c.enabled)
      const parentOf = new Map<string, string>()
      for (const [parent, kids] of Object.entries(snap?.children ?? {})) for (const k of kids) parentOf.set(k.id, parent)
      const VIA = { remote: "the remote's branch", local: 'the local branch', folder: 'the folder on disk', none: 'no code on this device' }
      return {
        project: { id: project.id, name: project.name, commit: snap?.commit ?? null, branch: snap?.branch ?? null },
        source: snap
          ? {
              commit: snap.sha ?? snap.commit ?? null,
              branch: snap.branch ?? null,
              readFrom: snap.via ? VIA[snap.via] : null,
              readAt: new Date(snap.takenAt).toISOString(),
              ...(snap.repoShas && Object.keys(snap.repoShas).length > 1 ? { repos: snap.repoShas } : {}),
              note: 'rescan reads it again now.'
            }
          : null,
        environments: configuredEnvironments(project.environments).map((e) => ({ id: e.id, name: e.name })),
        deployments: (project.deployments ?? []).map((d) => ({ ...d, nodes: project.sections.filter((c) => deploymentsOf(c).includes(d.id)).map((c) => c.id) })),
        groups,
        nodes,
        lines,
        offMap: { count: off.length, note: "Smaller sections inside nodes (inside: the node they're in) and ones turned off. get_node or update_node { on_map: true } works on them.", nodes: off.map((c) => ({ id: c.id, name: c.name, ...(parentOf.has(c.id) ? { inside: parentOf.get(c.id) } : {}) })) }
      }
    }
    case 'get_node_types':
      return {
        types: TECH_TYPES,
        services: TECH_SERVICES,
        note: 'A node has one type (broad) and a stack (specific). Services in this list show their logo; others show as text.',
        layers: LAYERS.map((l) => ({ id: l.id, label: l.label })),
        floodlightGroups: BUILTIN_GROUPS.map((g) => ({ id: g.id, label: g.label, hint: g.hint, puts: g.audience ? `layer public, reached by ${g.audience}` : `layer ${g.layer}` }))
      }
    case 'get_node': {
      const c = find(str(a.id))
      const s = counted.get(c.id)
      const cov = s && coverageOf(s)
      const sch = ops.getSchema(c.id)
      const asked = list(a.fields)
      const bad = asked?.filter((f) => !(NODE_FIELDS as readonly string[]).includes(f))
      if (bad?.length) throw new Error(`No field ${bad.join(', ')}. Fields: ${NODE_FIELDS.join(', ')}.`)
      const want = (f: (typeof NODE_FIELDS)[number]): boolean => !asked?.length || asked.includes(f)
      const { id, name, type, stack, ...rest } = node(c)
      return {
        id,
        name,
        type,
        stack,
        ...(want('config') ? { ...rest, onMap: c.enabled, paths: c.paths ?? [], imports: c.imports ?? [], ...(c.note ? { foundBy: c.note } : {}), ...(c.resources?.length ? { linkedTo: c.resources } : {}) } : {}),
        ...(want('schema') && sch ? { schema: summaryOf(c.id, sch) } : {}),
        ...(want('tests') ? { testsByKind: s ? testsOf(s) : {}, testFilesByKind: s ? testFilesOf(s) : {} } : {}),
        ...(want('coverage') ? { coverage: cov ? { files: cov.files, tested: cov.tested, untestedSample: (cov.untested ?? []).slice(0, 20) } : null } : {}),
        ...(want('links') ? { linesOut: (snap?.edges ?? []).filter((e) => e.from === c.id).map(linkOut), linesIn: (snap?.edges ?? []).filter((e) => e.to === c.id).map(linkOut) } : {}),
        ...(want('inside') ? { inside: (snap?.children?.[c.id] ?? []).map((k) => ({ id: k.id, name: k.name, tests: total(testsOf(k)) })) } : {}),
        ...(want('deployments')
          ? {
              ...(c.deployments?.length ? { deployments: c.deployments } : {}),
              ...(c.urls ? { urls: c.urls } : {}),
              ...(c.urlPath ? { path: c.urlPath } : {}),
              ...(() => {
                const at = ops.environment?.() ?? environmentsOf(project.environments)[0].id
                const ad = addressOf(project, c, at)
                return ad ? { address: { environment: at, url: ad.url, from: ad.from === 'node' ? 'its own' : `deployment ${ad.deployment!.id}` } } : {}
              })(),
              addresses: Object.fromEntries(
                environmentsOf(project.environments).flatMap((e) => {
                  const ad = addressOf(project, c, e.id)
                  return ad ? [[e.id, { url: ad.url, from: ad.from === 'node' ? 'its own' : `deployment ${ad.deployment!.id}` }]] : []
                })
              )
            }
          : {}),
        ...(want('pages') && s?.ext?.pages ? { pages: s.ext.pages.pages.map((p) => ({ route: p.route, kind: p.kind, ...(p.example ? { example: p.example } : {}), ...(p.protected ? { signedIn: true } : {}), ...(p.methods ? { methods: p.methods } : {}), ...(p.file ? { file: p.file } : {}) })) } : {}),
        ...(want('screenshots') && s?.ext?.screenshots ? { screenshots: s.ext.screenshots.shots.map((x) => ({ route: x.route, ...(x.error ? { error: x.error } : { taken: new Date(x.at).toISOString() }) })) } : {}),
        ...(want('errors') && s?.ext?.errors ? { errors: errorsSummary(s.ext.errors) } : {}),
        ...(!asked?.length && s?.ext?.needs && Object.keys(s.ext.needs).length ? { needs: s.ext.needs } : {}) // what each extension still needs on it before it shows anything
      }
    }
    case 'create_node': {
      const label = str(a.name)
      if (!label) throw new Error('Give the node a name.')
      const tech = techOf(undefined)
      const id = freeId(`s-${slug(label)}`, new Set(project.sections.map((x) => x.id)))
      const repo = str(a.repo)
      if (repo && !project.repos.some((r) => r.id === repo)) throw new Error(`No repo "${repo}". Repos: ${project.repos.map((r) => r.id).join(', ')}.`)
      let c: SectionConfig = { id, name: label, layer: 'internal', enabled: a.on_map !== false, source: 'user', ...(repo ? { repo } : {}), ...provenance(undefined), ...(tech ? { tech } : {}), ...(str(a.blurb) ? { blurb: str(a.blurb) } : {}), ...(roleOf() ? { role: roleOf() } : {}), ...(categoryArg() ? { category: categoryArg() } : {}) }
      if (list(a.paths)?.length) c.paths = list(a.paths)
      if (list(a.imports)?.length) c.imports = list(a.imports)
      const placed = place(c, str(a.group) || 'internal', layout)
      c = placed.c
      save([...project.sections, c])
      ops.saveLayout(placed.l)
      const odd = unknownStack(tech)
      return { created: node(c), ...(odd.length ? { note: `No logo for ${odd.join(', ')}; shown as text.` } : {}) }
    }
    case 'update_node': {
      let c = find(str(a.id))
      const tech = techOf(c.tech)
      c = { ...c, ...(str(a.name) ? { name: str(a.name) } : {}), ...(has(a, 'blurb') ? { blurb: str(a.blurb) || undefined } : {}) }
      if (has(a, 'type') || has(a, 'stack')) c.tech = tech
      if (has(a, 'role')) c.role = roleOf()
      if (has(a, 'category')) c.category = categoryArg()
      if (has(a, 'paths')) c.paths = list(a.paths)?.length ? list(a.paths) : undefined
      if (has(a, 'imports')) c.imports = list(a.imports)?.length ? list(a.imports) : undefined
      if (has(a, 'on_map')) c.enabled = a.on_map !== false
      c = { ...c, ...provenance(c) }
      let l = layout
      if (str(a.group)) ({ c, l } = place(c, str(a.group), layout))
      save(project.sections.map((x) => (x.id === c.id ? c : x)))
      if (l !== layout) ops.saveLayout(l)
      const odd = unknownStack(c.tech)
      return { updated: node(c), ...(odd.length ? { note: `No logo for ${odd.join(', ')}; shown as text.` } : {}) }
    }
    case 'get_configuration': {
      const on = enabledExtensions(project.extensions?.off, project.extensions?.on)
      // A plugin that can't run yet, and why: its connection is made by the person, on their device, beside
      // the plugin in the workspace configuration (never through Claude); addresses can be set with set_node_url.
      const needsSetup = (e: (typeof EXTENSIONS)[number]): string | undefined =>
        e.connection && ops.connected && !ops.connected(e.connection.id)
          ? `disabled: not connected to ${e.service} on this device; the person connects it beside the plugin (workspace configuration → Extensions)`
          : undefined
      return {
        name: project.name,
        environments: configuredEnvironments(project.environments).map((e) => ({ ...e, leftOut: project.sections.filter((c) => c.notIn?.includes(e.id)).map((c) => c.id) })),
        deployments: (project.deployments ?? []).map((d) => ({ ...d, nodes: project.sections.filter((c) => deploymentsOf(c).includes(d.id)).map((c) => c.id) })),
        extensions: EXTENSIONS.filter((e) => !e.planned).map((e) => ({ id: e.id, name: e.name, category: e.category, on: on.has(e.id), ...(e.plugsInto ? { pluginOf: e.plugsInto } : {}), ...(e.service ? { service: e.service } : {}), ...(e.required ? { required: true } : {}), ...(e.requires ? { needs: e.requires } : {}), ...(on.has(e.id) && needsSetup(e) ? { needsConfiguration: needsSetup(e) } : {}), what: e.description })),
        testKindRules: project.kindRules.map((k) => ({ path: k.path, kind: k.kind, ...(k.section ? { node: k.section } : {}), ...(k.repo ? { repo: k.repo } : {}), ...(k.source ? { from: k.source } : {}) })),
        sentry: ops.sentry?.() ?? { connected: false }
      }
    }
    case 'rename_workspace': {
      const name = str(a.name)
      if (!name) throw new Error('Give it a name.')
      const r = ops.saveProject({ ...project, name })
      if ('error' in r) throw new Error(r.error)
      return { renamed: name }
    }
    case 'set_environment_stack': {
      const raw = Array.isArray(a.environments) ? (a.environments as Args[]) : []
      if (!raw.length) throw new Error('Give at least one environment, the top of the stack first.')
      const had = configuredEnvironments(project.environments)
      const taken = new Set<string>()
      const environments = raw.map((e) => {
        const name = str(e.name)
        if (!name) throw new Error('Every environment needs a name.')
        const want = str(e.id)
        if (want && !had.some((h) => h.id === want)) throw new Error(`No environment "${want}" to keep. Leave the id out for a new one. Ids now: ${had.map((h) => h.id).join(', ')}.`)
        const id = want || (!had.length && !taken.size ? 'default' : freeId(slug(name) || 'env', new Set([...had.map((h) => h.id), ...taken]))) // the first one set keeps the data filed under 'default'
        if (taken.has(id)) throw new Error(`"${id}" is in the list twice.`)
        taken.add(id)
        const before = had.find((h) => h.id === id)
        const sentry = has(e, 'sentry') ? str(e.sentry) || undefined : before?.sentry
        return { id, name, ...(sentry ? { sentry } : {}) }
      })
      const keep = <T extends { notIn?: string[] }>(x: T): T => {
        const notIn = x.notIn?.filter((n) => taken.has(n))
        return { ...x, notIn: notIn?.length ? notIn : undefined }
      }
      const r = ops.saveProject({ ...project, environments, sections: project.sections.map(keep), edges: project.edges.map(keep) })
      if ('error' in r) throw new Error(r.error)
      const dropped = had.filter((h) => !taken.has(h.id)).map((h) => h.name)
      return { environments, ...(dropped.length ? { dropped } : {}) }
    }
    case 'set_extensions': {
      const on = new Set(list(a.on) ?? [])
      const off = new Set(list(a.off) ?? [])
      for (const id of [...on, ...off]) if (!EXTENSIONS.some((e) => e.id === id)) throw new Error(`No extension "${id}". There are: ${EXTENSIONS.map((e) => e.id).join(', ')}.`)
      const both = [...on].filter((x) => off.has(x))
      if (both.length) throw new Error(`${both.join(', ')}: both on and off.`)
      const required = EXTENSIONS.filter((e) => e.required && off.has(e.id)).map((e) => e.name)
      if (required.length) throw new Error(`${required.join(', ')} can't be turned off: other extensions need it.`)
      // Adding one adds what it builds on; removing one removes what builds on it.
      let ext = project.extensions
      for (const id of on) ext = activate(ext, id as ExtensionId)
      for (const id of off) ext = deactivate(ext, id as ExtensionId)
      const r = ops.saveProject({ ...project, extensions: ext })
      if ('error' in r) throw new Error(r.error)
      const now = enabledExtensions(r.config.extensions?.off, r.config.extensions?.on)
      return { on: EXTENSIONS.filter((e) => now.has(e.id)).map((e) => e.id), off: EXTENSIONS.filter((e) => !now.has(e.id)).map((e) => e.id) }
    }
    case 'set_test_kind_rule': {
      const path = str(a.path).replace(/\\/g, '/').replace(/^\.?\/+|\/+$/g, '')
      const kind = str(a.kind) as Kind
      if (!path) throw new Error('Give the folder.')
      if (!KINDS.includes(kind)) throw new Error(`No test kind "${kind}". Kinds: ${KINDS.join(', ')}.`)
      const repo = str(a.repo) || undefined
      if (repo && !project.repos.some((x) => x.id === repo)) throw new Error(`No repo "${repo}". Repos: ${project.repos.map((x) => x.id).join(', ')}.`)
      const node = str(a.node) ? find(str(a.node)).id : undefined
      const same = (k: KindRule): boolean => k.path === path && (k.repo ?? undefined) === repo
      const rule: KindRule = { path, kind, ...(node ? { section: node } : {}), ...(repo ? { repo } : {}), source: 'set over MCP' }
      const r = ops.saveProject({ ...project, kindRules: [...project.kindRules.filter((k) => !same(k)), rule] })
      if ('error' in r) throw new Error(r.error)
      return { rule: { path, kind, ...(node ? { node } : {}), ...(repo ? { repo } : {}) }, note: 'Counts change on the next read.' }
    }
    case 'remove_test_kind_rule': {
      const path = str(a.path).replace(/\\/g, '/').replace(/^\.?\/+|\/+$/g, '')
      const repo = str(a.repo) || undefined
      const left = project.kindRules.filter((k) => !(k.path === path && (k.repo ?? undefined) === repo))
      if (left.length === project.kindRules.length) throw new Error(`No rule for "${path}".`)
      const r = ops.saveProject({ ...project, kindRules: left })
      if ('error' in r) throw new Error(r.error)
      return { removed: path }
    }
    case 'set_deployment': {
      const all = project.deployments ?? []
      const want = str(a.id)
      const was = want ? all.find((d) => d.id === want) : undefined
      if (want && !was) throw new Error(`No deployment "${want}". Leave the id out for a new one. Ids now: ${all.map((d) => d.id).join(', ') || 'none'}.`)
      const name = str(a.name) || was?.name
      if (!name) throw new Error('A new deployment needs a name.')
      const envs = environmentsOf(project.environments)
      const urls: Record<string, string> = { ...(was?.urls ?? {}) }
      if (a.urls && typeof a.urls === 'object') {
        for (const [k, v] of Object.entries(a.urls as Args)) {
          if (!envs.some((e) => e.id === k)) throw new Error(`No environment "${k}". The workspace has: ${envs.map((e) => e.id).join(', ')}.`)
          const u = str(v)
          if (u && !/^https?:\/\/[^\s/]+/.test(u)) throw new Error(`Give ${k} a full address, starting with http:// or https://.`)
          if (u) urls[k] = u.replace(/\/+$/, '')
          else delete urls[k]
        }
      }
      const host = has(a, 'host') ? str(a.host) || undefined : was?.host
      const id = was?.id ?? deploymentId(name, all.map((d) => d.id))
      const d: Deployment = { id, name, ...(host ? { host } : {}), ...(Object.keys(urls).length ? { urls } : {}) }
      const nodes = list(a.nodes)
      nodes?.forEach((n) => find(n))
      const sections = nodes
        ? project.sections.map((c) => {
            const mine = deploymentsOf(c).filter((x) => x !== id)
            const next = nodes.includes(c.id) ? [...mine, id] : mine
            return next.length === deploymentsOf(c).length && next.every((x, i) => x === deploymentsOf(c)[i]) ? c : { ...c, deployments: next.length ? next : undefined }
          })
        : project.sections
      const r = ops.saveProject({ ...project, deployments: was ? all.map((x) => (x.id === id ? d : x)) : [...all, d], sections })
      if ('error' in r) throw new Error(r.error)
      return { deployment: d, nodes: sections.filter((c) => deploymentsOf(c).includes(id)).map((c) => c.id) }
    }
    case 'get_pipelines': {
      const all = ops.pipelines?.() ?? []
      return {
        pipelines: all.map((p) => ({
          id: p.id,
          name: p.name,
          repo: p.repo,
          ...(p.file ? { file: p.file } : { addedByHand: true }),
          kind: p.kind,
          triggers: p.triggers,
          ...(p.paths.length ? { paths: p.paths } : {}),
          deploys: p.deploys,
          ...(p.deployments ? { deployments: p.deployments } : {}),
          ...(p.environments ? { environments: p.environments } : {}),
          touches: p.everything ? 'every change' : p.touches,
          ...(p.jobs.length ? { jobs: p.jobs.map((j) => ({ id: j.id, ...(j.name !== j.id ? { name: j.name } : {}), ...(j.needs.length ? { needs: j.needs } : {}), ...(j.deploys.length ? { deploys: j.deploys } : {}), ...(j.calls ? { calls: j.calls } : {}) })) } : {}),
          ...(p.notes ? { notes: p.notes } : {})
        })),
        ...(all.length ? {} : { note: "No workflows found: .github/workflows is read from each repo's clone on this device. Add pipelines with no file (a host's git integration) with set_pipeline." })
      }
    }
    case 'set_pipeline': {
      const notes = project.pipelines ?? []
      const files = ops.pipelines?.().filter((p) => !p.stated) ?? []
      let id = str(a.id)
      const was = id ? notes.find((n) => n.id === id) : undefined
      if (id && !was && !files.some((p) => p.id === id)) throw new Error(`No pipeline "${id}". Ids: ${[...files.map((p) => p.id), ...notes.map((n) => n.id)].join(', ') || 'none'}. Leave the id out to add one.`)
      if (!id) {
        if (!str(a.name)) throw new Error('A new pipeline needs a name.')
        id = freeId(`wf:${slug(str(a.name))}`, new Set([...notes.map((n) => n.id), ...files.map((p) => p.id)]))
      }
      const envIds = new Set(environmentsOf(project.environments).map((e) => e.id))
      const depIds = new Set((project.deployments ?? []).map((d) => d.id))
      const field = (k: string): string[] | null | undefined => (has(a, k) ? (a[k] === null ? null : list(a[k])) : undefined)
      const deployments = field('deployments')
      const environments = field('environments')
      const nodes = field('nodes')
      deployments?.forEach((d) => { if (!depIds.has(d)) throw new Error(`No deployment "${d}". Deployments: ${[...depIds].join(', ') || 'none (set_deployment)'}.`) })
      environments?.forEach((e) => { if (!envIds.has(e)) throw new Error(`No environment "${e}". Environments: ${[...envIds].join(', ')}.`) })
      nodes?.forEach((n) => find(n))
      const repo = str(a.repo)
      if (repo && !project.repos.some((r) => r.id === repo)) throw new Error(`No repo "${repo}".`)
      const pick = <T,>(v: T | null | undefined, old: T | undefined): T | undefined => (v === undefined ? old : v === null || (Array.isArray(v) && !v.length) ? undefined : v)
      const text = (k: string): string | null | undefined => (has(a, k) ? str(a[k]) || null : undefined)
      const next: PipelineNote = {
        id,
        ...(files.some((p) => p.id === id) ? {} : { name: str(a.name) || was?.name || id }),
        repo: repo || was?.repo,
        trigger: pick(text('trigger'), was?.trigger),
        deployments: pick(deployments, was?.deployments),
        environments: pick(environments, was?.environments),
        nodes: pick(nodes, was?.nodes),
        notes: pick(text('notes'), was?.notes)
      }
      for (const k of Object.keys(next) as (keyof PipelineNote)[]) if (next[k] === undefined) delete next[k]
      const r = ops.saveProject({ ...project, pipelines: was ? notes.map((n) => (n.id === id ? next : n)) : [...notes, next] })
      if ('error' in r) throw new Error(r.error)
      return { pipeline: next }
    }
    case 'remove_pipeline': {
      const id = str(a.id)
      const notes = project.pipelines ?? []
      if (!notes.some((n) => n.id === id)) throw new Error(`Nothing was said about "${id}". Ones with notes: ${notes.map((n) => n.id).join(', ') || 'none'}.`)
      const r = ops.saveProject({ ...project, pipelines: notes.filter((n) => n.id !== id) })
      if ('error' in r) throw new Error(r.error)
      return { removed: id }
    }
    case 'remove_deployment': {
      const id = str(a.id)
      if (!(project.deployments ?? []).some((d) => d.id === id)) throw new Error(`No deployment "${id}".`)
      const r = ops.saveProject({
        ...project,
        deployments: (project.deployments ?? []).filter((d) => d.id !== id),
        sections: project.sections.map((c) => (deploymentsOf(c).includes(id) ? { ...c, deployments: deploymentsOf(c).filter((x) => x !== id).length ? deploymentsOf(c).filter((x) => x !== id) : undefined } : c))
      })
      if ('error' in r) throw new Error(r.error)
      return { removed: id }
    }
    case 'set_node_url': {
      const c = find(str(a.id))
      if (has(a, 'path') && !has(a, 'url')) {
        const path = str(a.path).replace(/\/+$/, '')
        const urlPath = path ? (path.startsWith('/') ? path : `/${path}`) : undefined
        save(project.sections.map((x) => (x.id === c.id ? { ...x, urlPath } : x)))
        return { node: c.name, path: urlPath ?? null }
      }
      const envs = environmentsOf(project.environments)
      const envId = str(a.environment) || ops.environment?.() || envs[0].id
      const e = envs.find((x) => x.id === envId)
      if (!e) throw new Error(`No environment "${envId}". The workspace has: ${envs.map((x) => x.id).join(', ')}.`)
      const raw = str(a.url)
      if (raw && !/^https?:\/\/[^\s/]+/.test(raw)) throw new Error('Give a full address, starting with http:// or https://.')
      const urls = { ...(c.urls ?? {}) }
      if (raw) urls[e.id] = raw.replace(/\/+$/, '')
      else delete urls[e.id]
      const path = has(a, 'path') ? str(a.path).replace(/\/+$/, '') : undefined
      save(project.sections.map((x) => (x.id === c.id ? { ...x, urls: Object.keys(urls).length ? urls : undefined, ...(path !== undefined ? { urlPath: path ? (path.startsWith('/') ? path : `/${path}`) : undefined } : {}) } : x)))
      return { node: c.name, environment: e.name, url: urls[e.id] ?? null }
    }
    case 'take_screenshots': {
      if (!ops.screenshot) throw new Error("Screenshots can't be taken here.")
      return ops.screenshot(find(str(a.id)).id)
    }
    case 'set_environments': {
      const envs = environmentsOf(project.environments)
      const want = list(a.in)
      const bad = (want ?? []).filter((x) => !envs.some((e) => e.id === x))
      if (bad.length) throw new Error(`No environment ${bad.join(', ')}. The workspace has: ${envs.map((e) => `${e.id} (${e.name})`).join(', ')}.`)
      if (want && !want.length) throw new Error('It has to be in one environment at least: remove_node takes it off the map.')
      const notIn = want ? envs.filter((e) => !want.includes(e.id)).map((e) => e.id) : []
      const where = (ids: string[]): string[] => envs.filter((e) => !ids.includes(e.id)).map((e) => e.name)
      if (str(a.id)) {
        const c = find(str(a.id))
        save(project.sections.map((x) => (x.id === c.id ? { ...x, notIn: notIn.length ? notIn : undefined } : x)))
        return { node: c.name, in: where(notIn) }
      }
      const from = find(str(a.from)), to = find(str(a.to))
      const drawn = (snap?.edges ?? []).find((e) => e.from === from.id && e.to === to.id)
      const had = project.edges.find((e) => e.from === from.id && e.to === to.id)
      if (!had && !drawn) throw new Error(`There's no line from ${from.name} to ${to.name}.`)
      const edges = had ? project.edges.map((e) => (e === had ? { ...e, notIn: notIn.length ? notIn : undefined } : e)) : [...project.edges, { from: from.id, to: to.id, ...(drawn?.label ? { label: drawn.label } : {}), ...(notIn.length ? { notIn } : {}) }]
      const r = ops.saveProject({ ...project, edges })
      if ('error' in r) throw new Error(r.error)
      return { line: `${from.name} → ${to.name}`, in: where(notIn) }
    }
    case 'connect_service': {
      const e = EXTENSIONS.find((x) => x.id === str(a.plugin))
      if (!e?.connection) throw new Error(`"${str(a.plugin)}" has nothing to connect. Plugins with a service: ${EXTENSIONS.filter((x) => x.connection).map((x) => x.id).join(', ')}.`)
      if (ops.connected?.(e.connection.id)) return { plugin: e.id, connected: true }
      throw new NeedsConnection(e.id, e.connection.id, e.service ?? e.name)
    }
    case 'link_node_to_sentry': {
      const c = find(str(a.id))
      const slug_ = str(a.project)
      const others = (c.resources ?? []).filter((r) => r.provider !== 'sentry')
      const resources = slug_ ? [...others, { provider: 'sentry', kind: 'project', id: slug_, ...(str(a.filter) ? { filter: str(a.filter) } : {}) }] : others
      save(project.sections.map((x) => (x.id === c.id ? { ...x, resources: resources.length ? resources : undefined } : x)))
      return slug_
        ? { linked: c.name, sentry: slug_, ...(str(a.filter) ? { filter: str(a.filter) } : {}), note: "Its errors show once the Sentry plugin is added to the workspace and connected on this device (connect_service)." }
        : { unlinked: c.name }
    }
    case 'remove_node': {
      const c = find(str(a.id))
      // delete: gone from the code (a refresh), so out of the structure; else only off the map.
      const drop = a.delete === true || (c.source === 'user' && !c.paths?.length && !c.imports?.length)
      const r = ops.saveProject({
        ...project,
        sections: project.sections.flatMap((x) => (x.id !== c.id ? [x] : drop ? [] : [{ ...x, enabled: false }])),
        edges: project.edges.filter((e) => e.from !== c.id && e.to !== c.id)
      })
      if ('error' in r) throw new Error(r.error)
      if (layout.members[c.id]) ops.saveLayout({ ...layout, members: Object.fromEntries(Object.entries(layout.members).filter(([k]) => k !== c.id)) })
      return { removed: c.name, how: drop ? 'deleted' : 'turned off (Project configuration → Sections turns it back on)' }
    }
    case 'set_node_schema': {
      const c = find(str(a.id))
      const r = checkSchema(a.schema)
      if (!r.schema) throw new Error(`The schema can't be used: ${r.errors.slice(0, 8).join(' ')}${r.errors.length > 8 ? ` (and ${r.errors.length - 8} more)` : ''}`)
      const next = { ...(a.mode === 'merge' ? mergeSchema(ops.getSchema(c.id), r.schema) : r.schema), updatedAt: Date.now() }
      ops.saveSchema(c.id, next)
      const sum = summaryOf(c.id, next)
      return { saved: { node: c.name, kind: sum.kind, [sum.kind === 'relational' ? 'tables' : 'collections']: sum.count }, ...(r.warnings.length ? { warnings: r.warnings.slice(0, 30) } : {}) }
    }
    case 'group_schema': {
      const c = find(str(a.id))
      const old = ops.getSchema(c.id)
      if (!old) throw new Error(`${c.name} has no schema yet (set_node_schema gives it one).`)
      if (!a.groups || typeof a.groups !== 'object' || Array.isArray(a.groups)) throw new Error('groups is an object: { "<group path>": ["<table>", …] }.')
      const r = applyGroups(old, a.groups as Record<string, unknown>)
      ops.saveSchema(c.id, { ...r.schema, updatedAt: Date.now() })
      const items: { group?: string }[] = r.schema.kind === 'relational' ? r.schema.tables : r.schema.collections
      return { moved: r.moved, ...(r.unknown.length ? { notInSchema: r.unknown } : {}), ungrouped: items.filter((t) => !t.group).length, groups: [...new Set(items.flatMap((t) => (t.group ? [t.group] : [])))].sort() }
    }
    case 'save_flow': {
      const lines = new Set([...(snap?.edges ?? []), ...(project.edges ?? [])].map((e) => `${e.from}>${e.to}`))
      const nodes = new Map<string, string>([...counted.values()].map((s) => [s.id, s.name]))
      for (const c of onMap) nodes.set(c.id, c.name)
      const title = str(a.title)
      const all = ops.flows()
      const old = all.find((f) => f.id === (str(a.id) ? slug(str(a.id)) : '')) ?? (str(a.id) ? undefined : all.find((f) => f.title.toLowerCase() === title.toLowerCase()))
      const r = checkFlow(a, { nodes, lines }, Date.now(), old)
      if (!r.flow) throw new Error(`The flow can't be saved: ${r.errors.slice(0, 10).join(' ')}${r.errors.length > 10 ? ` (and ${r.errors.length - 10} more)` : ''}`)
      ops.saveFlow(r.flow)
      return { saved: summaryOfFlow(r.flow), replaced: !!old, ...(r.warnings.length ? { warnings: r.warnings } : {}) }
    }
    case 'show_flow': {
      const lines = new Set([...(snap?.edges ?? []), ...(project.edges ?? [])].map((e) => `${e.from}>${e.to}`))
      const nodes = new Map<string, string>([...counted.values()].map((s) => [s.id, s.name]))
      for (const c of onMap) nodes.set(c.id, c.name)
      const r = checkFlow({ ...a, id: 'draft', favorite: false }, { nodes, lines })
      if (!r.flow) throw new Error(`The flow can't be shown: ${r.errors.slice(0, 10).join(' ')}${r.errors.length > 10 ? ` (and ${r.errors.length - 10} more)` : ''}`)
      ops.showFlow({ ...r.flow, draft: true })
      return { shown: summaryOfFlow(r.flow), saved: false, note: 'Open in the window, not saved: the person can save or discard it, or save_flow saves it.', ...(r.warnings.length ? { warnings: r.warnings } : {}) }
    }
    case 'get_flows': {
      const all = ops.flows()
      const draft = ops.draft()
      if (str(a.id)) {
        if (str(a.id) === 'draft' && draft) return draft
        const f = all.find((x) => x.id === str(a.id))
        if (!f) throw new Error(`No flow "${str(a.id)}". Flows: ${all.map((x) => x.id).join(', ') || 'none yet'}.`)
        return f
      }
      return { flows: all.map(summaryOfFlow), ...(draft ? { shownNotSaved: summaryOfFlow(draft) } : {}) }
    }
    case 'delete_flow': {
      if (!ops.deleteFlow(str(a.id))) throw new Error(`No flow "${str(a.id)}".`)
      return { deleted: str(a.id) }
    }
    case 'get_node_schema': {
      const c = find(str(a.id))
      return ops.getSchema(c.id) ?? { none: `${c.name} has no schema yet (set_node_schema gives it one).` }
    }
    case 'clear_node_schema': {
      const c = find(str(a.id))
      ops.saveSchema(c.id, null)
      return { cleared: c.name }
    }
    case 'link_nodes': {
      const from = find(str(a.from))
      const to = find(str(a.to))
      if (from.id === to.id) throw new Error("A node can't link to itself.")
      const had = project.edges.find((e) => e.from === from.id && e.to === to.id)
      const auto = snap?.edges.find((e) => e.auto && e.from === from.id && e.to === to.id)
      const line: Edge = {
        ...(had ?? { from: from.id, to: to.id, ...(auto?.label ? { label: auto.label } : {}), ...(auto?.mocked ? { mocked: true } : {}) }),
        ...(has(a, 'label') ? { label: str(a.label) || undefined } : {}),
        ...(has(a, 'mocked') ? { mocked: a.mocked === true || undefined } : {}),
        ...linkDetails(a),
        ...provenance(had)
      }
      const r = ops.saveProject({ ...project, edges: had ? project.edges.map((e) => (e === had ? line : e)) : [...project.edges, line] })
      if ('error' in r) throw new Error(r.error)
      if (layout.hidden.includes(`${from.id}>${to.id}`)) ops.saveLayout({ ...layout, hidden: layout.hidden.filter((h) => h !== `${from.id}>${to.id}`) })
      return { [had ? 'updated' : 'linked']: { ...linkOut(line), from: from.name, to: to.name } }
    }
    case 'unlink_nodes': {
      const from = str(a.from)
      const to = str(a.to)
      if (!project.edges.some((e) => e.from === from && e.to === to)) {
        // A line Floodlight drew from the tests: hidden on the map (link_nodes shows it again).
        if (snap?.edges.some((e) => e.auto && e.from === from && e.to === to)) {
          ops.saveLayout({ ...layout, hidden: [...new Set([...layout.hidden, `${from}>${to}`])] })
          return { hidden: { from, to }, note: 'It was found from the tests, so it is hidden rather than removed; link_nodes shows it again.' }
        }
        throw new Error(`No link from "${from}" to "${to}".`)
      }
      const r = ops.saveProject({ ...project, edges: project.edges.filter((e) => !(e.from === from && e.to === to)) })
      if ('error' in r) throw new Error(r.error)
      return { unlinked: { from, to } }
    }
    case 'create_group': {
      const label = str(a.label)
      if (!label) throw new Error('Give the group a label.')
      const id = freeId(`g-${slug(label)}`, new Set([...layout.groups.map((g) => g.id), ...BUILTIN_GROUPS.map((g) => g.id)]))
      let l: MapLayout = { ...layout, groups: [...layout.groups, { id, label, ...(str(a.hint) ? { hint: str(a.hint) } : {}) }] }
      const moved: string[] = []
      for (const nid of list(a.nodes) ?? []) {
        const c = find(nid)
        l = { ...l, members: { ...l.members, [c.id]: id }, views: Object.fromEntries(Object.entries(l.views).map(([k, v]) => [k, { ...v, cards: Object.fromEntries(Object.entries(v.cards).filter(([x]) => x !== c.id)) }])) }
        moved.push(c.id)
      }
      ops.saveLayout(l)
      return { created: { id, label, nodes: moved } }
    }
    case 'update_group': {
      const id = str(a.id)
      const g = custom.get(id)
      if (!g) throw new Error(BUILTIN_GROUPS.some((b) => b.id === id) ? `"${id}" is one of Floodlight's groups; its name comes from the layer and can't change.` : `No group "${id}". Use get_map for the ids.`)
      const next = { ...g, ...(str(a.label) ? { label: str(a.label) } : {}), ...(has(a, 'hint') ? { hint: str(a.hint) || undefined } : {}) }
      ops.saveLayout({ ...layout, groups: layout.groups.map((x) => (x.id === id ? next : x)) })
      return { updated: next }
    }
    case 'delete_group': {
      const id = str(a.id)
      if (!custom.has(id)) throw new Error(BUILTIN_GROUPS.some((b) => b.id === id) ? `"${id}" is one of Floodlight's groups; it shows whenever a node has its layer.` : `No group "${id}".`)
      const back = Object.entries(layout.members).filter(([, v]) => v === id).map(([k]) => k)
      const views = Object.fromEntries(Object.entries(layout.views).map(([k, v]) => [k, { ...v, groups: Object.fromEntries(Object.entries(v.groups).filter(([x]) => x !== id)) }]))
      ops.saveLayout({ ...layout, views, groups: layout.groups.filter((g) => g.id !== id), members: Object.fromEntries(Object.entries(layout.members).filter(([, v]) => v !== id)) })
      return { deleted: custom.get(id)!.label, nodesBack: back }
    }
    default:
      throw new Error(`Unknown tool: ${name}`)
  }
}
