import { hostname } from 'node:os';
import { type BrowserWindow, screen } from 'electron';
import type { ConnectionStatus, InputEvent } from '../shared/session-types';
import { IPC_CHANNELS } from '../shared/viewer-api';
import { chooseResolution } from './requested-resolution';
import type { SettingsStore } from './settings-store';
import { SleepBlocker } from './sleep-blocker';
import { ViewerSession } from './viewer-session';
import { watchWindowVisibility } from './window-visibility';

// Each full frame needs a reconnect. A GPU process that crashes on each full frame would otherwise
// make the session reconnect for ever. A request inside this time waits until the time is over.
const MINIMUM_TIME_BETWEEN_FULL_FRAMES = 10_000;

interface TileBatch {
  session: ViewerSession;
  tileCount: number;
}

/** Connects one window to at most one session at a time. */
export class SessionHost {
  readonly #window: BrowserWindow;
  readonly #store: SettingsStore;
  readonly #sleepBlocker = new SleepBlocker();
  // The renderer can still answer for batches of an earlier session after a new one starts.
  #unansweredBatches: TileBatch[] = [];
  #session: ViewerSession | undefined;
  #isPictureWanted = false;
  #mayKeepDisplayAwake = false;
  #lastFullFrameTime = Number.NEGATIVE_INFINITY;
  #fullFrameTimer: NodeJS.Timeout | undefined;

  constructor(window: BrowserWindow, store: SettingsStore) {
    this.#window = window;
    this.#store = store;
    watchWindowVisibility(window, (isVisible) => {
      this.#isPictureWanted = isVisible;
      this.#session?.setPictureWanted(isVisible);
      this.#updateSleepBlocker();
    });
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
    session.setPictureWanted(this.#isPictureWanted);

    let mayEnterFullscreen = settings.fullscreenOnConnect;
    session.on('status', (status) => {
      if (status.state === 'connected' && mayEnterFullscreen) {
        // A reconnect must not undo the user's choice to leave full screen.
        mayEnterFullscreen = false;
        this.#window.setFullScreen(true);
      }
      this.#applyStatus(status, settings.preventSleep);
    });
    session.on('tiles', (tiles) => {
      this.#unansweredBatches.push({ session, tileCount: tiles.length });
      this.#send(IPC_CHANNELS.tiles, tiles);
    });
    session.on('screen-visible', (visible) => this.#send(IPC_CHANNELS.screenVisible, visible));
    session.on('cursor-position', (position) => this.#send(IPC_CHANNELS.cursorPosition, position));
    session.on('cursor-bitmap', (bitmap) => this.#send(IPC_CHANNELS.cursorBitmap, bitmap));
    session.connect();
  }

  disconnect(): void {
    clearTimeout(this.#fullFrameTimer);
    this.#fullFrameTimer = undefined;
    this.#session?.disconnect();
    this.#session = undefined;
  }

  tilesDone(allDrawn: boolean): void {
    const batch = this.#unansweredBatches.shift();
    batch?.session.acknowledgeTiles(batch.tileCount, allDrawn);
  }

  sendInput(event: InputEvent): void {
    if (this.#store.settings.inputEnabled) this.#session?.sendInput(event);
  }

  /** The renderer that owed answers is gone, so nobody will draw the remaining tiles. */
  resetAfterRendererLoss(): void {
    this.disconnect();
    this.#unansweredBatches = [];
  }

  /** The canvas lost its content, so identical repeats must be drawn again. */
  requestFullFrame(): void {
    if (!this.#session) return;
    this.#session.forgetDrawnTiles();
    if (this.#fullFrameTimer) return;
    const waitTime = this.#lastFullFrameTime + MINIMUM_TIME_BETWEEN_FULL_FRAMES - performance.now();
    if (waitTime <= 0) this.#sendFullFrameRequest();
    else this.#fullFrameTimer = setTimeout(() => this.#sendFullFrameRequest(), waitTime);
  }

  #sendFullFrameRequest(): void {
    this.#fullFrameTimer = undefined;
    this.#lastFullFrameTime = performance.now();
    this.#session?.requestFullFrame();
  }

  #applyStatus(status: ConnectionStatus, preventSleep: boolean): void {
    const isActive = status.state === 'connected' || status.state === 'reconnecting';
    this.#mayKeepDisplayAwake = preventSleep && isActive;
    this.#updateSleepBlocker();
    this.#send(IPC_CHANNELS.status, status);
  }

  #updateSleepBlocker(): void {
    // Nobody looks at a picture that is not wanted, so the display may sleep.
    this.#sleepBlocker.update(this.#mayKeepDisplayAwake && this.#isPictureWanted);
  }

  #send(channel: string, value: unknown): void {
    if (!this.#window.isDestroyed()) this.#window.webContents.send(channel, value);
  }
}
