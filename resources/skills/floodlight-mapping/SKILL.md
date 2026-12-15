---
name: floodlight-mapping
description: Map source code repositories into a Floodlight architecture map through Floodlight's MCP server. Use to onboard a workspace (map every repo), add a repository to an existing map, refresh a read only repo's snapshot from the latest code, or propose a watched repo's structure as a pull request.
---

# Mapping repositories into Floodlight

Floodlight draws a platform's architecture as a map of **nodes** (apps, services, functions, datastores,
outside services, shared packages) and **lines** between them. You build that map by reading the code.
Floodlight has no parsers for this: you are the mapper. These steps are the same whoever runs them (Claude
in a terminal or desktop app now, a built-in agent later); only the runner changes.

## How the tools work

Floodlight's MCP server has four tools: `get_map`, `search_actions`, `describe_action` and `run_action`.
Everything else named in this skill (`create_node`, `link_nodes`, `save_changes`, …) is an **action**:

1. **`search_actions { query }`** finds it by what you want to do ("deploy", "link", "rescan"); an empty
   query lists every action by kind (map, nodes, links, groups, deployments, environments, rescan, CI/CD,
   schemas, flows, workspace, repos, configuration).
2. **`describe_action { name }`** gives its arguments (a JSON schema), what it returns and an example.
3. **`run_action { name, arguments }`** runs it, e.g. `run_action { name: "create_node", arguments: { name:
   "Billing API", group: "interfaces" } }`.

Arguments are checked strictly: an unknown field, a wrong type or a missing required field is refused and
nothing changes, so read the error and fix the call. New actions appear without restarting your session:
search before deciding something can't be done.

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

The actions route each change to the right level for you: `create_node`, `update_node`, `link_nodes` and
the rest write structure into the repo's snapshot (read only) or its pending change (watched), and names,
descriptions, groups and labels into the workspace. A line between nodes of two different repos is
always a workspace line.

## Saving: one batch, one version

Your calls collect as one change. When a piece of work is done, call **`save_map`** (or `save_changes`) with a short
note ("Mapped billing-service and linked it to the web app"). That saves it as one workspace version.
If you forget, it saves itself after 30 seconds without a call, with a generic note, so call it.

## Before you start: read the settings

Call **`get_guidance`** (with the task) or **`get_settings`**. They give the workspace, each repo's id, URL,
branch and mode, whether it's **cloned on this device** and where, and the commit its structure was
mapped from. A repo with a **`pin`** was added from its URL alone: Floodlight has that commit in its own
copy, so read it with **`repo_tree`** and **`read_file`** and don't clone it. Otherwise read the code from
the clone path when there is one. When a repo isn't cloned here, clone it
yourself into a temporary folder (`git clone --depth 1 --branch <branch> <url> <folder>`), or ask the person
where it is; then `set_repository { repo, clone_path }` records the path for this device.

Always read the **branch the repo follows** (`branch`; its default branch when absent), at its latest
commit. Note the commit (`git rev-parse HEAD`) for `record_read`.

## Tasks

### Map a repo from its URL alone (no clone)

The person gives you a repo's URL and nothing else. Nobody clones anything: Floodlight fetches one commit
with this machine's git and reads it there, and so do you.

1. **`create_workspace { name, repo_url }`** (or, into the open workspace, `add_repository { url, mode:
   "readonly" }`). Floodlight finds the default branch's latest commit, fetches only that commit, pins the
   repo to it read only, reads it once, and returns the commit and the top of the file tree. If git on this
   machine can't reach the repo, the action says so in plain words: tell the person. Never ask them for
   credentials or a token: git's own access is the only way in.
2. **Read it** with `repo_tree { repo, path?, depth? }` (paged; folders past `depth` come back with a file
   count, so start shallow and go into what matters) and `read_file { repo, path, start_line?, end_line? }`
   (line numbered, cut at 1,500 lines: it tells you where to go on). Read the files that matter, in the
   order of **How to read a repo**: docs, manifests, infrastructure, routes, migrations, tests.
3. **Build the map**: nodes (`create_node` with `repo` and a `group`, `type`, `stack`, `blurb`), lines
   (`link_nodes`), and schemas (`set_node_schema`), as in **Add a repository** steps 3 to 6.
4. **Write the plugin rules** with `set_plugin_rules { repo, plugin, rules }`. Floodlight's runners follow
   them at the pinned commit, and the action returns what they found:
   - `code`: the paths each node owns, `{ "<node id>": ["apps/web/", "packages/ui/"] }`. A node's source
     files, tests and pages are the files under its paths.
   - `testing`: test kind rules, `[{ "path": "e2e/smoke", "kind": "smoke" }, …]` (unit, smoke,
     regression, e2e, tooling), for test folders whose kind the folder name doesn't say.
   - `pages`: where a web app's pages are, when the result shows no pages for it (any framework Floodlight
     doesn't read itself: Vue, SvelteKit, Remix, Rails, PHP…), `{ "<node id>": [{ "files":
     "web/src/pages/**/*.vue", "root": "web/src/pages" }] }`; `kind: "api"` and a `prefix` for API routes.
5. **Check the results.** Every result lists the **files no node owns**, by folder. Code folders there
   belong to a node (add them to its paths) or are a node you haven't made yet; config, docs and scripts
   can stay unowned. Check the test counts and pages look like the code you read. Fix the rules and look
   again.
6. **`save_map { note }`**: saves it as one workspace version, stamped with the commit you mapped.

A pinned repo stays at its commit: the map, rules and runners all describe that commit. The person moves
it on with **Read the latest** in the app.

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

## Configuring the workspace

Everything the person can set in the app's configuration, you can set too. Read it first with
**`get_configuration`**: the name, the environments, every extension (on or off, required, whether it needs
configuration), the test-kind rules, and whether Sentry is connected on this device. Nothing shows made-up
numbers: where an extension still needs something on a node (not linked to Sentry, no address in an
environment), `get_node` lists it under `needs`, and the app shows it on that node.

- `rename_workspace { name }`.
- **Environments.** `set_environment_stack { environments }` defines the whole stack in order, top first:
  `[{ name: "Production", sentry: "production" }, { name: "UAT" }, { name: "Dev" }]`. They're the
  workspace's, shared by every repo, so **standardize**: one Dev, one UAT, one Production across 100 repos,
  even when repos call them `qa`, `staging` or `release/*`. Map each repo's own names onto the standard
  ones as you read its pipelines, and tell the person where a repo doesn't match. Keep an existing one's
  `id` to keep its data.
- **What runs where.** `set_environments { id, in }` for a node, `set_environments { from, to, in }` for a
  line: the environments it's deployed in. Dev is often slimmer; UAT is usually close to Production. Read
  it from the deploy pipelines and infrastructure code (workflow targets, Terraform workspaces, per-stage
  config). Infrastructure that isn't automated can still be written down: say `inferred` and why.
- **Deployments.** `set_deployment { name, host, urls, nodes }` for each thing built and shipped as a unit:
  each Vercel project, Lambda stack, Cloudflare Worker. Two Vercel projects from one repo are two
  deployments; a shared package bundled into both is in both. Read them from `vercel.json`, Terraform,
  `wrangler.toml` and deploy workflows. Give each deployment its base address per environment once; a node
  in it then needs at most its path (`set_node_url { id, path: "/api" }`), and only gets a `url` of its own
  when it really lives elsewhere. The map can group by deployment, apart from grouping by provider.
- **Extensions.** `set_extensions { on, off }` adds or removes them. Most are bases with plugins: Testing
  (Playwright, Vitest/Jest), Pages (Next.js, ASP.NET Core, Sitemap), Errors (Sentry). Adding a plugin adds
  its base; removing a base removes its plugins. Add the plugins that match what the code uses (an
  ASP.NET Core repo wants ASP.NET Core; a Sentry SDK in the code wants Sentry). Required ones (Code,
  Testing) can't be removed.
- **Outside services.** `link_node_to_sentry { id, project, filter? }` for each node running your own code
  (apps, APIs, workers), from Sentry's own project list. When a plugin's service isn't connected,
  call `connect_service { plugin }`: your client opens Floodlight's own page (MCP URL mode elicitation) or
  Floodlight opens the plugin's Configure, and the person types the secret there. Never ask for a token
  in the chat, and if one is pasted, don't use it: send them to the page. `get_configuration` marks a plugin that can't run yet with `needsConfiguration`: tell the person
  what's missing rather than working around it.
- **Test kinds.** `set_test_kind_rule { path, kind, node?, repo? }` says what tests a folder holds;
  `remove_test_kind_rule { path, repo? }`.
- **Lines found from tests.** `unlink_nodes` hides one (it can't be removed); `link_nodes` shows it again.

## Rules

- Use real ids from `get_map` for existing nodes. Ids you create are made from the name.
- Don't change what the person set by hand (`addedByHand` nodes, names and groups they chose) unless asked.
- Keep each repo's nodes to what matters to someone learning the platform: deployables, datastores,
  outside services, and the parts inside them as inside nodes. Not every folder.
- Save with `save_changes` and a note when each piece of work is done.
