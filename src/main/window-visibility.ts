import { type BrowserWindow, powerMonitor } from 'electron';

// Only the lock state is of interest, and it does not depend on the idle time.
const IDLE_THRESHOLD_SECONDS = 1;

/**
 * Calls `onChange` at once, and then whenever it changes whether somebody can see the window. On
 * macOS, Electron also emits `hide` and `show` when other windows cover the window completely.
 */
export function watchWindowVisibility(
  window: BrowserWindow,
  onChange: (isVisible: boolean) => void,
): void {
  // A window can be minimized and hidden at the same time, so each state is kept on its own.
  let isShown = window.isVisible();
  let isMinimized = window.isMinimized();
  let isScreenLocked = powerMonitor.getSystemIdleState(IDLE_THRESHOLD_SECONDS) === 'locked';
  let isVisible: boolean | undefined;
  const update = () => {
    const isVisibleNow = isShown && !isMinimized && !isScreenLocked;
    if (isVisibleNow === isVisible) return;
    isVisible = isVisibleNow;
    onChange(isVisibleNow);
  };
  const lockScreen = () => {
    isScreenLocked = true;
    update();
  };
  const unlockScreen = () => {
    isScreenLocked = false;
    update();
  };

  window.on('show', () => {
    isShown = true;
    update();
  });
  window.on('hide', () => {
    isShown = false;
    update();
  });
  window.on('minimize', () => {
    isMinimized = true;
    update();
  });
  window.on('restore', () => {
    isMinimized = false;
    update();
  });
  powerMonitor.on('lock-screen', lockScreen);
  powerMonitor.on('unlock-screen', unlockScreen);
  window.once('closed', () => {
    powerMonitor.off('lock-screen', lockScreen);
    powerMonitor.off('unlock-screen', unlockScreen);
  });
  update();
}
