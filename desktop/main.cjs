/**
 * TV BK for Windows: starts the same Node server as the local version (inside the app),
 * then shows its UI in a window. Lists and settings live in the user's AppData folder.
 */
const { app, BrowserWindow, Menu, dialog, shell } = require('electron');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const http = require('node:http');

const PORT = 38787; // not 8787: the dev version may be running on the same PC

function waitForServer(timeoutMs = 30000) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const ping = () => {
      const req = http.get({ host: '127.0.0.1', port: PORT, path: '/api/summary', timeout: 2000 }, (res) => {
        res.resume();
        resolve();
      });
      req.on('error', () => (Date.now() - start > timeoutMs ? reject(new Error('servidor não iniciou')) : setTimeout(ping, 300)));
    };
    ping();
  });
}

async function startServer() {
  Object.assign(process.env, {
    PORT: String(PORT),
    DATA_DIR: path.join(app.getPath('userData'), 'data'),
    WEB_DIST: path.join(__dirname, 'app', 'web'),
    // First run: the ready-made TV BK list (afterwards lists are managed in the app).
    COUNTRIES: process.env.COUNTRIES ?? '',
    EXTRA_PLAYLISTS: process.env.EXTRA_PLAYLISTS ?? 'TV BK|https://tv-listas.brunokobi.tech/tv-bk.m3u',
  });
  await import(pathToFileURL(path.join(__dirname, 'app', 'server.mjs')).href);
  await waitForServer();
}

async function createWindow() {
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 960,
    minHeight: 600,
    backgroundColor: '#080c09',
    title: 'TV BK',
    autoHideMenuBar: true,
    show: false,
    webPreferences: { contextIsolation: true, sandbox: true },
  });
  win.once('ready-to-show', () => win.show());
  // F11 = full screen; external links open in the normal browser.
  win.webContents.on('before-input-event', (_e, input) => {
    if (input.type === 'keyDown' && input.key === 'F11') win.setFullScreen(!win.isFullScreen());
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    void shell.openExternal(url);
    return { action: 'deny' };
  });
  // "localhost", not 127.0.0.1: some image hosts (imgur) refuse a numeric-IP referrer, so logos would fail.
  await win.loadURL(`http://localhost:${PORT}/`);
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => {
    const [win] = BrowserWindow.getAllWindows();
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  });
  Menu.setApplicationMenu(null);
  app.whenReady().then(async () => {
    try {
      await startServer();
      await createWindow();
    } catch (err) {
      dialog.showErrorBox('TV BK não conseguiu iniciar', String(err?.stack ?? err));
      app.quit();
    }
  });
  app.on('window-all-closed', () => app.quit());
}
