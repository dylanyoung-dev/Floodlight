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

On first launch a welcome screen asks for the repo to map. Change it any time in **Settings**.

## Setting up a repo

When you choose a repo, Floodlight looks at it and drafts a setup for you to check on the **Set up** screen:

- **Surfaces** (the boxes on the map): each app and package; Next.js API routes; Lambdas; the Playwright
  suite; and datastores and outside services found in `package.json` dependencies (Postgres, DynamoDB, S3,
  Clerk, Stripe, SES, KMS, AI SDKs, Sanity and others).
- **Test kinds**: read from the Playwright projects in `playwright.config.*` (e.g. `specs/regression` is
  regression, `specs/control-plane` smoke). For each, choose which surface those specs exercise.

A test file counts toward the surface whose folder holds it (deepest folder wins). Surfaces matched by
package instead count every test that imports the package, as **mocked** if the test `vi.mock()`s it and
**real** otherwise. API routes are matched by import through the app's tsconfig alias (`@/app/api`),
because route tests usually live in `tests/` or `features/`, not beside the route.

Files no kind rule covers get their kind from the folder name: `regression/`, `e2e/`, `harness/` or
`scripts/` (tooling), otherwise unit. Nested checkouts such as git worktrees are skipped.

The setup is kept by Floodlight, never written into the repo: `%APPDATA%\floodlight\repos\<id>\config.json`,
beside that repo's snapshots. Change it any time from **Settings › Edit setup**.

## Layout

| | |
| --- | --- |
| `src/main` | Electron main process: window, IPC, settings, repo setup detection (`detect.ts`), scanner (`scan.ts`), per-repo storage (`repos.ts`), auto-updater |
| `src/preload` | The `window.floodlight` bridge |
| `src/renderer` | React UI: welcome, repo setup, strata map, detail pane, settings |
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
