import { contextBridge, ipcRenderer } from 'electron'

// Custom APIs for renderer
const api = {
  getNavigationConfig: () => ipcRenderer.invoke('get-navigation-config'),
  saveNavigationConfig: (config) => ipcRenderer.invoke('save-navigation-config', config),
  getProfileList: () => ipcRenderer.invoke('get-profile-list'),
  switchProfile: (profileId) => ipcRenderer.invoke('switch-profile', profileId),
  createProfile: (profileName) => ipcRenderer.invoke('create-profile', profileName),
  renameProfile: (payload) => ipcRenderer.invoke('rename-profile', payload),
  deleteProfile: (profileId) => ipcRenderer.invoke('delete-profile', profileId),
  exportFullConfig: () => ipcRenderer.invoke('export-full-config'),
  importFullConfig: () => ipcRenderer.invoke('import-full-config'),
  showInputDialog: (options) => ipcRenderer.invoke('show-input-dialog', options),
  showConfirmDialog: (options) => ipcRenderer.invoke('show-confirm-dialog', options),
  executeFlow: (data) => ipcRenderer.invoke('execute-flow', data),
  continueFlow: (data) => ipcRenderer.invoke('continue-flow', data),
  getDbConfig: () => ipcRenderer.invoke('get-db-config'),
  saveDbConfig: (dbConfig) => ipcRenderer.invoke('save-db-config', dbConfig),
  getConfigPath: () => ipcRenderer.invoke('get-config-path'),
  getTableList: () => ipcRenderer.invoke('get-table-list'),
  getTableColumns: (tableName) => ipcRenderer.invoke('get-table-columns', { tableName }),
  getParamHistory: () => ipcRenderer.invoke('get-param-history'),
  addParamHistory: (paramName, value) => ipcRenderer.invoke('add-param-history', { paramName, value }),
  clearParamHistory: () => ipcRenderer.invoke('clear-param-history')
}

// Use `contextBridge` APIs to expose Electron APIs to
// renderer only if context isolation is enabled, otherwise
// just add to the DOM global.
if (process.contextIsolated) {
  try {
    contextBridge.exposeInMainWorld('api', api)
  } catch (error) {
    console.error(error)
  }
} else {
  window.api = api
}
