# Floodlight

A desktop architectural map of the platform, with its test coverage on it. Claude maps its repos into a shared workspace; Floodlight reads each repo (a static parse, no tests run), counts
unit, smoke, regression, e2e and tooling tests per section, and lays the sections out in layers: public
on top, internal below. Each read is compared with the one before, so drift in coverage shows on the map.

Built the same way as Night Shift: Electron + React + Vite (electron-vite), packaged with electron-builder,
and released to Cloudflare R2 with auto-update.

## Develop

```powershell
npm install
npm run dev        # the app, with hot reload
npm test           # vitest
npm run typecheck
```

On first launch Floodlight asks you to create a workspace, or open one.

## Workspaces

A workspace is what Floodlight maps: one or more repos, and the map drawn over them. Switch workspaces, or
add one, from the sidebar. Each workspace's **Configuration** has its file, its repos and where they're
cloned on this device; **Settings** has this device's name, an API key slot (for a built-in agent later),
where specs run and updates.

### Four levels

What Floodlight keeps falls into four levels, so each has one home and one history:

| Level | What | Where | History |
| --- | --- | --- | --- |
| **Structure** | Nodes, lines and schemas read from a repo, and the folders and imports each node counts tests from | Per repo, by its mode (below); cached locally by repo and commit | The repo's |
| **Workspace** | The repos and their modes, lines between repos, groups, names, descriptions, line labels, layout, hidden items, environments, and nodes added by hand | One file you choose (`<name>.floodlight.json`): put it in a synced folder (OneDrive, Dropbox) to share it between devices | Its own versions |
| **Personal** | Views (saved flows, collapse and filter choices), where each repo is cloned on this device, the active workspace | This device only | None |
| **Live** | Tests, coverage, CI, and later errors, cost and performance | This device, per environment | None: rebuilt from structure and the code |

Live data never changes structure or the workspace, and can always be read again.

### Repos: read only or watched

A repo is a URL and a branch. Each has a mode:

- **Read only**: its structure is a snapshot Claude read from the code, kept in the workspace file with
  the commit it was read at. **Refresh** hands it back to Claude to read again.
- **Watched**: its structure is a file in the repo, `.floodlight/structure.json`, so the repo's history is
  its history. Changes made here wait as **pending** on this device until **Open pull request** puts them
  on a branch (from a throwaway worktree) and opens a PR with `gh`. **History** shows the file's commits;
  **View** puts an older one on the map, read only.

A repo needn't be cloned on every device. The map comes from the workspace file, so it draws the same
everywhere. Each device sets its own clone path in the workspace's configuration, and anything that needs
the code (test counts, coverage, the CI/CD view) says the repo isn't cloned on this device.

### Saving, versions and conflicts

Changes save on their own: a couple of seconds after an edit here, or when Claude calls `save_changes`
(with a 30-second quiet spell as the fallback, if it doesn't). Each save is one version of the workspace
file, with who saved it, from which device, a note and what changed. The last 50 are listed in the
configuration, and **Put back** restores one as a new version.

Before saving, Floodlight reads the file again. If another device saved since this one loaded it, nothing
is written: a banner says what each side changed, and you choose **Use theirs** or **Keep mine** (saved as
a new version after theirs, so theirs stays in the history). With nothing unsaved here, another device's
save simply shows up.

Edits made in the app are kept as the workspace's own, marked as by hand, and override what was read;
Claude's go into the repo's structure, each node and line marked as read from code (`basis: code`, with
the files as `evidence`) or `inferred`.

### Connecting a repository

**Connect a repository** takes its URL, a name, the branch, where it's cloned here (optional) and its mode,
then hands off to Claude: it opens Claude Code in a terminal with the right prompt (or copy the prompt
yourself). Claude follows the mapping skill (below) and the map fills in as it saves.

### Moving from projects

Projects from before workspaces are moved in on first start: the repo becomes a read-only repo, its 104
read sections its snapshot, and what was added or changed by hand stays in the workspace. The old files
are kept in `projects\<id>\before-workspace\`. A `migrate.json` in the data folder
(`{ "<project id>": { "file": "...", "name": "..." } }`) says where each workspace file goes; without it,
`Documents\Floodlight`. **Move…** in the configuration moves the file later.

### Sections

Sections are the parts of the platform: the boxes on the map. Claude finds them by reading the repo (see
the skill), and you add your own on the map. The scanner no longer proposes sections: it only counts tests
and coverage for the ones there are.

A test file counts toward the section whose folder holds it (deepest folder wins). Sections matched by
package count every test that imports the package, as **mocked** if the test `vi.mock()`s it and **real**
otherwise. API routes are matched by import through the app's tsconfig alias (`@/app/api`), because route
tests usually live in `tests/` or `features/`.

### Test kinds

Read from the Playwright projects in `playwright.config.*` (e.g. `specs/regression` is regression,
`specs/control-plane` smoke). For each, choose which section those specs exercise. Files no rule covers
get their kind from the folder name: `regression/`, `e2e/`, `harness/` or `scripts/` (tooling),
otherwise unit. Nested checkouts such as git worktrees are skipped.

### The rings

Each card has two rings. The outer ring is the share of the section's source files that a test reaches:
a test imports the file (by relative path, tsconfig alias or workspace package name, but not when it only
mocks it), or is named after it (`foo.test.ts` for `foo.ts`). For a datastore or outside service, the
files counted are the ones that use it. The inner ring has a quarter each for unit, smoke, regression and
e2e, lit when the section has any tests of that kind. It's still a static parse: "reaches" means a test
touches the file, not that every line runs.

### What each section is

In the workspace configuration → Sections, each section has a "What it is" picker: one type (Web app, Database,
Worker…) and the services it's built on (Next.js, Cloudflare Workers, Neon, AWS DynamoDB…). The map shows
an icon for the type and a logo for each service. Floodlight suggests a choice from the section's
package.json, config files, modules and `.env.example` (a lime dot on the picker, "Use this"), but never
sets one by itself. AWS icons are AWS's own Architecture Icons; the other logos come from Simple Icons.

### Lines

Lines run behind the groups and route around them, like elbow connectors: down a clear gutter, across in
the gap above the group they enter, then into the card. "Lines" in the map's toolbar switches between
rounded and square corners.

### The Tests page

Every test by name, in one table: its describe blocks, kind, section, and file and line (a link to the
line on GitHub at the commit that was read). Search covers names, describe blocks and files; filter by
kind, section or skipped. Names are as written in the code, so a title built at runtime shows its template.

### Following the branch

Live data needs no refresh button. For each repo cloned on this device, Floodlight follows its branch on the git remote:
every minute, and when you come back to the window, it asks the remote for the branch's latest commit
(`git ls-remote`). Only when that commit is new, or the configuration was saved, does it read again.
It fetches the commit by URL, which writes nothing but `FETCH_HEAD`, and reads the test files from
git's objects, so your checkout, uncommitted edits and the branch you have checked out don't matter.
Git never prompts: it uses the credentials you already have. With no remote set, or one it can't reach,
it follows your local copy of the branch (shown in amber), and a folder that isn't a git repo is read
as it is on disk when the configuration changes. Click the status in the top bar to check now.
The files a read uses are kept locally by git blob id (`files.cache.gz` beside the project's snapshot),
so after a new commit only the files that changed are read from git.

### The architectural map

An interactive canvas: drag to pan, scroll to zoom. Sections are grouped by who reaches them (your team,
the public, customer sites, AI assistants, then front doors, inside, data), or by layer. Lines to
datastores are drawn from the tests: which section's tests use each datastore, for real or mocked.
Double click a section, or **Open its map**, to see the smaller sections inside it (feature folders,
route groups, single Lambdas), each counted on its own.

### Arranging the map

Edit the map directly; it saves as you go.

- **Move** a section or a group by dragging it. Drag a group's edge or corner to resize it.
- **Drop a section into another group** to move it there. Into one of Floodlight's groups, that changes
  the section's layer (and, in the top row, who reaches it) in the configuration. Into a group you added,
  it only changes the map. Drop it on open canvas and it gets a new group of its own.
- **Every node is a card**, outside services and shared code included, so every link between nodes is
  drawn.
- **Draw a line** by dragging from a section's dot to another section. Click a line for its toolbar:
  label, real or mocked, and Delete. Floodlight's own lines (drawn from the tests) can only be hidden;
  **Show N hidden lines** in the toolbar brings them back.
- **Links on hover** (the default; **Settings → Layer maps** has this and curved or straight lines) keep a busy map readable: every line is
  thin and grey with no label. Hover or select a node and its own lines light up in colour with their
  labels, and the cards it isn't linked to fade; select a group to light up the lines in and out of its
  nodes. **Links between groups** instead draws one line per pair of groups, labelled with how many links
  it stands for, until you pick something (click one to select the group it leaves). **All links** draws
  every line in colour.
- **Link nodes without drawing:** select a section and use **Links → + Link to…** in the right pane (or
  the gear's **Link to another node**). Choose **It uses…** or **It's used by…**, find the node, and the map
  draws the line. Each link there can be switched between real and mocked, or removed.
- **+** adds a group or a section: pick one, then click where it goes, or drag it onto the map. A new
  section has no folders until you give it some in the workspace configuration → Sections.
- **Select** a section or any group to see it in the right pane. Its options are behind the gear there:
  Rename, a description, Zoom to it, Reset layout, and Delete for groups you added; Rename and Remove
  from map for sections. A group's pane also lists its sections with their tests together, and has
  **+ Add a section**. Something you just added opens in the pane with its name ready to type. The canvas
  is only for arranging.
- **↻** puts this view back to the automatic layout. Your groups and lines stay.

Positions are kept for each way of grouping and for each section's own map. A section's own map can
be rearranged but takes no new lines or sections.

### The flow view

The map's views are under **Map** in the sidebar: **Flow**, **CI/CD**, **Audiences** and **Layers**.
The map opens in **Flow**: laid out from its links, like a cloud architecture diagram, with compact
nodes (icon and name) and lines routed around them by ELK's layered layout. The layer maps (**Audiences**,
**Layers**) are arranged by hand.

- **Direction:** the icon at the start of the toolbar switches between left to right and top to bottom.
- **Collapse:** **Providers** (AWS, Cloudflare, Vercel, from each node's stack) gives a provider map;
  **Types** (Functions, Database…) follows the flow by kind. A collapsed node carries its nodes' links,
  counted. Its open button (⤢) opens it into a box of its nodes, and the box's close button folds it
  back; clicking the group itself just selects it and lights up its links.
- **Integrations** and **Code & tooling** are hidden by default here (a switch each brings them back): the
  flow shows the product. Every view of tests and coverage still includes them.
- Hover or select a node to light up its links; double-click one with an inside to open its own map.

A node's pane has its **properties**, set by hand (or over MCP: `type`, `stack`, `category`, `role`):

- **Type & stack:** what it is and what it's built on. Services the catalog doesn't list (Vercel,
  EventBridge, Contentful…) can be typed in under **Other**.
- **Classification:** **Product** (built into the platform, the default), **Integration** (a third-party
  service the product connects to for its customers, such as a CMS) or **Code & tooling** (shared
  libraries, test suites, scripts; the default for the shared and tooling layers).
- **Role:** Entry point, Service or End. Entry points are laid out first and ends last; without roles, the
  order comes from the links alone.

Groups you've added and positions you've dragged belong to the layer maps; Flow is laid out each time.

### Links and their details

Click a line on the Flow map (or **›** beside a link in a node's **Links**) to open the link's pane. A
line between two collapsed groups stands for several links: the pane lists them, and picking one opens it.

- **How:** API, webhook, event, queue, stream, database, storage, scheduled job or SDK / library.
- **When:** real time, async or batch. Left unset, it follows from How (an API is real time, a queue
  async, a scheduled job batch). The line's label carries it: ⚡ real time, ⇢ async, ⏱ batch.
- **Routes** (an API or a webhook): written like an OpenAPI spec, as YAML: a `paths:` map of path →
  method → `summary`, `parameters`, `requestBody`, `responses`. Checked as you type and listed underneath.
  Other kinds list what they use instead (events, queues, tables), one per line.
- **Schedule** (batch) and **notes**. A line Floodlight found from tests becomes a link of yours once you
  describe it.
- Claude can fill these in from the code: `link_nodes` takes `kind`, `timing`, `spec`, `endpoints`,
  `schedule` and `notes`, and `get_map` returns them (with each spec's routes listed).

### The CI/CD view

**Map → CI/CD** reads the repo's GitHub Actions workflows (`.github/workflows/*.yml`) and lays them out
in the first column, with a line to each node they touch: solid when the workflow deploys (Terraform,
Cloudflare, Vercel, npm, AWS), dashed when it only runs checks or builds a preview.

- What a workflow touches comes from its `paths:` filters and the folders its jobs work in, matched to the
  nodes' folders. A workflow that runs on every change (no paths filter) sits apart and lights up
  everything; nodes no workflow touches are left out.
- Select a workflow for its triggers, its jobs in order (and the workflows they call), where it ships to,
  the nodes it touches and the paths it watches, with links to the file and its runs on GitHub. Select a
  node to light up the workflows that touch it.
- Code & tooling is shown here by default, since packages are much of what gets published.

### Saved flows

A flow answers one question about the platform, such as "how is data ingested?" or "what happens when a
form is submitted?". It's drawn from the map's own data: only the nodes it goes through, with numbered
steps along the lines between them. **Map → Saved flows** lists them as cards; star the ones you come
back to and they're listed first.

- Claude makes them. Ask, e.g., "show how data is ingested as a Floodlight flow". It reads the map
  (`get_map`, `get_node`, including the nodes inside one) and the code. Each step is one hop, with a label,
  what happens, what moves, its kind and timing, and the file that shows it, plus a note on what each
  node does in this flow.
- `show_flow` shows a flow on the fly without saving it. It opens at once, marked as not saved, with
  Save and Discard (it's also on the Saved flows page until you do either). `save_flow` saves one, or
  edits one saved before (same id or title; a star is kept); `get_flows` lists them or reads one in full.
- Every node has to be one Floodlight knows; unknown ids are refused, with the closest ones suggested.
  A step between nodes the map has no line for is kept, but drawn dashed as not on the map yet.
- Step through a flow with the pane or the arrow keys: the camera follows each step, and the pane shows
  its detail and the notes for its two ends. Click a node for its part in the flow; Esc shows it all.

### Database schemas

A database node can have its schema as a level of its own: an ERD for a relational database, a card per
collection (keys, secondary indexes, TTL) for a document or key-value one. Select the node and press
**Open the schema**.

- Floodlight doesn't read schemas itself, and isn't tied to a vendor or a format. It defines two general
  shapes (`src/shared/schema.ts`): *relational* (tables, columns, primary and foreign keys, indexes) and
  *document* (collections with partition and sort keys, attributes, indexes). Claude reads the schema from
  wherever it is (SQL migrations, Prisma or Drizzle models, Terraform, CloudFormation, a live database)
  and hands it over with `set_node_schema`. Ask it to, e.g. "read the Postgres schema from the migrations
  and set it on the Postgres node".
- Tables can sit in a tree of groups (`Billing`, `Content/Pages`), so a big schema opens on its groups:
  a box per group with the keys between them. Open a group with its ⤢ button or a double-click; the bar
  shows where you are. Claude groups tables by what they're for with `group_schema`.
- Hover or select a table to light up its keys. Its pane lists its columns, what references it and its
  indexes; a referenced table is a click away, even in another group. Search finds any table or column
  and goes to it. Hubs (tables most others point at, like users) sit in a row on top, and their lines
  show when a table is lit.

### Claude (MCP)

Claude can read and change the map through a local MCP server, set up the same way as Night Shift's.
Turn it on or off in Settings → Claude, which also shows the command for Claude Code and the entry for
Claude Desktop's config. Floodlight must be open for the tools to answer.

| Tool | |
| --- | --- |
| `get_map` | Every group with its nodes, each node's type, stack, layer, tests and share of files tested, and the lines |
| `get_node_types` | The node types and services, the layers, and what each of Floodlight's groups means |
| `get_node` | One node in full: folders, imports, tests by kind, files without a test, lines in and out |
| `create_node`, `update_node`, `remove_node` | Add, rename, move, retype or take off a node; with `repo`, `basis` and `evidence` for where it was read from (`remove_node` with `delete` removes it from the structure) |
| `create_group`, `update_group`, `delete_group` | Groups of your own |
| `link_nodes`, `unlink_nodes` | Link one node to another (the map draws the line) and describe the link: label, mocked, kind, timing, an OpenAPI-style `spec` of its routes, endpoints, schedule, notes; or remove a link |
| `set_node_schema`, `get_node_schema`, `clear_node_schema` | Give a node its schema, in the relational or document shape (in parts, with mode `merge`, for a big one); read it back; remove it |
| `group_schema` | Put a schema's tables in groups, by path, without sending it again |
| `get_guidance`, `get_settings` | The mapping skill's steps for a task, and the workspace, its repos and this device's clone paths |
| `create_workspace`, `add_repository`, `set_repository` | Start a workspace; add a repo; change its name, branch, mode or clone path |
| `record_read` | Note the commit a read-only repo was read at |
| `save_changes` | Save everything since the last save as one workspace version, with a note |
| `open_pull_request` | For a watched repo: put its pending structure on a branch and open a PR |
| `show_flow`, `save_flow`, `get_flows`, `delete_flow` | Show a flow on the fly (a question answered as steps across the map's nodes) without saving it; save a new one or edit a saved one; list or read them; delete one |

Claude starts `resources/mcp-bridge.cjs` with Floodlight's own exe (`ELECTRON_RUN_AS_NODE=1`), and the
bridge passes each message to an endpoint inside the running app (`src/main/mcpServer.ts`). The endpoint
listens on 127.0.0.1 only, on a random port, with a token made at each start (in `mcp.json` in the data
folder, removed on quit), and refuses browsers. Changes go through the app's own saves, so the window
shows them at once. Only `open_pull_request` writes to a repo, and only on a new branch.

**The mapping skill** ships with the server (`resources/skills/floodlight-mapping/SKILL.md`): how to
onboard a workspace, add a repository, refresh a read-only one and handle a watched one, how to read a
repo, and how to mark what was read from code and what was inferred. Claude gets it as the
`floodlight://skill/floodlight-mapping` resource, from `get_guidance`, or through the prompts `onboard`,
`add_repository` and `refresh`; `floodlight://settings` has the workspace's settings. A built-in agent
will follow the same steps. The bridge serves the skill and prompts even while Floodlight is closed.

### Where it's kept

The workspace file is wherever you put it. Everything else is this device's, in `%APPDATA%\floodlight`:

| | |
| --- | --- |
| `settings.json` | This device's settings: its name, its workspaces, the active one, where each repo is cloned (by URL) |
| `api-key.bin` | The API key, encrypted by the OS (`safeStorage`); never shown again |
| `projects\<id>\live\<env>\snapshot.json`, `snapshot.prev.json` | The latest live read and the one before it, for drift |
| `projects\<id>\pending\<repo>.json` | A watched repo's changes not yet in a pull request |
| `projects\<id>\files.cache.gz` | The files the latest read used, by git blob id |
| `projects\<id>\flows\<id>.json` | A saved flow (personal) |
| `projects\<id>\before-workspace\` | The project's files from before workspaces |
| `cache\structure\<repo>\<commit>.json` | Watched repos' structure files, by commit |
| `mcp.json`, `mcp-tools.json` | For the MCP bridge: the running app's port and token (removed on quit), and the tools, prompts and skill |

## Layout

| | |
| --- | --- |
| `src/main` | Electron main process: window, IPC, settings, section detection (`detect.ts`), scanner (`scan.ts`), projects and their JSON (`projects.ts`), auto-updater |
| `src/preload` | The `window.floodlight` bridge |
| `src/renderer` | React UI: new project, project configuration, architectural map (React Flow, `flow/`), detail pane, settings |
| `src/shared` | Types shared by main and renderer |
| `scripts` | `release.mjs`, `r2.mjs` (Cloudflare R2), `make-icons.mjs` |

## Release

```powershell
npm run release
```

Same pipeline as Night Shift: bumps the patch version, builds the Windows installer, uploads it to the
`floodlight-desktop-updates` R2 bucket served at `https://floodlight-updates.dylanyoung.dev`, and pushes
the commit and tag. Installed copies update themselves. See [docs/releasing.md](docs/releasing.md); the
one-time Cloudflare setup is in [docs/cloudflare-runbook.md](docs/cloudflare-runbook.md).

Design: the "Floodlight coverage map" and "Floodlight Design System" artifacts.
