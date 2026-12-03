'use strict';

// Headless smoke test: boot the built renderer under a real Electron window,
// load a percussion MusicXML file then a MIDI file through the app, and assert
// scores/drum events/mixer render. Run: `npx electron scripts/smoke.cjs`.

const { app, BrowserWindow, protocol, net, ipcMain } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { pathToFileURL } = require('node:url');

const SETTINGS_FILE = path.join(os.tmpdir(), 'vdrum-smoke-settings.json');
try { fs.unlinkSync(SETTINGS_FILE); } catch { /* ignore */ }

// Mirror the settings IPC surface from electron/main.cjs so we can verify it.
ipcMain.handle('vdrum:settings:get', async () => {
  try { return JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8')); } catch { return { theme: 'dark' }; }
});
ipcMain.handle('vdrum:settings:set', async (_e, data) => {
  try { fs.writeFileSync(SETTINGS_FILE, JSON.stringify(data), 'utf8'); return true; } catch { return false; }
});

const RENDERER_DIR = path.join(__dirname, '..', 'dist');
const FIX = path.join(__dirname, '..', 'tests', 'fixtures');

protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } },
]);

const errors = [];

function loadPayload(name) {
  const bytes = Array.from(fs.readFileSync(path.join(FIX, name)));
  return `window.__vdrum.load({ name: ${JSON.stringify(name)}, path: '', data: new Uint8Array(${JSON.stringify(bytes)}) });`;
}

function loadPayloadFromPath(filePath, name) {
  const bytes = Array.from(fs.readFileSync(filePath));
  return `window.__vdrum.load({ name: ${JSON.stringify(name)}, path: '', data: new Uint8Array(${JSON.stringify(bytes)}) });`;
}

const GP_FILE = path.join(__dirname, '..', 'enter-sandman-6-11600.gp3');

async function info(win) {
  return win.webContents.executeJavaScript(`(() => {
    const s = window.__vdrum && window.__vdrum.source;
    return {
      hasSource: !!(window.__vdrum && window.__vdrum.hasSource),
      hasBridge: typeof window.vdrum,
      notation: s ? s.hasNotation : null,
      drumEvents: s ? s.drumEvents.length : -1,
      tracks: s ? s.tracks.length : -1,
      trackRows: document.querySelectorAll('.track').length,
      drumChipVisible: !document.getElementById('drumChip').hidden,
      practiceVisible: !document.getElementById('practiceStage').hidden,
      title: document.title,
    };
  })()`);
}

app.whenReady().then(async () => {
  protocol.handle('app', (request) => {
    const { pathname } = new URL(request.url);
    let rel = decodeURIComponent(pathname);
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

  win.webContents.on('console-message', (_e, level, message) => {
    // The window is hidden in this harness; alphaTab defers autosizing until the
    // element is visible, which is benign here but would not occur in the real app.
    const benign = /AlphaTab\].*(invisible|autosizing|width=0)/i.test(message || '');
    if (level >= 2 && !benign) errors.push(message);
  });
  win.webContents.on('did-fail-load', (_e, code, desc, url) => errors.push(`did-fail-load ${code} ${desc} ${url}`));

  try {
    await win.loadURL('app://vdrum/index.html');
    await new Promise((r) => setTimeout(r, 2000));

    // 1) Guitar-Pro-style score (MusicXML) -> notation source
    await win.webContents.executeJavaScript(loadPayload('drums.musicxml'));
    await new Promise((r) => setTimeout(r, 2000));
    const xml = await info(win);
    console.log('XML ' + JSON.stringify(xml));

    // 2) MIDI file -> midi source, practice view
    await win.webContents.executeJavaScript(loadPayload('beat.mid'));
    await new Promise((r) => setTimeout(r, 1500));
    const midi = await info(win);
    console.log('MIDI ' + JSON.stringify(midi));

    // 3) Practice interactions: auto-mute drums + score a hit
    const play = await win.webContents.executeJavaScript(`(() => {
      const p = window.__vdrum.practice;
      const s = window.__vdrum.source;
      const cb = document.getElementById('autoMuteDrums');
      cb.checked = true;
      cb.dispatchEvent(new Event('change'));
      p.reset();
      s.seekMs(0);
      s.play();
      const ev = s.drumEvents.find((e) => e.timeMs <= 40) || s.drumEvents[0];
      p.registerHit(ev.lane, null, 100);
      const out = {
        score: p.score,
        combo: p.combo,
        scoreText: document.getElementById('scoreDisplay').textContent,
        drumMuted: !!document.querySelector('.track.is-drums .mini-btn.on-mute'),
      };
      s.stop();
      return out;
    })()`);
    console.log('PLAY ' + JSON.stringify(play));

    // 2b) Real Guitar Pro (.gp3) if present in the project root
    let gp = null;
    if (fs.existsSync(GP_FILE)) {
      await win.webContents.executeJavaScript(loadPayloadFromPath(GP_FILE, 'enter-sandman-6-11600.gp3'));
      await new Promise((r) => setTimeout(r, 3000));
      gp = await info(win);
      gp.theme = await win.webContents.executeJavaScript(`(() => {
        const s = window.__vdrum.source;
        if (!s || !s.api) return null;
        const r = s.api.settings.display.resources;
        return { main: r.mainGlyphColor.rgba, staff: r.staffLineColor.rgba };
      })()`);

      try {
        const img = await win.webContents.capturePage();
        fs.writeFileSync(path.join(os.tmpdir(), 'vdrum-gp-score.png'), img.toPNG());
      } catch { /* ignore */ }

      // toggle into practice and confirm the highway view mounts
      await win.webContents.executeJavaScript(`document.getElementById('btnPractice').click()`);
      await new Promise((r) => setTimeout(r, 500));
      gp.practiceVisible = await win.webContents.executeJavaScript(`!document.getElementById('practiceStage').hidden`);
      console.log('GP ' + JSON.stringify(gp));

      try {
        const img = await win.webContents.capturePage();
        fs.writeFileSync(path.join(os.tmpdir(), 'vdrum-gp-practice.png'), img.toPNG());
        console.log('SCREENSHOT ' + path.join(os.tmpdir(), 'vdrum-gp-practice.png'));
      } catch (e) {
        console.log('SCREENSHOT failed ' + e.message);
      }
    }

    // 4) Settings persistence round-trip through IPC
    const persisted = await win.webContents.executeJavaScript(`(async () => {
      await window.vdrum.settings.set({ speed: 105, autoMuteDrums: true, loop: true, countIn: false, calibrationMs: 40 });
      return await window.vdrum.settings.get();
    })()`);
    console.log('SETTINGS ' + JSON.stringify(persisted));

    console.log('ERRORS ' + JSON.stringify(errors.slice(0, 20)));

    const xmlOk =
      xml.hasSource && xml.notation === true && xml.drumEvents === 9 &&
      xml.trackRows === 2 && xml.drumChipVisible;
    const midiOk =
      midi.hasSource && midi.notation === false && midi.drumEvents === 12 &&
      midi.trackRows === 2 && midi.practiceVisible;
    const playOk = play.score > 0 && play.combo === 1 && play.drumMuted === true && play.scoreText !== '00000';
    const settingsOk = persisted.speed === 105 && persisted.loop === true && persisted.calibrationMs === 40;
    const gpThemeLight = gp && gp.theme
      ? (() => {
          const m = gp.theme.main.trim();
          if (m.startsWith('#')) {
            const r = parseInt(m.slice(1, 3), 16);
            return r > 200;
          }
          const nums = m.match(/(\d+)/g);
          return nums ? Number(nums[0]) > 200 : false;
        })()
      : true;
    const gpOk = gp
      ? gp.hasSource && gp.notation === true && gp.tracks === 5 && gp.drumEvents === 1794 &&
        gp.trackRows === 5 && gp.drumChipVisible && gp.practiceVisible &&
        (gp.title || '').includes('Enter Sandman') && gpThemeLight
      : true;
    const ok = xmlOk && midiOk && playOk && settingsOk && gpOk && errors.length === 0;

    console.log(`RESULT xmlOk=${xmlOk} midiOk=${midiOk} playOk=${playOk} settingsOk=${settingsOk} gpOk=${gpOk} errors=${errors.length} => ${ok ? 'PASS' : 'FAIL'}`);
    app.exit(ok ? 0 : 1);
  } catch (err) {
    console.error('SMOKE CRASH', err);
    app.exit(2);
  }
});
