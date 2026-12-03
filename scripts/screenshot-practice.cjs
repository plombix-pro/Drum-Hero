'use strict';

// Renders the Practice (training) view with the synthetic demo song and saves a
// screenshot for the README. Run: `node scripts/make-demo-song.cjs` first.

const { app, BrowserWindow, protocol, net, ipcMain } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { pathToFileURL } = require('node:url');

const ROOT = path.join(__dirname, '..');
const RENDERER_DIR = path.join(ROOT, 'dist');
const DEMO = path.join(__dirname, 'assets', 'demo-groove.mid');
const OUT = path.join(ROOT, 'docs', 'screenshots', 'practice-mode.png');

app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } },
]);

const SETTINGS_FILE = path.join(os.tmpdir(), 'vdrum-shot-settings.json');
try { fs.unlinkSync(SETTINGS_FILE); } catch { /* ignore */ }
ipcMain.handle('vdrum:settings:get', async () => ({ theme: 'dark' }));
ipcMain.handle('vdrum:settings:set', async (_e, d) => { fs.writeFileSync(SETTINGS_FILE, JSON.stringify(d)); return true; });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

app.whenReady().then(async () => {
  protocol.handle('app', (request) => {
    let rel = decodeURIComponent(new URL(request.url).pathname);
    if (rel === '/' || rel === '') rel = '/index.html';
    return net.fetch(pathToFileURL(path.join(RENDERER_DIR, rel)).toString());
  });

  const win = new BrowserWindow({
    show: false,
    width: 1360,
    height: 860,
    webPreferences: {
      preload: path.join(ROOT, 'electron', 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  await win.loadURL('app://vdrum/index.html');
  await sleep(1200);

  const bytes = Array.from(fs.readFileSync(DEMO));
  await win.webContents.executeJavaScript(
    `window.__vdrum.load({ name: 'demo-groove.mid', path: '', data: new Uint8Array(${JSON.stringify(bytes)}) })`,
  );
  await sleep(3600); // let the "Loaded" toast fade out

  // Park the playhead just before a dense bar so several notes are on the highway.
  await win.webContents.executeJavaScript(`
    (() => {
      const s = window.__vdrum.source;
      s.stop();
      s.seekMs(4850);
      // clean up transient UI for a tidy screenshot
      const t = document.getElementById('toast'); if (t) t.style.display = 'none';
      const h = document.getElementById('practiceHint'); if (h) h.style.display = 'none';
    })()
  `);
  await sleep(500);

  const img = await win.webContents.capturePage();
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, img.toPNG());

  const info = await win.webContents.executeJavaScript(`(() => {
    const s = window.__vdrum.source;
    return { practiceVisible: !document.getElementById('practiceStage').hidden, pos: s ? Math.round(s.positionMs()) : null, notes: s ? s.drumEvents.length : 0, theme: document.documentElement.dataset.theme };
  })()`);
  console.log('SHOT ' + JSON.stringify(info) + ' -> ' + OUT);
  app.exit(0);
});
