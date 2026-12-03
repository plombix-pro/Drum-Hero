'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('vdrum', {
  /** Open the native file dialog; resolves to {name,path,data}|null */
  openFile: () => ipcRenderer.invoke('vdrum:open'),
  /** App version string */
  version: () => ipcRenderer.invoke('vdrum:version'),
  /**
   * Subscribe to files pushed from the main process (menu / Finder open).
   * Callback receives {name,path,data:Uint8Array}. Returns an unsubscribe fn.
   */
  onFileOpened: (cb) => {
    const handler = (_event, payload) => cb(payload);
    ipcRenderer.on('file-opened', handler);
    return () => ipcRenderer.removeListener('file-opened', handler);
  },
  settings: {
    get: () => ipcRenderer.invoke('vdrum:settings:get'),
    set: (data) => ipcRenderer.invoke('vdrum:settings:set', data),
  },
});
