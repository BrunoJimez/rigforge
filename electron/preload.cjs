const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('rigforge', {
  openLoopForge: () => ipcRenderer.invoke('rig:open-loopforge'),
  stageMode: () => ipcRenderer.invoke('rig:stage-mode'),
  setAlwaysOnTop: (value) => ipcRenderer.invoke('rig:set-always-on-top', Boolean(value)),
  toggleFullscreen: () => ipcRenderer.invoke('rig:toggle-fullscreen'),
  getInfo: () => ipcRenderer.invoke('rig:get-info'),
  minimize: () => ipcRenderer.send('window:minimize'),
  maximize: () => ipcRenderer.send('window:maximize'),
  close: () => ipcRenderer.send('window:close'),
});
