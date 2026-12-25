import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Size } from '../src/shared/session-types.ts';
import { createTilePacket } from '../tests/support/server-packets.ts';
import type { Frame } from './replay-driver.ts';

const BAND_COUNT = 4;
const FRAME_COUNT = 16;
const CACHE = join(tmpdir(), 'viewer-benchmark-frames');

/** Encodes each region of each frame once, like the driver does: baseline 4:2:0 at quality 70. */
function encodeRegion(name: string, source: string[], screen: Size, crop: string): Buffer[] {
  const directory = join(
    CACHE,
    `${name}-${screen.width}x${screen.height}-${crop.replaceAll(':', '_')}`,
  );
  if (!existsSync(directory)) {
    mkdirSync(CACHE, { recursive: true });
    // A failed encoding must not leave an incomplete directory for the next run.
    const incomplete = mkdtempSync(join(CACHE, 'incomplete-'));
    execFileSync('ffmpeg', [
      '-loglevel',
      'error',
      ...source,
      '-frames:v',
      String(FRAME_COUNT),
      '-vf',
      `scale=${screen.width}:${screen.height},crop=${crop}`,
      '-pix_fmt',
      'yuvj420p',
      '-q:v',
      '5',
      join(incomplete, '%03d.jpg'),
    ]);
    renameSync(incomplete, directory);
  }
  return readdirSync(directory)
    .sort()
    .map((file) => readFileSync(join(directory, file)));
}

function createFrames(
  name: string,
  source: string[],
  screen: Size,
  region: { left: number; top: number; width: number; height: number },
): Frame[] {
  const bandHeight = region.height / BAND_COUNT;
  const bands = Array.from({ length: BAND_COUNT }, (_, band) => {
    const top = region.top + band * bandHeight;
    const crop = `${region.width}:${bandHeight}:${region.left}:${top}`;
    return encodeRegion(name, source, screen, crop).map((jpeg) =>
      createTilePacket({
        screen,
        left: region.left,
        top,
        right: region.left + region.width,
        bottom: top + bandHeight,
        jpeg,
      }),
    );
  });
  return Array.from({ length: FRAME_COUNT }, (_, index) =>
    Buffer.concat(bands.map((packets) => packets[index] as Buffer)),
  );
}

/** Detailed content that changes everywhere, such as a video. */
export function createVideo(screen: Size): Frame[] {
  const source = ['-f', 'lavfi', '-i', `mandelbrot=size=1920x1080:rate=8:start_scale=0.6`];
  return createFrames('video', source, screen, { left: 0, top: 0, ...screen });
}

/** A small region that changes, such as typing or a moving pointer. */
export function createSmallChanges(screen: Size): Frame[] {
  const source = ['-f', 'lavfi', '-i', 'testsrc2=size=1920x1080:rate=8'];
  return createFrames('small', source, screen, { left: 320, top: 320, width: 256, height: 128 });
}

/** The driver often repeats a frame that did not change. */
export function createRepeats(screen: Size): Frame[] {
  const [first] = createVideo(screen);
  return first ? [first] : [];
}
