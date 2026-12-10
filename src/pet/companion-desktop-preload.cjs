'use strict';
const {contextBridge, ipcRenderer} = require('electron');
contextBridge.exposeInMainWorld('desktopSling', {
  data: () => ipcRenderer.invoke('pet:companion-sling-data'),
  input: (aiming, regions) => ipcRenderer.send('pet:companion-sling-input', {aiming, regions}),
  close: () => ipcRenderer.send('pet:companion-sling-close'),
});
