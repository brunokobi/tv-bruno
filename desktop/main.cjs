/**
 * TV BK for Windows: starts the same Node server as the local version (inside the app),
 * then shows its UI in a window. Lists and settings live in the user's AppData folder.
 */
const { app, BrowserWindow, Menu, dialog, ipcMain, screen, shell } = require('electron');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const http = require('node:http');
const fs = require('node:fs');
const { spawn } = require('node:child_process');

// Optional build variant (desktop/variants/<id>): own name, data folder, port and first list,
// so it installs and runs side by side with the regular TV BK.
const VARIANT = (() => {
  try {
    return JSON.parse(fs.readFileSync(path.join(__dirname, 'variant.json'), 'utf8'));
  } catch {
    return null;
  }
})();
if (VARIANT) {
  app.setName(VARIANT.name);
  app.setPath('userData', path.join(app.getPath('appData'), VARIANT.name));
}

// not 8787: the dev version may be running on the same PC. TVBK_PORT: run a second copy (tests).
const PORT = Number(process.env.TVBK_PORT) || VARIANT?.port || 38787;
// No list by default: the user adds theirs on the first screen. A variant may ship one.
const FIRST_LIST = VARIANT?.listFile ? `${VARIANT.listName}|file:${path.join(__dirname, 'app', VARIANT.listFile)}` : '';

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
    // First run seed (afterwards lists are managed in the app).
    COUNTRIES: process.env.COUNTRIES ?? '',
    EXTRA_PLAYLISTS: process.env.EXTRA_PLAYLISTS ?? FIRST_LIST,
  });
  await import(pathToFileURL(path.join(__dirname, 'app', 'server.mjs')).href);
}

// ---- Advanced player (mpv): formats Chromium can't play (AC3/DTS audio, MPEG-2, AVI, RTMP/RTSP...) ----

const MPV_PROTOCOLS = new Set(['http:', 'https:', 'rtmp:', 'rtmps:', 'rtsp:', 'rtp:', 'udp:', 'mms:', 'mmsh:', 'srt:']);
let mpv = null; // { proc, id, sender }
let mpvSeq = 0;

function mpvBinary() {
  const bundled = path.join(process.resourcesPath ?? '', 'mpv', 'mpv.exe');
  if (fs.existsSync(bundled)) return bundled;
  const dev = path.join(__dirname, 'vendor', 'mpv', 'mpv.exe');
  if (process.platform === 'win32' && fs.existsSync(dev)) return dev;
  return process.platform === 'win32' ? 'mpv.exe' : 'mpv';
}

/** Esc / Backspace close mpv and bring the user back to TV BK (mpv's default Esc only leaves full screen). */
function mpvInputConf() {
  const file = path.join(app.getPath('userData'), 'mpv-input.conf');
  fs.writeFileSync(file, 'ESC quit\nBS quit\nENTER cycle pause\nSPACE cycle pause\n');
  return file;
}

function stopMpv() {
  if (!mpv) return;
  const { proc } = mpv;
  mpv = null; // a deliberate stop is not reported as "closed"
  try {
    proc.kill();
  } catch {}
}

ipcMain.handle('mpv:play', (e, opts) => {
  const url = String(opts?.url ?? '');
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error('endereço inválido');
  }
  if (!MPV_PROTOCOLS.has(parsed.protocol)) throw new Error(`protocolo não suportado: ${parsed.protocol}`);
  stopMpv();

  const win = BrowserWindow.fromWebContents(e.sender);
  const title = String(opts?.title ?? 'TV BK').replace(/[\r\n]/g, ' ').slice(0, 120);
  const volume = Math.round(Math.min(Math.max(Number(opts?.volume ?? 1), 0), 1) * 100);
  const args = [
    '--force-window=immediate',
    '--no-border',
    '--hwdec=auto-safe',
    '--keep-open=no',
    '--idle=no',
    '--osc=yes',
    '--cache=yes',
    '--network-timeout=20',
    '--user-agent=Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36',
    `--volume=${volume}`,
    `--title=${title} · TV BK (Esc para voltar)`,
    `--input-conf=${mpvInputConf()}`,
  ];
  if (win) {
    if (win.isFullScreen()) args.push('--fs');
    else {
      // Same place and size as the TV BK window (mpv works in physical pixels).
      const r = process.platform === 'win32' ? screen.dipToScreenRect(win, win.getContentBounds()) : win.getContentBounds();
      args.push(`--geometry=${r.width}x${r.height}+${r.x}+${r.y}`);
    }
  }
  args.push('--', url); // "--": the address can never be read as an option

  const id = ++mpvSeq;
  const proc = spawn(mpvBinary(), args, { stdio: 'ignore', windowsHide: false });
  mpv = { proc, id, sender: e.sender };
  const report = (code, error) => {
    if (mpv?.id !== id) return; // replaced or stopped on purpose
    mpv = null;
    if (!e.sender.isDestroyed()) e.sender.send('mpv:closed', { id, code, error });
  };
  proc.on('exit', (code) => report(code ?? 0));
  proc.on('error', (err) => report(-1, err.code === 'ENOENT' ? 'mpv não encontrado' : String(err.message)));
  return { id };
});

ipcMain.handle('mpv:stop', () => stopMpv());

async function createWindow() {
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 960,
    minHeight: 600,
    backgroundColor: '#080c09',
    title: VARIANT?.name ?? 'TV BK',
    autoHideMenuBar: true,
    show: false,
    webPreferences: { contextIsolation: true, sandbox: true, preload: path.join(__dirname, 'preload.cjs') },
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
  app.on('before-quit', stopMpv);
  app.on('window-all-closed', () => app.quit());
}
