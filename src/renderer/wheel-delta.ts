const WINDOWS_UNITS_PER_NOTCH = 120;

// WheelEvent.DOM_DELTA_* is not available outside a browser.
const LINE_MODE = 1;
const PAGE_MODE = 2;

// Chromium reports 100 pixels for one notch, and Windows scrolls 3 lines for one notch.
const PIXELS_PER_NOTCH = 100;
const LINES_PER_NOTCH = 3;

function amountPerNotch(deltaMode: number): number {
  if (deltaMode === LINE_MODE) return LINES_PER_NOTCH;
  if (deltaMode === PAGE_MODE) return 1;
  return PIXELS_PER_NOTCH;
}

/** Converts a browser wheel delta (positive is down) to Windows wheel units (positive is up). */
export function toWindowsWheelDelta(deltaY: number, deltaMode: number): number {
  return (-deltaY * WINDOWS_UNITS_PER_NOTCH) / amountPerNotch(deltaMode);
}
