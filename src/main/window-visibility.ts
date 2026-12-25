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
  // Electron reports the lock only on these platforms. Elsewhere a lock would never end.
  const canReportScreenLock = process.platform === 'darwin' || process.platform === 'win32';
  // isVisible() stays true when macOS emits `hide` for a covered window, so the events decide.
  let isShown = window.isVisible();
  let isScreenLocked =
    canReportScreenLock && powerMonitor.getSystemIdleState(IDLE_THRESHOLD_SECONDS) === 'locked';
  let isVisible: boolean | undefined;
  const update = () => {
    const isVisibleNow = isShown && !window.isMinimized() && !isScreenLocked;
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
  // Somebody who gives the window the focus can see it, whatever an event may have missed.
  window.on('focus', () => {
    isShown = true;
    isScreenLocked = false;
    update();
  });
  // On Windows, a minimized full-screen window comes back with `enter-full-screen`, not `restore`,
  // so each change of the window state reads the minimized state again.
  window.on('minimize', update);
  window.on('restore', update);
  window.on('maximize', update);
  window.on('unmaximize', update);
  window.on('enter-full-screen', update);
  window.on('leave-full-screen', update);
  if (canReportScreenLock) {
    powerMonitor.on('lock-screen', lockScreen);
    powerMonitor.on('unlock-screen', unlockScreen);
    window.once('closed', () => {
      powerMonitor.off('lock-screen', lockScreen);
      powerMonitor.off('unlock-screen', unlockScreen);
    });
  }
  update();
}
