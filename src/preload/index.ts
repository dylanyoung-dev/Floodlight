import { contextBridge, ipcRenderer, IpcRendererEvent } from 'electron'
import type { Drift, FloodlightApi, MapLayout, ProjectConfig, Snapshot, UpdateState, WatchState, WorkspaceState } from '../shared/types'

function listen<T extends unknown[]>(channel: string, cb: (...args: T) => void): () => void {
  const handler = (_e: IpcRendererEvent, ...args: unknown[]): void => cb(...(args as T))
  ipcRenderer.on(channel, handler)
  return () => ipcRenderer.removeListener(channel, handler)
}

const api: FloodlightApi = {
  getSettings: () => ipcRenderer.invoke('settings:get'),
  saveSettings: (update) => ipcRenderer.invoke('settings:save', update),
  openDataFolder: () => ipcRenderer.invoke('settings:openData'),

  listProjects: () => ipcRenderer.invoke('projects:list'),
  exportFlow: (x) => ipcRenderer.invoke('flows:export', x),
  favoriteWorkspace: (id, on) => ipcRenderer.invoke('workspace:favorite', id, on),
  getProject: () => ipcRenderer.invoke('project:get'),
  setActiveProject: (id) => ipcRenderer.invoke('project:setActive', id),
  pickFolder: () => ipcRenderer.invoke('project:pickFolder'),
  saveProject: (config) => ipcRenderer.invoke('project:save', config),
  saveProjectJson: (json) => ipcRenderer.invoke('project:saveJson', json),
  deleteProject: (id) => ipcRenderer.invoke('project:delete', id),
  destroyWorkspace: (id) => ipcRenderer.invoke('workspace:destroy', id),
  openProjectFile: () => ipcRenderer.invoke('project:openFile'),
  getLayout: () => ipcRenderer.invoke('layout:get'),
  saveLayout: (layout) => ipcRenderer.invoke('layout:save', layout),
  onProject: (cb) => listen<[ProjectConfig]>('project', cb),
  onLayout: (cb) => listen<[MapLayout]>('layout', cb),
  setApiKey: (key) => ipcRenderer.invoke('settings:setApiKey', key),
  sentryStatus: () => ipcRenderer.invoke('sentry:status'),
  connectionStatus: (id) => ipcRenderer.invoke('connection:status', id),
  connect: (id, values) => ipcRenderer.invoke('connection:connect', id, values),
  disconnect: (id) => ipcRenderer.invoke('connection:disconnect', id),
  sentryProjects: () => ipcRenderer.invoke('sentry:projects'),
  refreshServices: () => ipcRenderer.invoke('services:refresh'),
  takeScreenshots: (node) => ipcRenderer.invoke('screenshots:take', node),
  screenshotImage: (key) => ipcRenderer.invoke('screenshots:image', key),
  screenshotSignIn: (node) => ipcRenderer.invoke('screenshots:signIn', node),
  screenshotSignOut: () => ipcRenderer.invoke('screenshots:signOut'),
  onOpenConfigure: (cb) => listen<[string]>('open-configure', cb),
  onConnectionsChanged: (cb) => listen<[string]>('connections-changed', cb),
  onShotsProgress: (cb) => listen<[{ node: string; done: number; of: number }]>('shots-progress', cb),

  getWorkspaceState: () => ipcRenderer.invoke('workspace:state'),
  onWorkspace: (cb) => listen<[WorkspaceState | null]>('workspace', cb),
  getWorkspaceInfo: () => ipcRenderer.invoke('workspace:info'),
  saveWorkspace: () => ipcRenderer.invoke('workspace:save'),
  resolveConflict: (take) => ipcRenderer.invoke('workspace:resolve', take),
  restoreVersion: (version) => ipcRenderer.invoke('workspace:restore', version),
  pickWorkspaceFile: (kind, name) => ipcRenderer.invoke('workspace:pickFile', kind, name),
  createWorkspace: (name, file) => ipcRenderer.invoke('workspace:create', name, file),
  openWorkspace: (file) => ipcRenderer.invoke('workspace:open', file),
  moveWorkspace: (file) => ipcRenderer.invoke('workspace:move', file),
  locateWorkspace: (file) => ipcRenderer.invoke('workspace:locate', file),
  connectRepo: (repo, launch) => ipcRenderer.invoke('repo:connect', repo, launch),
  updateRepo: (id, patch) => ipcRenderer.invoke('repo:update', id, patch),
  pinLatest: (id) => ipcRenderer.invoke('repo:pinLatest', id),
  removeRepo: (id) => ipcRenderer.invoke('repo:remove', id),
  handoff: (task, repo, launch) => ipcRenderer.invoke('repo:handoff', task, repo, launch),
  structureHistory: (repo) => ipcRenderer.invoke('structure:history', repo),
  viewStructure: (repo, sha) => ipcRenderer.invoke('structure:view', repo, sha),
  openStructurePr: (repo) => ipcRenderer.invoke('structure:openPr', repo),
  dropPending: (repo) => ipcRenderer.invoke('structure:dropPending', repo),
  getMcpInfo: () => ipcRenderer.invoke('mcp:info'),
  linkClaude: (target, remove) => ipcRenderer.invoke('mcp:link', target, remove),
  openClaudeDesktopConfig: () => ipcRenderer.invoke('mcp:openDesktopConfig'),

  getSnapshot: () => ipcRenderer.invoke('snapshot:get'),
  checkNow: () => ipcRenderer.invoke('watch:check'),
  getWatchState: () => ipcRenderer.invoke('watch:state'),
  onWatchState: (cb) => listen<[WatchState]>('watch', cb),
  onSnapshot: (cb) => listen<[{ snapshot: Snapshot; drift: Drift | null }]>('snapshot', cb),

  getUpdateState: () => ipcRenderer.invoke('update:state'),
  onUpdateState: (cb) => listen<[UpdateState]>('update', cb),
  checkForUpdates: () => ipcRenderer.invoke('update:check'),
  installUpdate: () => ipcRenderer.invoke('update:install'),
  openExternal: (url) => ipcRenderer.invoke('shell:open', url),
  getPipelines: () => ipcRenderer.invoke('pipelines:get'),
  getSchemas: () => ipcRenderer.invoke('schema:list'),
  getSchema: (node) => ipcRenderer.invoke('schema:get', node),
  onSchema: (cb) => listen<[string]>('schema', cb),
  getFlows: () => ipcRenderer.invoke('flows:list'),
  deleteFlow: (id) => ipcRenderer.invoke('flows:delete', id),
  favoriteFlow: (id, on) => ipcRenderer.invoke('flows:favorite', id, on),
  getDraftFlow: () => ipcRenderer.invoke('flows:draft'),
  saveDraftFlow: () => ipcRenderer.invoke('flows:saveDraft'),
  discardDraftFlow: () => ipcRenderer.invoke('flows:discardDraft'),
  onFlows: (cb) => listen<[string]>('flows', cb)
}

contextBridge.exposeInMainWorld('floodlight', api)
