import { contextBridge, ipcRenderer, IpcRendererEvent } from 'electron'
import type { FloodlightApi, UpdateState } from '../shared/types'

function listen<T extends unknown[]>(channel: string, cb: (...args: T) => void): () => void {
  const handler = (_e: IpcRendererEvent, ...args: unknown[]): void => cb(...(args as T))
  ipcRenderer.on(channel, handler)
  return () => ipcRenderer.removeListener(channel, handler)
}

const api: FloodlightApi = {
  getSettings: () => ipcRenderer.invoke('settings:get'),
  saveSettings: (update) => ipcRenderer.invoke('settings:save', update),
  pickRepo: () => ipcRenderer.invoke('settings:pickRepo'),
  getRepoConfig: () => ipcRenderer.invoke('repo:config'),
  detectRepoConfig: () => ipcRenderer.invoke('repo:detect'),
  saveRepoConfig: (config) => ipcRenderer.invoke('repo:saveConfig', config),
  getSnapshot: () => ipcRenderer.invoke('snapshot:get'),
  refreshSnapshot: () => ipcRenderer.invoke('snapshot:refresh'),
  getUpdateState: () => ipcRenderer.invoke('update:state'),
  onUpdateState: (cb) => listen<[UpdateState]>('update', cb),
  checkForUpdates: () => ipcRenderer.invoke('update:check'),
  installUpdate: () => ipcRenderer.invoke('update:install'),
  openExternal: (url) => ipcRenderer.invoke('shell:open', url)
}

contextBridge.exposeInMainWorld('floodlight', api)
