import { join } from 'node:path';
import { app, BrowserWindow, dialog, ipcMain, Menu, nativeTheme } from 'electron';
import { IPC_CHANNELS } from '../shared/viewer-api';
import { appendCommandLineSwitches } from './command-line-switches';
import { parseInputEvent } from './parse-input-event';
import { SessionHost } from './session-host';
import { SettingsStore } from './settings-store';
import { canDrawVideoFrames } from './video-frame-support';

let mainWindow: BrowserWindow | undefined;
let sessionHost: SessionHost | undefined;

function createWindow(store: SettingsStore): void {
  const window = new BrowserWindow({
    width: 1000,
    height: 700,
    minWidth: 480,
    minHeight: 360,
    show: false,
    title: app.name,
    // Matches the page color, so the window does not flash before the page is ready.
    backgroundColor: '#0d1416',
    webPreferences: {
      preload: join(import.meta.dirname, '../preload/index.cjs'),
      sandbox: true,
      // The driver waits for each drawn frame, so a throttled background window would freeze it.
      backgroundThrottling: false,
    },
  });
  const host = new SessionHost(window, store);
  mainWindow = window;
  sessionHost = host;

  window.once('ready-to-show', () => window.show());
  const sendFullscreenState = () =>
    window.webContents.send(IPC_CHANNELS.fullscreen, window.isFullScreen());
  window.on('enter-full-screen', sendFullscreenState);
  window.on('leave-full-screen', sendFullscreenState);
  window.on('close', () => host.disconnect());
  window.on('closed', () => {
    mainWindow = undefined;
    sessionHost = undefined;
  });

  const { webContents } = window;
  webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  webContents.on('will-navigate', (event) => event.preventDefault());
  // A page that reloads after a crash does not know the state of the window.
  webContents.on('did-finish-load', sendFullscreenState);
  webContents.on('render-process-gone', () => {
    host.resetAfterRendererLoss();
    if (!window.isDestroyed()) webContents.reload();
  });
  webContents.session.setPermissionRequestHandler((_contents, permission, respond) =>
    respond(permission === 'pointerLock'),
  );

  const developmentUrl = process.env.ELECTRON_RENDERER_URL;
  if (!app.isPackaged && developmentUrl) window.loadURL(developmentUrl);
  else window.loadFile(join(import.meta.dirname, '../renderer/index.html'));
}

function registerIpcHandlers(store: SettingsStore): void {
  ipcMain.handle(IPC_CHANNELS.getSettings, () => store.settings);
  ipcMain.handle(IPC_CHANNELS.saveSettings, (_event, settings: unknown) => store.save(settings));
  ipcMain.handle(IPC_CHANNELS.connect, (_event, host: unknown) =>
    sessionHost?.connect(String(host)),
  );
  ipcMain.handle(IPC_CHANNELS.disconnect, () => sessionHost?.disconnect());
  ipcMain.on(IPC_CHANNELS.tilesDone, (_event, allDrawn: unknown) =>
    sessionHost?.tilesDone(allDrawn === true),
  );
  ipcMain.handle(IPC_CHANNELS.canDrawVideoFrames, () =>
    canDrawVideoFrames(app.getGPUFeatureStatus()),
  );
  ipcMain.on(IPC_CHANNELS.input, (_event, value: unknown) => {
    const input = parseInputEvent(value);
    if (input) sessionHost?.sendInput(input);
  });
  ipcMain.on(IPC_CHANNELS.toggleFullscreen, () =>
    mainWindow?.setFullScreen(!mainWindow.isFullScreen()),
  );
}

function setApplicationMenu(): void {
  // The default menu binds shortcuts such as reload and close, which belong to the remote PC.
  const isMac = process.platform === 'darwin';
  Menu.setApplicationMenu(
    isMac ? Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }]) : null,
  );
}

async function start(): Promise<void> {
  appendCommandLineSwitches();
  await app.whenReady();
  nativeTheme.themeSource = 'dark';
  const store = await SettingsStore.open(join(app.getPath('userData'), 'settings.json'));
  setApplicationMenu();
  registerIpcHandlers(store);
  createWindow(store);
  app.on('activate', () => {
    if (!mainWindow) createWindow(store);
  });
  // Any exit of the GPU process loses the textures, and with them the picture on the canvas.
  app.on('child-process-gone', (_event, details) => {
    if (details.type === 'GPU') sessionHost?.handleGpuProcessLoss();
  });
}

if (app.requestSingleInstanceLock()) {
  app.on('second-instance', () => {
    if (mainWindow?.isMinimized()) mainWindow.restore();
    mainWindow?.focus();
  });
  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
  // Electron emits `ready` only after this module has loaded, so a top-level await would deadlock.
  start().catch((error: unknown) => {
    dialog.showErrorBox(`${app.name} could not start`, String(error));
    app.exit(1);
  });
} else {
  app.quit();
}
