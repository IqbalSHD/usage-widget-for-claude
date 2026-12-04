'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('widget', {
  getState: () => ipcRenderer.invoke('get-state'),
  refresh: () => ipcRenderer.send('refresh'),
  hide: () => ipcRenderer.send('hide-widget'),
  toggleDetails: () => ipcRenderer.send('toggle-details'),
  // Takes no argument: only the main process knows which file this is.
  openLoginFile: () => ipcRenderer.send('open-login-file'),
  toggleStartup: () => ipcRenderer.send('toggle-startup'),
  onState: callback => ipcRenderer.on('usage-state', (_event, state) => callback(state))
});
