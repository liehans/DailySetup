const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('today', {
  getCfg: () => ipcRenderer.invoke('cfg:get'),
  setCfg: (c) => ipcRenderer.invoke('cfg:set', c),
  gh: (req) => ipcRenderer.invoke('gh', req),
  resize: (h) => ipcRenderer.send('resize', h),
  hide: () => ipcRenderer.send('hide'),
  openPlanner: () => ipcRenderer.send('open-planner'),
  hub: (req) => ipcRenderer.invoke('hub', req),
  popup: (on) => ipcRenderer.send('popup', !!on),
  on: (ch, fn) => { if (['focus-add', 'refresh', 'open-settings'].includes(ch)) ipcRenderer.on(ch, () => fn()); }
});
