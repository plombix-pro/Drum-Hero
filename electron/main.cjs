'use strict';

const { app, BrowserWindow, Menu, dialog, ipcMain, session, protocol, net } = require('electron');
const fs = require('node:fs/promises');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const isDev = process.env.VDRUM_DEV === '1';
const DEV_URL = 'http://localhost:5173';
const APP_ORIGIN = 'app://vdrum';
const RENDERER_DIR = path.join(__dirname, '..', 'dist');

// Give the renderer a real, secure origin so Web Workers, fetch(soundfont) and
// module workers work (file:// breaks them). Must run before app is ready.
protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } },
]);

function registerAppProtocol() {
  protocol.handle('app', (request) => {
    const { pathname } = new URL(request.url);
    let rel = decodeURIComponent(pathname);
    if (rel === '/' || rel === '') rel = '/index.html';
    // Prevent path traversal outside the built renderer dir.
    const filePath = path.normalize(path.join(RENDERER_DIR, rel));
    if (!filePath.startsWith(RENDERER_DIR)) {
      return new Response('Forbidden', { status: 403 });
    }
    return net.fetch(pathToFileURL(filePath).toString());
  });
}

const OPEN_FILTERS = [
  { name: 'Guitar Pro', extensions: ['gp', 'gp3', 'gp4', 'gp5', 'gpx', 'gp7', 'gp8'] },
  { name: 'MIDI', extensions: ['mid', 'midi'] },
  { name: 'MusicXML', extensions: ['xml', 'musicxml', 'mxl'] },
  { name: 'All Supported', extensions: ['gp', 'gp3', 'gp4', 'gp5', 'gpx', 'gp7', 'gp8', 'mid', 'midi', 'xml', 'musicxml', 'mxl'] },
];

/** @type {BrowserWindow | null} */
let mainWindow = null;
/** @type {string | null} */
let pendingOpenPath = null;

function sendFileToRenderer(payload) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('file-opened', payload);
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  }
}

async function readFilePayload(filePath) {
  const data = await fs.readFile(filePath);
  return {
    name: path.basename(filePath),
    path: filePath,
    data: new Uint8Array(data),
  };
}

async function openPath(filePath) {
  try {
    const payload = await readFilePayload(filePath);
    sendFileToRenderer(payload);
  } catch (err) {
    dialog.showErrorBox('Could not open file', `${path.basename(filePath)}\n\n${err.message}`);
  }
}

async function openViaDialog() {
  if (!mainWindow) return null;
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Open Guitar Pro or MIDI file',
    properties: ['openFile'],
    filters: OPEN_FILTERS,
  });
  if (result.canceled || result.filePaths.length === 0) return null;
  return readFilePayload(result.filePaths[0]);
}

function buildMenu() {
  const isMac = process.platform === 'darwin';
  const template = [
    ...(isMac ? [{ role: 'appMenu' }] : []),
    {
      label: 'File',
      submenu: [
        {
          label: 'Open…',
          accelerator: 'CmdOrCtrl+O',
          click: async () => {
            const payload = await openViaDialog();
            if (payload) sendFileToRenderer(payload);
          },
        },
        { type: 'separator' },
        isMac ? { role: 'close' } : { role: 'quit' },
      ],
    },
    { role: 'editMenu' },
    {
      label: 'View',
      submenu: [
        { role: 'reload' },
        { role: 'toggleDevTools' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
    { role: 'windowMenu' },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1320,
    height: 860,
    minWidth: 960,
    minHeight: 640,
    backgroundColor: '#0d0f14',
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 18, y: 20 },
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  mainWindow.once('ready-to-show', () => mainWindow && mainWindow.show());
  mainWindow.on('closed', () => { mainWindow = null; });

  if (isDev) {
    mainWindow.loadURL(DEV_URL);
  } else {
    mainWindow.loadURL(`${APP_ORIGIN}/index.html`);
  }

  if (pendingOpenPath) {
    const p = pendingOpenPath;
    pendingOpenPath = null;
    mainWindow.webContents.once('did-finish-load', () => openPath(p));
  }
}

// WebMIDI + audio permissions (needed for the TD-1DMK over USB).
function allowPermissions() {
  const allow = (permission) => {
    if (permission === 'midi' || permission === 'midiSysex') return true;
    if (permission === 'media' || permission === 'audioCapture') return true;
    return true;
  };
  session.defaultSession.setPermissionRequestHandler((_wc, permission, cb) => cb(allow(permission)));
  session.defaultSession.setPermissionCheckHandler((_wc, permission) => allow(permission));
}

// Finder "Open With" / double-click while running.
app.on('open-file', (event, filePath) => {
  event.preventDefault();
  if (mainWindow) openPath(filePath);
  else pendingOpenPath = filePath;
});

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', (_event, argv) => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
    const fileArg = argv.find((a) => /\.(gp|gp3|gp4|gp5|gpx|gp7|gp8|mid|midi|xml|musicxml|mxl)$/i.test(a));
    if (fileArg) openPath(fileArg);
  });

  app.whenReady().then(() => {
    registerAppProtocol();
    allowPermissions();
    buildMenu();
    createWindow();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });
}

ipcMain.handle('vdrum:open', async () => openViaDialog());
ipcMain.handle('vdrum:version', () => app.getVersion());

function settingsFile() {
  return path.join(app.getPath('userData'), 'settings.json');
}
ipcMain.handle('vdrum:settings:get', async () => {
  try {
    return JSON.parse(await fs.readFile(settingsFile(), 'utf8'));
  } catch {
    return {};
  }
});
ipcMain.handle('vdrum:settings:set', async (_event, data) => {
  try {
    await fs.writeFile(settingsFile(), JSON.stringify(data, null, 2), 'utf8');
    return true;
  } catch {
    return false;
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
