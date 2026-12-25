import { contextBridge, type IpcRendererEvent, ipcRenderer } from 'electron';
import { IPC_CHANNELS, type ViewerApi } from '../shared/viewer-api';

function subscribe<Value>(channel: string, listener: (value: Value) => void): void {
  // The Electron event object must stay here: it would give the page access to ipcRenderer.
  ipcRenderer.on(channel, (_event: IpcRendererEvent, value: Value) => listener(value));
}

const viewer: ViewerApi = {
  getSettings: () => ipcRenderer.invoke(IPC_CHANNELS.getSettings),
  saveSettings: (settings) => ipcRenderer.invoke(IPC_CHANNELS.saveSettings, settings),
  connect: (host) => ipcRenderer.invoke(IPC_CHANNELS.connect, host),
  disconnect: () => ipcRenderer.invoke(IPC_CHANNELS.disconnect),
  canDrawVideoFrames: () => ipcRenderer.invoke(IPC_CHANNELS.canDrawVideoFrames),
  tilesDone: (allDrawn) => ipcRenderer.send(IPC_CHANNELS.tilesDone, allDrawn),
  requestFullFrame: () => ipcRenderer.send(IPC_CHANNELS.requestFullFrame),
  sendInput: (event) => ipcRenderer.send(IPC_CHANNELS.input, event),
  toggleFullscreen: () => ipcRenderer.send(IPC_CHANNELS.toggleFullscreen),
  onStatus: (listener) => subscribe(IPC_CHANNELS.status, listener),
  onTiles: (listener) => subscribe(IPC_CHANNELS.tiles, listener),
  onScreenVisible: (listener) => subscribe(IPC_CHANNELS.screenVisible, listener),
  onCursorPosition: (listener) => subscribe(IPC_CHANNELS.cursorPosition, listener),
  onCursorBitmap: (listener) => subscribe(IPC_CHANNELS.cursorBitmap, listener),
  onFullscreen: (listener) => subscribe(IPC_CHANNELS.fullscreen, listener),
};

contextBridge.exposeInMainWorld('viewer', viewer);
