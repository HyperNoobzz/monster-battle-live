// Monster Battle Live — desktop app (Electron)
const { app, BrowserWindow, Menu, ipcMain, shell } = require('electron');
const path = require('path');
const net = require('net');
const { createBridge } = require('../bridge/bridge');
const { createStore } = require('./store');

let win = null, bridge = null, port = 0, store = null;

// The page's origin (and so its localStorage) depends on the port: try the same few ports in
// the same order every time, so a busy 8080 still gives a stable origin, and only then a random
// one. The game's own data lives in the userData store below and survives any port change.
const PORTS = [8080, 8081, 8082, 8090, 18080];
function portFree(p) {
  return new Promise(resolve => {
    const s = net.createServer();
    s.once('error', () => resolve(false));
    s.listen(p, '127.0.0.1', () => s.close(() => resolve(true)));
  });
}
async function freePort() {
  for (const p of PORTS) if (await portFree(p)) return p;
  return new Promise(resolve => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); }); });
}

const SIZES = [['Small (540×960)', 540, 960], ['Medium (720×1280)', 720, 1280], ['Full HD (1080×1920)', 1080, 1920]];

function buildMenu() {
  const send = ch => () => win && win.webContents.send(ch);
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    ...(process.platform === 'darwin' ? [{ role: 'appMenu' }] : []),
    { label: 'Game', submenu: [
      { label: 'Settings && Simulator (press S)', click: send('toggle-panel') },
      { type: 'separator' },
      { label: 'Reload game', accelerator: 'CmdOrCtrl+R', click: () => win && win.reload() },
      { type: 'separator' },
      { role: 'quit' }
    ]},
    { label: 'Window', submenu: [
      { label: 'Always on top', type: 'checkbox', click: i => win.setAlwaysOnTop(i.checked) },
      { label: 'Full screen', accelerator: 'F11', click: () => win.setFullScreen(!win.isFullScreen()) },
      { type: 'separator' },
      ...SIZES.map(([label, w, h]) => ({ label, click: () => { win.setFullScreen(false); win.setContentSize(w, h); win.center(); } })),
      { type: 'separator' },
      { label: 'Developer tools', accelerator: 'CmdOrCtrl+Shift+I', click: () => win.webContents.toggleDevTools() }
    ]},
    { label: 'Help', submenu: [
      { label: 'How to stream this game', click: () => win && win.webContents.send('show-help') },
      { label: 'Node.js TikTok connector (project page)', click: () => shell.openExternal('https://github.com/zerodytrash/TikTok-Live-Connector') }
    ]}
  ]));
}

async function createWindow() {
  port = await freePort();
  bridge = createBridge({
    port,
    log: m => console.log(m),
    onStatus: s => { if (win && !win.isDestroyed()) win.webContents.send('bridge-status', s); }
  });

  win = new BrowserWindow({
    width: 540, height: 960, useContentSize: true, minWidth: 270, minHeight: 480,
    backgroundColor: '#0b0d16', title: 'Monster Battle Live',
    icon: path.join(__dirname, 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required' }
  });
  win.setAspectRatio(9 / 16);
  // Served over local HTTP by the bridge: YouTube's player (song requests) won't play in file:// pages.
  win.loadURL(`http://127.0.0.1:${port}/?ws=${encodeURIComponent(`ws://127.0.0.1:${port}`)}&desktop=1`);
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https:/.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  buildMenu();
}

// Game data store: the preload reads everything once, synchronously, before the page's
// scripts run (so saved settings apply at boot); later writes are sent one key at a time.
ipcMain.on('store-load', e => { e.returnValue = store ? store.all() : {}; });
ipcMain.on('store-set', (_e, key, json) => {
  if (!store || typeof key !== 'string' || key.length > 100) return;
  if (json == null) return store.remove(key);
  try { store.set(key, JSON.parse(json)); } catch (e) {}
});
ipcMain.handle('tiktok-connect', (_e, username) => { bridge.connect(username); return bridge.getStatus(); });
ipcMain.handle('tiktok-disconnect', () => { bridge.disconnect(); return bridge.getStatus(); });
ipcMain.handle('tiktok-status', () => bridge.getStatus());

app.whenReady().then(() => {
  store = createStore(path.join(app.getPath('userData'), 'game-data.json'), { log: m => console.log(m) });
  return createWindow();
});
app.on('window-all-closed', () => { if (store) store.flush(); if (bridge) bridge.close(); app.quit(); });
app.on('before-quit', () => { if (store) store.flush(); });
