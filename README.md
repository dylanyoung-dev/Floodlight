# Floodlight

A desktop map of the platform's test coverage. It reads a repo (a static parse, no tests run), counts
unit, smoke, regression, e2e and tooling tests per surface, and lays the surfaces out in layers: public
on top, internal below. Each refresh is compared with the one before, so drift in coverage shows on the map.

Built the same way as Night Shift: Electron + React + Vite (electron-vite), packaged with electron-builder,
and released to Cloudflare R2 with auto-update.

## Develop

```powershell
npm install
npm run dev        # the app, with hot reload
npm test           # vitest
npm run typecheck
```

Until a repo is chosen in **Settings**, the map shows the sample snapshot from the design.

## Mapping a repo

Floodlight finds `*.test.*` and `*.spec.*` files and works out the kind from the path (`regression/`,
`e2e/`, `smoke/` or a `.spec` file, `scripts/` or `.github/` for tooling, otherwise unit).

By default each folder under `apps/` and `packages/` is a surface. To name surfaces, put them in layers
and draw lines, add `.floodlight.json` at the repo root:

```json
{
  "surfaces": [
    { "id": "dashboard", "name": "Dashboard UI", "layer": "public", "group": "Control Plane · Vercel", "paths": ["apps/orchestrator/app/(dashboard)"] },
    { "id": "api", "name": "API routes", "layer": "interfaces", "paths": ["apps/orchestrator/app/api"] },
    { "id": "neon", "name": "Neon Postgres", "layer": "data", "paths": ["packages/db"] }
  ],
  "edges": [
    { "from": "dashboard", "to": "api" },
    { "from": "api", "to": "neon", "label": "real" }
  ]
}
```

Layers: `public`, `interfaces`, `internal`, `data`, `outside`, `shared`, `tooling`.

## Layout

| | |
| --- | --- |
| `src/main` | Electron main process: window, IPC, settings, repo scanner (`scan.ts`), auto-updater |
| `src/preload` | The `window.floodlight` bridge |
| `src/renderer` | React UI: sidebar, top bar, summary and gaps, strata map, detail pane, settings |
| `src/shared` | Types and the sample snapshot |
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
