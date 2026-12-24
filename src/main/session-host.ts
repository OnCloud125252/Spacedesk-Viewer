import { hostname } from 'node:os';
import { type BrowserWindow, screen } from 'electron';
import type { ConnectionStatus, InputEvent } from '../shared/session-types';
import { IPC_CHANNELS } from '../shared/viewer-api';
import { chooseResolution } from './requested-resolution';
import type { SettingsStore } from './settings-store';
import { SleepBlocker } from './sleep-blocker';
import { ViewerSession } from './viewer-session';

/** Connects one window to at most one session at a time. */
export class SessionHost {
  readonly #window: BrowserWindow;
  readonly #store: SettingsStore;
  readonly #sleepBlocker = new SleepBlocker();
  // The renderer can still acknowledge tiles of an earlier session after a new one starts.
  #undrawnTileOwners: ViewerSession[] = [];
  #session: ViewerSession | undefined;

  constructor(window: BrowserWindow, store: SettingsStore) {
    this.#window = window;
    this.#store = store;
  }

  connect(host: string): void {
    this.disconnect();
    const { settings } = this.#store;
    const session = new ViewerSession({
      host,
      clientId: this.#store.clientId,
      deviceName: hostname(),
      resolution: chooseResolution(settings, screen.getDisplayMatching(this.#window.getBounds())),
      quality: settings.quality,
      frameRate: settings.frameRate,
      autoReconnect: settings.autoReconnect,
    });
    this.#session = session;

    let mayEnterFullscreen = settings.fullscreenOnConnect;
    session.on('status', (status) => {
      if (status.state === 'connected' && mayEnterFullscreen) {
        // A reconnect must not undo the user's choice to leave full screen.
        mayEnterFullscreen = false;
        this.#window.setFullScreen(true);
      }
      this.#applyStatus(status, settings.preventSleep);
    });
    session.on('tile', (tile) => {
      this.#undrawnTileOwners.push(session);
      this.#send(IPC_CHANNELS.tile, tile);
    });
    session.on('screen-visible', (visible) => this.#send(IPC_CHANNELS.screenVisible, visible));
    session.on('cursor-position', (position) => this.#send(IPC_CHANNELS.cursorPosition, position));
    session.on('cursor-bitmap', (bitmap) => this.#send(IPC_CHANNELS.cursorBitmap, bitmap));
    session.connect();
  }

  disconnect(): void {
    this.#session?.disconnect();
    this.#session = undefined;
  }

  acknowledgeTile(): void {
    this.#undrawnTileOwners.shift()?.acknowledgeTile();
  }

  sendInput(event: InputEvent): void {
    if (this.#store.settings.inputEnabled) this.#session?.sendInput(event);
  }

  /** The renderer that owed acknowledgements is gone, so nobody will draw the remaining tiles. */
  resetAfterRendererLoss(): void {
    this.disconnect();
    this.#undrawnTileOwners = [];
  }

  #applyStatus(status: ConnectionStatus, preventSleep: boolean): void {
    const isActive = status.state === 'connected' || status.state === 'reconnecting';
    this.#sleepBlocker.update(preventSleep && isActive);
    this.#send(IPC_CHANNELS.status, status);
  }

  #send(channel: string, value: unknown): void {
    if (!this.#window.isDestroyed()) this.#window.webContents.send(channel, value);
  }
}
