import { EventEmitter } from 'events'
import { createHash } from 'crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, unwatchFile, watchFile, writeFileSync } from 'fs'
import { dirname, join } from 'path'
import type { MapLayout, ProjectConfig, WorkspaceState } from '../shared/types'
import type { NodeSchema } from '../shared/schema'
import {
  bodyAt,
  bodyOf,
  changedKeys,
  compose,
  describe,
  newWorkspace,
  nextVersion,
  normalizeBody,
  normalizeStructure,
  route,
  same,
  schemaHome,
  type DeviceRepo,
  type Levels,
  type Origin,
  type Structure,
  type WorkspaceBody,
  type WorkspaceFile
} from '../shared/workspace'

// The open workspace: its file (wherever the person keeps it), the changes not saved to it yet, and this
// device's changes to watched repos' structure that aren't in the repo yet (a pull request carries them).
//
// Saving: changes collect, and go to the file as one version when a batch closes: save() (the
// save_changes tool, with a note), else after a quiet spell: 2 s for changes in the app, 30 s once Claude
// has made changes, since its calls come slowly. Before writing, the file is read again: if it changed
// since it was loaded (another device saved), nothing is written and the conflict is shown.

const APP_QUIET = 2_000
const MCP_QUIET = 30_000
const hashOf = (text: string): string => createHash('sha1').update(text).digest('hex')

export class Workspace extends EventEmitter {
  private base!: WorkspaceFile // the version loaded (or last saved) from the file
  private hash = ''
  body!: WorkspaceBody // the version shown: base plus unsaved changes
  private pending: Record<string, Structure> = {} // watched repos: this device's changes, not in the repo yet
  watched: Record<string, Structure | null> = {} // watched repos: the file as read at the branch's tip
  viewing: Record<string, { sha: string; structure: Structure | null }> = {} // watched repos: an older commit being looked at
  private unsaved = false
  private claudeBatch = false
  private timer: NodeJS.Timeout | null = null
  private changedAt = 0
  private conflict: { theirs: WorkspaceFile; hash: string } | null = null
  missing = false

  constructor(
    public file: string,
    private localDir: string, // this device's folder for the workspace
    private device: () => string
  ) {
    super()
    this.load()
    this.loadPending()
    watchFile(this.file, { interval: 2000 }, () => this.onFileChange())
  }

  static create(file: string, localDir: string, id: string, body: WorkspaceBody, device: string): void {
    if (existsSync(file)) throw new Error(`${file} already exists. Open it instead.`)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, JSON.stringify(newWorkspace(id, body, device), null, 1) + '\n')
    mkdirSync(localDir, { recursive: true })
  }
  // A workspace file's id and name, without opening it.
  static peek(file: string): { id: string; name: string } {
    const raw = JSON.parse(readFileSync(file, 'utf8'))
    if (raw?.floodlight !== 'workspace' || typeof raw.id !== 'string') throw new Error(`${file} isn't a Floodlight workspace file.`)
    return { id: raw.id, name: String(raw.name ?? 'Workspace') }
  }

  get id(): string {
    return this.base.id
  }

  close(): void {
    unwatchFile(this.file)
    if (this.timer) clearTimeout(this.timer)
  }

  private read(): { file: WorkspaceFile; hash: string } {
    const text = readFileSync(this.file, 'utf8')
    const raw = JSON.parse(text) as WorkspaceFile
    if (raw?.floodlight !== 'workspace') throw new Error(`${this.file} isn't a Floodlight workspace file.`)
    const body = normalizeBody(raw)
    return { file: { ...raw, ...body, history: raw.history ?? [] }, hash: hashOf(text) }
  }
  private load(): void {
    const { file, hash } = this.read()
    this.base = file
    this.hash = hash
    this.body = bodyOf(file)
    this.missing = false
  }

  // ---- the levels ----

  levels(): Levels {
    const structures: Record<string, Structure | null> = {}
    for (const r of this.body.repos) {
      if (r.mode === 'readonly') structures[r.id] = this.body.snapshots[r.id] ?? null
      else structures[r.id] = this.viewing[r.id] ? this.viewing[r.id].structure : (this.pending[r.id] ?? this.watched[r.id] ?? null)
    }
    return { body: this.body, structures }
  }
  project(device: Record<string, DeviceRepo>): ProjectConfig {
    return compose(this.levels(), { id: this.base.id, createdAt: this.base.history[this.base.history.length - 1]?.savedAt ?? this.base.savedAt, savedAt: this.changedAt || this.base.savedAt }, device)
  }
  pendingRepos(): string[] {
    return Object.keys(this.pending)
  }
  pendingStructure(repo: string): Structure | null {
    return this.pending[repo] ?? null
  }

  // A save of the composed project, routed to the levels. Returns this device's clone paths, when the
  // project's repos set them (they never go in the file).
  apply(next: ProjectConfig, origin: Origin): Record<string, DeviceRepo> {
    const was = this.body.repos
    const r = route(this.levels(), next, origin)
    const body = r.levels.body
    for (const repo of body.repos) {
      const before = was.find((x) => x.id === repo.id)
      // Switching mode carries the structure across: a snapshot becomes this device's change to a
      // watched repo (for a pull request), or a watched repo's structure becomes its snapshot.
      if (before && before.mode !== repo.mode) {
        if (repo.mode === 'watched' && body.snapshots[repo.id]) {
          this.pending[repo.id] ??= body.snapshots[repo.id]
          delete body.snapshots[repo.id]
        } else if (repo.mode === 'readonly') {
          body.snapshots[repo.id] ??= this.pending[repo.id] ?? this.watched[repo.id] ?? undefined!
          if (!body.snapshots[repo.id]) delete body.snapshots[repo.id]
          delete this.pending[repo.id]
        }
      }
    }
    for (const id of Object.keys(body.snapshots)) if (!body.repos.some((x) => x.id === id && x.mode === 'readonly')) delete body.snapshots[id]
    for (const id of r.touched) {
      const repo = body.repos.find((x) => x.id === id)
      const s = r.levels.structures[id]
      if (!repo || !s) continue
      if (repo.mode === 'readonly') body.snapshots[id] = s
      else this.pending[id] = s
    }
    this.body = body
    this.savePending()
    this.changed(origin)
    return r.device
  }

  setLayout(layout: MapLayout, origin: Origin): void {
    if (same(layout, this.body.layout)) return
    this.body = { ...this.body, layout }
    this.changed(origin)
  }

  getSchema(node: string): NodeSchema | null {
    const home = schemaHome(this.levels(), node)
    if (!home) return null
    if ('added' in home) return this.body.added.schemas[node] ?? null
    return this.levels().structures[home.repo]?.schemas[node] ?? null
  }
  saveSchema(node: string, schema: NodeSchema | null, origin: Origin): void {
    const home = schemaHome(this.levels(), node)
    if (!home) throw new Error(`No node "${node}".`)
    const put = <T extends Record<string, NodeSchema>>(m: T): T => {
      const out = { ...m }
      if (schema) (out as Record<string, NodeSchema>)[node] = schema
      else delete out[node]
      return out
    }
    if ('added' in home) this.body = { ...this.body, added: { ...this.body.added, schemas: put(this.body.added.schemas) } }
    else {
      const repo = this.body.repos.find((r) => r.id === home.repo)!
      const s = normalizeStructure(this.levels().structures[home.repo])
      const next = { ...s, schemas: put(s.schemas) }
      if (repo.mode === 'readonly') this.body = { ...this.body, snapshots: { ...this.body.snapshots, [repo.id]: next } }
      else {
        this.pending[repo.id] = next
        this.savePending()
      }
    }
    this.changed(origin)
  }

  // Records which commit a read only repo's snapshot was mapped from.
  recordRead(repo: string, commit: string): void {
    const s = this.body.snapshots[repo]
    const r = this.body.repos.find((x) => x.id === repo)
    if (!r || r.mode !== 'readonly') throw new Error(`"${repo}" isn't a read only repo of this workspace.`)
    this.body = { ...this.body, snapshots: { ...this.body.snapshots, [repo]: { ...normalizeStructure(s), commit, mappedAt: Date.now() } } }
    this.changed('mcp')
  }

  // A watched repo's file as read at the branch's tip. This device's changes that the repo now has are done.
  setWatched(repo: string, s: Structure | null): void {
    this.watched[repo] = s
    if (this.pending[repo] && s && same(this.pending[repo], s)) {
      delete this.pending[repo]
      this.savePending()
    }
    this.emit('changed')
  }
  dropPending(repo: string): void {
    delete this.pending[repo]
    this.savePending()
    this.emit('changed')
  }
  setViewing(repo: string, at: { sha: string; structure: Structure | null } | null): void {
    if (at) this.viewing[repo] = at
    else delete this.viewing[repo]
    this.emit('changed')
  }

  private pendingDir = (): string => join(this.localDir, 'pending')
  private loadPending(): void {
    if (!existsSync(this.pendingDir())) return
    for (const f of readdirSync(this.pendingDir()).filter((x) => x.endsWith('.json')))
      try {
        this.pending[f.slice(0, -5)] = normalizeStructure(JSON.parse(readFileSync(join(this.pendingDir(), f), 'utf8')))
      } catch {
        /* a broken one is dropped */
      }
  }
  private savePending(): void {
    mkdirSync(this.pendingDir(), { recursive: true })
    for (const f of readdirSync(this.pendingDir())) if (!this.pending[f.slice(0, -5)]) rmSync(join(this.pendingDir(), f), { force: true })
    for (const [id, s] of Object.entries(this.pending)) writeFileSync(join(this.pendingDir(), `${id}.json`), JSON.stringify(s))
  }

  // ---- saving ----

  private changed(origin: Origin): void {
    this.unsaved = !same(this.body, bodyOf(this.base))
    this.changedAt = Date.now()
    if (origin === 'mcp') this.claudeBatch = true
    if (this.timer) clearTimeout(this.timer)
    if (this.unsaved) this.timer = setTimeout(() => void this.save(this.claudeBatch ? 'Changes from Claude' : undefined), this.claudeBatch ? MCP_QUIET : APP_QUIET)
    this.emit('changed')
    this.emit('state')
  }

  // Closes the batch: everything unsaved goes to the file as one version.
  save(note?: string): { saved: number } | { conflict: true } | { unchanged: true } {
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    this.claudeBatch = false
    if (this.conflict) return { conflict: true }
    if (!this.unsaved) return { unchanged: true }
    if (existsSync(this.file)) {
      const now = this.read()
      if (now.hash !== this.hash) {
        this.conflict = { theirs: now.file, hash: now.hash }
        this.emit('state')
        return { conflict: true }
      }
    }
    this.write(nextVersion(this.base, this.body, this.device(), note))
    return { saved: this.base.version }
  }

  private write(f: WorkspaceFile): void {
    const text = JSON.stringify(f, null, 1) + '\n'
    mkdirSync(dirname(this.file), { recursive: true })
    const tmp = `${this.file}.saving`
    try {
      writeFileSync(tmp, text)
      renameSync(tmp, this.file)
    } catch {
      // A synced folder can hold the file open: write it in place.
      rmSync(tmp, { force: true })
      writeFileSync(this.file, text)
    }
    this.base = f
    this.hash = hashOf(text)
    this.unsaved = !same(this.body, bodyOf(f))
    this.missing = false
    this.emit('state')
  }

  private onFileChange(): void {
    if (!existsSync(this.file)) {
      this.missing = true
      return void this.emit('state')
    }
    let now: { file: WorkspaceFile; hash: string }
    try {
      now = this.read()
    } catch {
      return // half written, or a sync in progress: the next look will see it
    }
    if (now.hash === this.hash) return
    if (!this.unsaved) {
      // Saved on another device (or by hand), and nothing here to lose: show theirs.
      this.base = now.file
      this.hash = now.hash
      this.body = bodyOf(now.file)
      this.missing = false
      this.emit('changed')
      this.emit('state')
    } else {
      this.conflict = { theirs: now.file, hash: now.hash }
      this.emit('state')
    }
  }

  // The file changed since it was loaded, and there are changes here: take theirs (dropping these), or
  // keep these (saving them over theirs, as a new version after theirs, so theirs stays in the history).
  resolve(take: 'theirs' | 'mine'): void {
    const c = this.conflict
    if (!c) return
    this.conflict = null
    const mine = this.body
    this.base = c.theirs
    this.hash = c.hash
    this.body = bodyOf(c.theirs)
    this.unsaved = false
    if (take === 'mine') {
      this.body = { ...mine, snapshots: { ...c.theirs.snapshots, ...mine.snapshots } }
      this.unsaved = true
      this.save(`Kept ${this.device()}'s changes over version ${c.theirs.version} (saved on ${c.theirs.savedBy})`)
    }
    this.emit('changed')
    this.emit('state')
  }

  // Puts an older version back, as a new version (snapshots stay as they are: they have no history).
  restore(version: number): void {
    const b = bodyAt(this.base, version)
    if (!b) throw new Error(`Version ${version} is older than the history kept.`)
    this.body = { ...b, snapshots: this.body.snapshots }
    this.unsaved = true
    this.save(`Restored version ${version}`)
    this.emit('changed')
  }

  // Saves the workspace to another place, and opens it from there.
  moveTo(file: string): void {
    if (existsSync(file)) throw new Error(`${file} already exists.`)
    this.save()
    const text = readFileSync(this.file, 'utf8')
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, text)
    unwatchFile(this.file)
    this.file = file
    this.hash = hashOf(text)
    watchFile(this.file, { interval: 2000 }, () => this.onFileChange())
    this.emit('state')
  }

  state(): WorkspaceState {
    const c = this.conflict
    return {
      id: this.base.id,
      file: this.file,
      version: this.base.version,
      savedAt: this.base.savedAt,
      savedBy: this.base.savedBy,
      unsaved: this.unsaved,
      ...(this.missing ? { missing: true } : {}),
      ...(c
        ? {
            conflict: {
              version: c.theirs.version,
              savedAt: c.theirs.savedAt,
              savedBy: c.theirs.savedBy,
              ...(c.theirs.note ? { note: c.theirs.note } : {}),
              theirs: describe(changedKeys(bodyOf(this.base), bodyOf(c.theirs))),
              mine: describe(changedKeys(bodyOf(this.base), this.body))
            }
          }
        : {}),
      history: this.base.history.map(({ before: _b, ...h }) => h)
    }
  }
}
