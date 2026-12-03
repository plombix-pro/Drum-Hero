'use strict';

// Behavioral invariant for the practice clock: after the fix, the visual
// position (source.positionMs()) must advance at the selected playback ratio,
// in the SAME song-time space as the drum events. This is what prevents the
// "audio slowed but notes don't hit the line" regression.
//
// Run: `npm run verify:sync`  (builds first). Exits 1 on failure.

const { app, BrowserWindow, protocol, net, ipcMain } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { pathToFileURL } = require('node:url');

const RENDERER_DIR = path.join(__dirname, '..', 'dist');
const FIXTURE = path.join(__dirname, '..', 'tests', 'fixtures', 'drums.musicxml');

// Stub the settings IPC so the renderer boots quietly in this harness.
const SETTINGS_FILE = path.join(os.tmpdir(), 'vdrum-verify-settings.json');
ipcMain.handle('vdrum:settings:get', async () => {
  try { return JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8')); } catch { return { theme: 'dark' }; }
});
ipcMain.handle('vdrum:settings:set', async (_e, data) => {
  try { fs.writeFileSync(SETTINGS_FILE, JSON.stringify(data), 'utf8'); return true; } catch { return false; }
});

app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } },
]);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

app.whenReady().then(async () => {
  protocol.handle('app', (request) => {
    let rel = decodeURIComponent(new URL(request.url).pathname);
    if (rel === '/' || rel === '') rel = '/index.html';
    return net.fetch(pathToFileURL(path.join(RENDERER_DIR, rel)).toString());
  });

  const win = new BrowserWindow({
    show: false,
    width: 1280,
    height: 800,
    webPreferences: {
      preload: path.join(__dirname, '..', 'electron', 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  try {
    await win.loadURL('app://vdrum/index.html');
    await sleep(1500);
    const bytes = Array.from(fs.readFileSync(FIXTURE));
    await win.webContents.executeJavaScript(
      `window.__vdrum.load({ name: 'drums.musicxml', path: '', data: new Uint8Array(${JSON.stringify(bytes)}) });`,
    );
    await sleep(1500);

    async function measure(speed) {
      await win.webContents.executeJavaScript(
        `(() => { const s = window.__vdrum.source; s.stop(); s.setSpeed(${speed}); s.seekMs(0); s.play(); })()`,
      );
      await sleep(150);
      const a = await win.webContents.executeJavaScript(
        `(() => { const s = window.__vdrum.source; return { now: performance.now(), pos: s.positionMs() }; })()`,
      );
      await sleep(700);
      const b = await win.webContents.executeJavaScript(
        `(() => { const s = window.__vdrum.source; return { now: performance.now(), pos: s.positionMs() }; })()`,
      );
      await win.webContents.executeJavaScript(`window.__vdrum.source.stop()`);
      const real = b.now - a.now;
      const pos = b.pos - a.pos;
      return { speed, real, pos, ratio: real > 0 ? pos / real : 0 };
    }

    const cases = [1, 0.5, 0.25];
    const results = [];
    let ok = true;
    for (const speed of cases) {
      const r = await measure(speed);
      const good = r.pos > 50 && Math.abs(r.ratio - speed) <= 0.08;
      if (!good) ok = false;
      results.push({ ...r, good });
    }

    for (const r of results) {
      console.log(
        `  speed ${String(r.speed * 100).padStart(3)}%  realΔ=${r.real.toFixed(0)}ms  posΔ=${r.pos.toFixed(0)}ms  ratio=${r.ratio.toFixed(2)}  ${r.good ? 'OK' : 'FAIL'}`,
      );
    }
    console.log(ok ? 'RESULT verify-sync PASS' : 'RESULT verify-sync FAIL');
    app.exit(ok ? 0 : 1);
  } catch (err) {
    console.error('verify-sync CRASH', err);
    app.exit(2);
  }
});
