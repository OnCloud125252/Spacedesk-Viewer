import type { GPUFeatureStatus } from 'electron';

// The values that chrome://gpu shows in green. `enabled_readback` copies each result back to the
// CPU, which is too slow for video, and all other values mean software or no drawing.
const HARDWARE_ACCELERATED = new Set([
  'enabled',
  'enabled_on',
  'enabled_force',
  'enabled_force_on',
]);

/** True when the GPU both draws the 2D canvas and composites the page. */
export function canDrawVideoFrames(
  status: Pick<GPUFeatureStatus, '2d_canvas' | 'gpu_compositing'>,
): boolean {
  return (
    HARDWARE_ACCELERATED.has(status['2d_canvas']) &&
    HARDWARE_ACCELERATED.has(status.gpu_compositing)
  );
}
