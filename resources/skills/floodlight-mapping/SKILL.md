---
name: floodlight-mapping
description: Map source code repositories into a Floodlight architecture map through Floodlight's MCP server. Use to onboard a workspace (map every repo), add a repository to an existing map, refresh a read only repo's snapshot from the latest code, or propose a watched repo's structure as a pull request.
---

# Mapping repositories into Floodlight

Floodlight draws a platform's architecture as a map of **nodes** (apps, services, functions, datastores,
outside services, shared packages) and **lines** between them. You build that map by reading the code.
Floodlight has no parsers for this: you are the mapper. These steps are the same whoever runs them (Claude
in a terminal or desktop app now, a built-in agent later); only the runner changes.

## The three levels (where your changes go)

- **Structure**: a repo's nodes, lines inside it, test-counting rules (`paths`, `imports`) and schemas.
  It only ever comes from source control. Each repo has a mode:
  - **Read only**: nothing is written to the repo. What you map is kept as the repo's *snapshot* in the
    workspace, stamped with the commit you read (`record_read`). No history: a refresh replaces it.
  - **Watched**: the repo holds its structure in a file (`.floodlight/structure.json` by default), so git
    history is its history. Your changes collect on this device until you open them as a pull request
    (`open_pull_request`). Don't write the file into the repo yourself.
- **Workspace**: what ties repos together: lines between repos, groups, layout, names, descriptions,
  line labels, what's hidden. One file, shared by everyone on the workspace.
- **Personal**: each device's own: where repos are cloned on it, saved flows. Never shared.

The tools route each change to the right level for you: `create_node`, `update_node`, `link_nodes` and
the rest write structure into the repo's snapshot (read only) or its pending change (watched), and names,
descriptions, groups and labels into the workspace. A line between nodes of two different repos is
always a workspace line.

## Saving: one batch, one version

Your calls collect as one change. When a piece of work is done, call **`save_changes`** with a short
note ("Mapped billing-service and linked it to the web app"). That saves it as one workspace version.
If you forget, it saves itself after 30 seconds without a call, with a generic note, so call it.

## Before you start: read the settings

Call **`get_guidance`** (with the task) or **`get_settings`**. They give the workspace, each repo's id, URL,
branch and mode, whether it's **cloned on this device** and where, and the commit its structure was
mapped from. Read the code from the clone path when there is one. When a repo isn't cloned here, clone it
yourself into a temporary folder (`git clone --depth 1 --branch <branch> <url> <folder>`), or ask the person
where it is; then `set_repository { repo, clone_path }` records the path for this device.

Always read the **branch the repo follows** (`branch`; its default branch when absent), at its latest
commit. Note the commit (`git rev-parse HEAD`) for `record_read`.

## Tasks

### Onboard (map every repo)

1. `get_guidance { task: "onboard" }` or `get_settings`. If there's no workspace, the person creates one in
   the app (or `create_workspace { name, file }` when they've said where the file goes).
2. For each repo: map it as in **Add a repository** steps 2 to 6, but save at the end of each repo.
3. Then draw the **lines between repos**: an app calling another repo's API, a worker consuming a queue
   another repo publishes to, a package one repo publishes and another imports. Match them by URL,
   queue/topic/table names, package names, environment variables that hold another service's URL.
4. `get_map` and look at the whole: any node with no lines, any group that's crowded. Tidy groups with
   `create_group` (map-only groups) where it helps. `save_changes`.

### Add a repository

1. If it isn't in the workspace yet: `add_repository { url, name, branch?, mode, clone_path? }`. Read only
   unless the person says watched.
2. Read the repo (see **How to read a repo**) at the followed branch's tip.
3. Create its nodes: `create_node` with `repo` set to the repo's id, a `group`, `type`, `stack`, a one-line
   `blurb`, the `paths` (folders) whose tests count toward it and, for things reached through a library,
   the `imports` (modules) whose importing tests count toward it. Set `basis` and `evidence` (below).
4. Small parts inside a node (feature folders, single functions, route groups) are nodes too: create them
   with their own `paths`, then `remove_node` is **not** how you hide them; set `on_map: false` so they
   show inside their parent rather than on the map.
5. Draw its lines with `link_nodes`, inside the repo and to nodes **already on the map** (other repos,
   outside services). Fill in `kind`, `timing`, `endpoints`, `spec` (for APIs: only the routes this line
   uses), `schedule`, `notes`, `basis`, `evidence`. Don't redo the rest of the map.
6. Datastores with a schema in the code (migrations, ORM models, infrastructure definitions): convert it
   and `set_node_schema`.
7. Read only: `record_read { repo, commit }`. Watched: `open_pull_request { repo }` (see below).
8. `save_changes { note }`.

### Refresh a read only repo

The code moved on; map it again into a new snapshot. `get_node`/`get_map` for what's there, read the
code at the tip, then: `update_node` what changed, `create_node` what's new, `remove_node { id, delete: true }`
what's gone from the code, `link_nodes`/`unlink_nodes` for lines. Keep the ids of nodes that still exist
(the workspace's names, groups and layout hang off them). Then `record_read` with the new commit and
`save_changes`.

### Watched repos

Your changes to a watched repo's structure collect as a pending change on this device and show on the
map at once. When they're ready, `open_pull_request { repo, title?, body? }`: Floodlight writes the
structure file on a new branch off the followed branch (in a throwaway worktree: the person's checkout
isn't touched), pushes it and opens the pull request with `gh`. Once it's merged, the map reads the file
from the repo again and the pending change is done. Don't commit the file yourself, and don't merge.

## How to read a repo

Look in this order, and stop going deeper once the parts are clear:

1. **Docs**: README, `docs/`, architecture notes, ADRs. They name the parts and how they talk.
2. **Package manifests**: `package.json` workspaces, `pnpm-workspace.yaml`, `turbo.json`, `nx.json`,
   `go.mod`, `pyproject.toml`, `Cargo.toml`, `*.csproj`, `pom.xml`. Each deployable app or service is a
   node; shared packages are `shared` nodes.
3. **Apps and services**: `apps/*`, `services/*`, `cmd/*`: web apps (Next.js, Vite, Remix), APIs (route
   handlers, controllers), workers, CLIs, MCP servers.
4. **Functions and workers**: Lambda handlers, Cloudflare Workers (`wrangler.toml`), Vercel/Netlify
   functions, queue consumers, cron jobs.
5. **Infrastructure as code**: Terraform, CDK, SST, Serverless, Pulumi, CloudFormation, `docker-compose`,
   Kubernetes manifests. They name datastores (`data` group), queues and topics, buckets, schedules,
   and which function reads what: the best source for lines.
6. **Migrations and schemas**: SQL migrations, Prisma/Drizzle/TypeORM/Sequelize models, DynamoDB table
   definitions, Mongo models. Datastore nodes, and their schemas.
7. **Config**: `.env.example`, config modules, `wrangler.toml` bindings, `vercel.json`. Service URLs and
   keys reveal outside services (Stripe, Clerk, Sentry, OpenAI…) and lines to other repos.
8. **Calls**: HTTP clients and SDK calls (`fetch`, axios, AWS SDK clients, queue `send`, `publish`)
   confirm lines and give their kind and endpoints.

### Node fields

- `group`: who or what layer: `who-public`/`who-customers`/`who-team`/`who-ai` (public surfaces, by who
  reaches them), `interfaces` (public APIs, SDKs), `internal` (services and workers), `data`
  (datastores, queues, buckets), `outside` (third-party services), `shared` (packages), `tooling`.
- `type`: one of `get_node_types`. `stack`: specific names (Next.js, Cloudflare Workers, DynamoDB…).
- `blurb`: one line, what it does, in plain words.
- `paths`: repo folders whose tests belong to it. `imports`: modules whose importing tests count toward
  it. Floodlight counts tests and coverage from these, so they matter.
- `role`: `entry` for where requests or data come in, `end` for where they finish.

### Read from code, or inferred

Every node and line carries a **`basis`**:

- `code`: the code says so directly (a handler file, a table definition, an SDK call to that queue).
- `inferred`: your reasoned guess (a URL in config pointing at a service, a name match, docs only).

and **`evidence`**: the files that show it, repo-relative (`infra/queues.tf`, `apps/api/src/routes/track.ts`).
Prefer `code`; say `inferred` when you're not sure, so the person knows what to check.

## Rules

- Use real ids from `get_map` for existing nodes. Ids you create are made from the name.
- Don't change what the person set by hand (`addedByHand` nodes, names and groups they chose) unless asked.
- Keep each repo's nodes to what matters to someone learning the platform: deployables, datastores,
  outside services, and the parts inside them as inside nodes. Not every folder.
- Save with `save_changes` and a note when each piece of work is done.
