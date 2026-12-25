import type { Size } from '../shared/session-types';
import { MAX_HEIGHT, MAX_WIDTH, type ViewerSettings } from '../shared/settings';

function roundToEven(value: number): number {
  return Math.round(value / 2) * 2;
}

// JPEG chroma subsampling works on pixel pairs, so odd sizes would leave a soft edge.
export function fitToDriverLimits(size: Size): Size {
  const scale = Math.min(1, MAX_WIDTH / size.width, MAX_HEIGHT / size.height);
  return { width: roundToEven(size.width * scale), height: roundToEven(size.height * scale) };
}

export function chooseResolution(
  settings: Pick<ViewerSettings, 'resolutionMode' | 'customWidth' | 'customHeight'>,
  display: { size: Size; scaleFactor: number },
): Size {
  if (settings.resolutionMode === 'custom') {
    return fitToDriverLimits({ width: settings.customWidth, height: settings.customHeight });
  }
  return fitToDriverLimits({
    width: display.size.width * display.scaleFactor,
    height: display.size.height * display.scaleFactor,
  });
}
