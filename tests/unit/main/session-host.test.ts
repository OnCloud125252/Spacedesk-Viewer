import { EventEmitter } from 'node:events';
import { type BrowserWindow, powerSaveBlocker } from 'electron';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SessionHost } from '../../../src/main/session-host.ts';
import type { SettingsStore } from '../../../src/main/settings-store.ts';
import { DEFAULT_SETTINGS } from '../../../src/shared/settings.ts';
import { IPC_CHANNELS } from '../../../src/shared/viewer-api.ts';

const { sessions } = vi.hoisted(() => ({ sessions: [] as FakeSession[] }));

vi.mock('electron', async () => {
  const { EventEmitter } = await import('node:events');
  return {
    screen: { getDisplayMatching: () => ({ size: { width: 800, height: 600 }, scaleFactor: 1 }) },
    powerSaveBlocker: { start: vi.fn(() => 1), stop: vi.fn() },
    powerMonitor: Object.assign(new EventEmitter(), { getSystemIdleState: () => 'active' }),
  };
});

vi.mock('../../../src/main/viewer-session.ts', async () => {
  const { EventEmitter } = await import('node:events');
  class ViewerSession extends EventEmitter {
    connect = vi.fn();
    disconnect = vi.fn();
    acknowledgeTiles = vi.fn();
    setPictureWanted = vi.fn();
    forgetDrawnTiles = vi.fn();
    requestFullFrame = vi.fn();

    constructor() {
      super();
      sessions.push(this as unknown as FakeSession);
    }
  }
  return { ViewerSession };
});

interface FakeSession extends EventEmitter {
  connect: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
  acknowledgeTiles: ReturnType<typeof vi.fn>;
  setPictureWanted: ReturnType<typeof vi.fn>;
  forgetDrawnTiles: ReturnType<typeof vi.fn>;
  requestFullFrame: ReturnType<typeof vi.fn>;
}

class FakeWindow extends EventEmitter {
  readonly webContents = { send: vi.fn() };
  isVisible = () => true;
  isMinimized = () => false;
  isDestroyed = () => false;
  getBounds = () => ({ x: 0, y: 0, width: 800, height: 600 });
  setFullScreen = vi.fn();
}

const store = {
  clientId: '01234567-89ab-cdef-0123-456789abcdef',
  settings: DEFAULT_SETTINGS,
} as SettingsStore;

function createHost() {
  const window = new FakeWindow();
  const host = new SessionHost(window as unknown as BrowserWindow, store);
  return { window, host };
}

function connect(host: SessionHost): FakeSession {
  host.connect('127.0.0.1');
  return sessions.at(-1) as FakeSession;
}

const CONNECTED = { state: 'connected', host: '127.0.0.1' };

beforeEach(() => {
  sessions.length = 0;
});

afterEach(() => {
  vi.clearAllMocks();
});

describe('SessionHost', () => {
  it('sends each batch, and answers it to the session that emitted it', () => {
    const { window, host } = createHost();
    const first = connect(host);
    first.emit('tiles', [{}, {}, {}]);
    const second = connect(host);
    second.emit('tiles', [{}, {}]);
    expect(first.disconnect).toHaveBeenCalled();
    expect(window.webContents.send).toHaveBeenCalledWith(IPC_CHANNELS.tiles, [{}, {}]);

    host.tilesDone(true);
    host.tilesDone(false);
    host.tilesDone(true);
    expect(first.acknowledgeTiles.mock.calls).toEqual([[3, true]]);
    expect(second.acknowledgeTiles.mock.calls).toEqual([[2, false]]);
  });

  it('forgets unanswered batches after a renderer loss', () => {
    const { host } = createHost();
    const session = connect(host);
    session.emit('tiles', [{}]);
    host.resetAfterRendererLoss();
    host.tilesDone(true);
    expect(session.acknowledgeTiles).not.toHaveBeenCalled();
  });

  it('wants the picture only while the window can be seen, and lets the display sleep', () => {
    const { window, host } = createHost();
    const session = connect(host);
    expect(session.setPictureWanted).toHaveBeenLastCalledWith(true);
    session.emit('status', CONNECTED);
    expect(powerSaveBlocker.start).toHaveBeenCalledTimes(1);

    window.emit('hide');
    expect(session.setPictureWanted).toHaveBeenLastCalledWith(false);
    expect(powerSaveBlocker.stop).toHaveBeenCalledTimes(1);
    const hiddenSession = connect(host);
    expect(hiddenSession.setPictureWanted).toHaveBeenLastCalledWith(false);
    hiddenSession.emit('status', CONNECTED);
    expect(powerSaveBlocker.start).toHaveBeenCalledTimes(1);

    window.emit('show');
    expect(hiddenSession.setPictureWanted).toHaveBeenLastCalledWith(true);
    expect(powerSaveBlocker.start).toHaveBeenCalledTimes(2);
  });

  describe('full frame requests', () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it('forgets the drawn tiles and requests a full frame at once', () => {
      const { host } = createHost();
      const session = connect(host);
      host.requestFullFrame();
      expect(session.forgetDrawnTiles).toHaveBeenCalledTimes(1);
      expect(session.requestFullFrame).toHaveBeenCalledTimes(1);
    });

    it('carries out a request inside the protected time when that time is over', () => {
      const { host } = createHost();
      const session = connect(host);
      host.requestFullFrame();
      vi.advanceTimersByTime(4_000);
      host.requestFullFrame();
      host.requestFullFrame();
      expect(session.forgetDrawnTiles).toHaveBeenCalledTimes(3);
      expect(session.requestFullFrame).toHaveBeenCalledTimes(1);

      vi.advanceTimersByTime(5_999);
      expect(session.requestFullFrame).toHaveBeenCalledTimes(1);
      vi.advanceTimersByTime(1);
      expect(session.requestFullFrame).toHaveBeenCalledTimes(2);
      vi.advanceTimersByTime(60_000);
      expect(session.requestFullFrame).toHaveBeenCalledTimes(2);
    });

    it('drops a waiting request when the session ends', () => {
      const { host } = createHost();
      const session = connect(host);
      host.requestFullFrame();
      host.requestFullFrame();
      host.disconnect();
      vi.advanceTimersByTime(60_000);
      expect(session.requestFullFrame).toHaveBeenCalledTimes(1);
      expect(vi.getTimerCount()).toBe(0);
    });

    it('does nothing without a session', () => {
      const { host } = createHost();
      host.requestFullFrame();
      expect(vi.getTimerCount()).toBe(0);
      const session = connect(host);
      host.requestFullFrame();
      expect(session.requestFullFrame).toHaveBeenCalledTimes(1);
    });
  });
});
