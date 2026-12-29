const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('native', {
  getPath: file => { try { return webUtils.getPathForFile(file) || null; } catch { return null; } },
  stat: paths => ipcRenderer.invoke('stat', paths),
  onOpenFiles: cb => ipcRenderer.on('open-files', (_e, files) => cb(files)),
  onMediaKey: cb => ipcRenderer.on('media-key', (_e, name) => cb(name)),
  dialog: {
    openFiles: () => ipcRenderer.invoke('dialog:open-files'),
    openFolder: () => ipcRenderer.invoke('dialog:open-folder'),
    readText: kind => ipcRenderer.invoke('dialog:read-text', kind),
  },
  win: {
    getState: () => ipcRenderer.invoke('win:get-state'),
    ready: id => ipcRenderer.invoke('win:ready', id),
    setOpen: (id, open) => ipcRenderer.send('win:set-open', id, open),
    toggleShade: id => ipcRenderer.send('win:toggle-shade', id),
    setScale: s => ipcRenderer.send('win:set-scale', s),
    resetLayout: () => ipcRenderer.send('win:reset-layout'),
    minimizeAll: () => ipcRenderer.send('win:minimize-all'),
    quit: () => ipcRenderer.send('win:quit'),
    onState: cb => ipcRenderer.on('win-state', (_e, s) => cb(s)),
  },
});
