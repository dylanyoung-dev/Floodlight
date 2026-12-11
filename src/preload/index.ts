import { contextBridge, ipcRenderer, IpcRendererEvent } from 'electron'
import type { Drift, FloodlightApi, MapLayout, ProjectConfig, Snapshot, UpdateState, WatchState } from '../shared/types'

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
  getProject: () => ipcRenderer.invoke('project:get'),
  setActiveProject: (id) => ipcRenderer.invoke('project:setActive', id),
  pickFolder: () => ipcRenderer.invoke('project:pickFolder'),
  createProject: (input) => ipcRenderer.invoke('project:create', input),
  detectProject: () => ipcRenderer.invoke('project:detect'),
  saveProject: (config) => ipcRenderer.invoke('project:save', config),
  saveProjectJson: (json) => ipcRenderer.invoke('project:saveJson', json),
  deleteProject: (id) => ipcRenderer.invoke('project:delete', id),
  openProjectFile: () => ipcRenderer.invoke('project:openFile'),
  getLayout: () => ipcRenderer.invoke('layout:get'),
  saveLayout: (layout) => ipcRenderer.invoke('layout:save', layout),
  onProject: (cb) => listen<[ProjectConfig]>('project', cb),
  onLayout: (cb) => listen<[MapLayout]>('layout', cb),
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
  onSchema: (cb) => listen<[string]>('schema', cb)
}

contextBridge.exposeInMainWorld('floodlight', api)
