'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('widget', {
  getState: () => ipcRenderer.invoke('get-state'),
  refresh: () => ipcRenderer.send('refresh'),
  hide: () => ipcRenderer.send('hide-widget'),
  signIn: () => ipcRenderer.send('sign-in'),
  onState: callback => ipcRenderer.on('usage-state', (_event, state) => callback(state))
});
