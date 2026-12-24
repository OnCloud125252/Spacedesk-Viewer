import { describe, expect, it } from 'vitest';
import { canDrawVideoFrames } from '../../../src/main/video-frame-support.ts';

describe('canDrawVideoFrames', () => {
  it.each(['enabled', 'enabled_on', 'enabled_force', 'enabled_force_on'])(
    'accepts %s for both features',
    (status) => {
      expect(canDrawVideoFrames({ '2d_canvas': status, gpu_compositing: status })).toBe(true);
    },
  );

  it.each([
    'enabled_readback',
    'disabled_software',
    'disabled_off',
    'disabled_off_ok',
    'unavailable_software',
    'unavailable_off',
    'unavailable_off_ok',
    'unknown',
  ])('rejects %s for either feature', (status) => {
    expect(canDrawVideoFrames({ '2d_canvas': status, gpu_compositing: 'enabled' })).toBe(false);
    expect(canDrawVideoFrames({ '2d_canvas': 'enabled', gpu_compositing: status })).toBe(false);
  });
});
