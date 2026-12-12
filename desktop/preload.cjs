/** Bridge for the UI: play a stream in the bundled mpv (formats the built-in player can't open). */
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('tvbkDesktop', {
  play: (opts) => ipcRenderer.invoke('mpv:play', opts),
  stop: () => ipcRenderer.invoke('mpv:stop'),
  onClosed: (cb) => {
    const handler = (_e, info) => cb(info);
    ipcRenderer.on('mpv:closed', handler);
    return () => ipcRenderer.removeListener('mpv:closed', handler);
  },
});
