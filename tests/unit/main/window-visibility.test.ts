import { EventEmitter } from 'node:events';
import { type BrowserWindow, powerMonitor } from 'electron';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { watchWindowVisibility } from '../../../src/main/window-visibility.ts';

vi.mock('electron', async () => {
  const { EventEmitter } = await import('node:events');
  const powerMonitor = Object.assign(new EventEmitter(), {
    getSystemIdleState: vi.fn(() => 'active'),
  });
  return { powerMonitor };
});

const originalPlatform = process.platform;

function usePlatform(platform: NodeJS.Platform): void {
  Object.defineProperty(process, 'platform', { value: platform });
}

class FakeWindow extends EventEmitter {
  readonly #isVisible: boolean;
  isMinimizedNow: boolean;

  constructor(isVisible: boolean, isMinimized = false) {
    super();
    this.#isVisible = isVisible;
    this.isMinimizedNow = isMinimized;
  }

  isVisible(): boolean {
    return this.#isVisible;
  }

  isMinimized(): boolean {
    return this.isMinimizedNow;
  }
}

function watch(window: FakeWindow): boolean[] {
  const changes: boolean[] = [];
  watchWindowVisibility(window as unknown as BrowserWindow, (isVisible) => changes.push(isVisible));
  return changes;
}

beforeEach(() => {
  usePlatform('darwin');
});

afterEach(() => {
  usePlatform(originalPlatform);
  powerMonitor.removeAllListeners();
  vi.mocked(powerMonitor.getSystemIdleState).mockReturnValue('active');
});

describe('watchWindowVisibility', () => {
  it('reports the initial state at once', () => {
    expect(watch(new FakeWindow(true))).toEqual([true]);
    expect(watch(new FakeWindow(false))).toEqual([false]);
    expect(watch(new FakeWindow(true, true))).toEqual([false]);
    vi.mocked(powerMonitor.getSystemIdleState).mockReturnValue('locked');
    expect(watch(new FakeWindow(true))).toEqual([false]);
  });

  it('follows hide and show, and reports each change once', () => {
    const window = new FakeWindow(false);
    const changes = watch(window);
    window.emit('show');
    window.emit('show');
    window.emit('hide');
    expect(changes).toEqual([false, true, false]);
  });

  it('needs both show and restore for a window that is hidden and minimized', () => {
    const window = new FakeWindow(true);
    const changes = watch(window);
    window.isMinimizedNow = true;
    window.emit('minimize');
    window.emit('hide');
    window.emit('show');
    expect(changes).toEqual([true, false]);
    window.isMinimizedNow = false;
    window.emit('restore');
    expect(changes).toEqual([true, false, true]);
  });

  // On Windows, a full-screen window that was minimized comes back without a `restore` event.
  it.each(['enter-full-screen', 'leave-full-screen', 'maximize', 'unmaximize'])(
    'reads the minimized state again on %s',
    (event) => {
      const window = new FakeWindow(true);
      const changes = watch(window);
      window.isMinimizedNow = true;
      window.emit('minimize');
      window.isMinimizedNow = false;
      window.emit(event);
      expect(changes).toEqual([true, false, true]);
    },
  );

  it('counts a focused window as visible', () => {
    const window = new FakeWindow(true);
    const changes = watch(window);
    window.emit('hide');
    powerMonitor.emit('lock-screen');
    window.emit('focus');
    expect(changes).toEqual([true, false, true]);
  });

  it('follows the screen lock', () => {
    const window = new FakeWindow(true);
    const changes = watch(window);
    powerMonitor.emit('lock-screen');
    window.emit('hide');
    window.emit('show');
    powerMonitor.emit('unlock-screen');
    expect(changes).toEqual([true, false, true]);
  });

  it('ignores the screen lock on Linux, which cannot report the unlock', () => {
    usePlatform('linux');
    vi.mocked(powerMonitor.getSystemIdleState).mockReturnValue('locked');
    const window = new FakeWindow(true);
    const changes = watch(window);
    powerMonitor.emit('lock-screen');
    expect(changes).toEqual([true]);
    expect(powerMonitor.listenerCount('lock-screen')).toBe(0);
  });

  it('stops listening to the screen lock when the window closes', () => {
    const window = new FakeWindow(true);
    watch(window);
    window.emit('closed');
    expect(powerMonitor.listenerCount('lock-screen')).toBe(0);
    expect(powerMonitor.listenerCount('unlock-screen')).toBe(0);
  });
});
