/**
 * TV BK for Windows: starts the same Node server as the local version (inside the app),
 * then shows its UI in a window. Lists and settings live in the user's AppData folder.
 */
const { app, BrowserWindow, Menu, dialog, shell } = require('electron');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const http = require('node:http');

const PORT = 38787; // not 8787: the dev version may be running on the same PC

/** Polls the embedded server. The first run after installing can be slow (antivirus scanning new files). */
function waitForServer(timeoutMs = 120000) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const ping = () => {
      const req = http.get({ host: 'localhost', port: PORT, path: '/api/summary' }, (res) => {
        res.resume();
        resolve();
      });
      // A stuck request is cancelled (-> 'error') and tried again.
      req.setTimeout(3000, () => req.destroy(new Error('sem resposta')));
      req.on('error', () =>
        Date.now() - start > timeoutMs
          ? reject(new Error(`o servidor interno não respondeu em ${Math.round(timeoutMs / 1000)} s (porta ${PORT})`))
          : setTimeout(ping, 500),
      );
    };
    ping();
  });
}

const SPLASH = `data:text/html;charset=utf-8,${encodeURIComponent(`<!doctype html><html><body style="margin:0;height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:18px;background:#080c09;color:#42c920;font-family:Segoe UI,sans-serif">
<div style="font-size:64px">👽</div><div style="font-size:22px;font-weight:700">Iniciando TV BK…</div>
<div style="color:rgba(255,255,255,.6);font-size:14px">Carregando listas e guia de programação</div></body></html>`)}`;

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
  void win.loadURL(SPLASH);
  // F11 = full screen; external links open in the normal browser.
  win.webContents.on('before-input-event', (_e, input) => {
    if (input.type === 'keyDown' && input.key === 'F11') win.setFullScreen(!win.isFullScreen());
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    void shell.openExternal(url);
    return { action: 'deny' };
  });
  return win;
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
      const win = await createWindow();
      await startServer();
      await waitForServer();
      // "localhost", not 127.0.0.1: some image hosts (imgur) refuse a numeric-IP referrer, so logos would fail.
      await win.loadURL(`http://localhost:${PORT}/`);
    } catch (err) {
      dialog.showErrorBox('TV BK não conseguiu iniciar', String(err?.stack ?? err));
      app.quit();
    }
  });
  app.on('window-all-closed', () => app.quit());
}
