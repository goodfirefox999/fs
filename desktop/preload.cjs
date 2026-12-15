const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('desktop', {
  platform: process.platform,
  loadArchives: () => ipcRenderer.invoke('archive:load'),
  saveArchives: (archives) => ipcRenderer.invoke('archive:save', archives),
  exportArchives: (payload) => ipcRenderer.invoke('archive:export', payload),
  importArchives: () => ipcRenderer.invoke('archive:import'),
  exportReport: (payload) => ipcRenderer.invoke('report:export', payload),
  loadLuanTou: (archiveId) => ipcRenderer.invoke('luantou:load', archiveId),
  saveLuanTou: (archiveId, layer) => ipcRenderer.invoke('luantou:save', archiveId, layer),
  removeLuanTou: (archiveId) => ipcRenderer.invoke('luantou:remove', archiveId),
  listLuanTouIds: () => ipcRenderer.invoke('luantou:list'),
  loadPresets: () => ipcRenderer.invoke('presets:load'),
  savePresets: (presets) => ipcRenderer.invoke('presets:save', presets),
  loadRecent: () => ipcRenderer.invoke('recent:load'),
  saveRecent: (entries) => ipcRenderer.invoke('recent:save', entries),
})
