const { contextBridge, ipcRenderer } = require('electron');
// Game data kept in the app's userData folder (see store.js): loaded once, synchronously, so the
// page's settings apply at boot whatever port (origin) the page was served from this time.
let data = {};
try { data = ipcRenderer.sendSync('store-load') || {}; } catch (e) {}
const store = {
  // values cross the context bridge as JSON text
  get: key => Object.prototype.hasOwnProperty.call(data, key) ? JSON.stringify(data[key]) : null,
  set: (key, json) => {
    key = String(key);
    try { data[key] = JSON.parse(json); } catch (e) { return; }
    ipcRenderer.send('store-set', key, json);
  },
  remove: key => { key = String(key); delete data[key]; ipcRenderer.send('store-set', key, null); }
};
contextBridge.exposeInMainWorld('desktop', {
  connect: username => ipcRenderer.invoke('tiktok-connect', username),
  disconnect: () => ipcRenderer.invoke('tiktok-disconnect'),
  status: () => ipcRenderer.invoke('tiktok-status'),
  onStatus: cb => ipcRenderer.on('bridge-status', (_e, s) => cb(s)),
  onTogglePanel: cb => ipcRenderer.on('toggle-panel', () => cb()),
  onShowHelp: cb => ipcRenderer.on('show-help', () => cb()),
  store
});
