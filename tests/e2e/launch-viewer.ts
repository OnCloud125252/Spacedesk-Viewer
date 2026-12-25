import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron, type ElectronApplication, type Page } from '@playwright/test';

export interface RunningViewer {
  application: ElectronApplication;
  page: Page;
}

export function createProfile(): Promise<string> {
  return mkdtemp(join(tmpdir(), 'viewer-profile-'));
}

export async function launchViewer(profile: string): Promise<RunningViewer> {
  const application = await _electron.launch({ args: ['.', `--user-data-dir=${profile}`] });
  const page = await application.firstWindow();
  await page.getByTestId('host-input').waitFor();
  return { application, page };
}

export async function connect(page: Page, host: string): Promise<void> {
  await page.getByTestId('host-input').fill(host);
  await page.getByTestId('connect-button').click();
}

/** Reads the center of each screen quarter, rounded to 0 or 1 for each channel. */
export function readQuarterColors(page: Page): Promise<number[][]> {
  const centers = [
    [0.25, 0.25],
    [0.75, 0.25],
    [0.25, 0.75],
    [0.75, 0.75],
  ] as const;
  return Promise.all(
    centers.map(async ([x, y]) =>
      (await readPixel(page, x, y)).map((channel) => Math.round(channel / 255)),
    ),
  );
}

/** Reads one canvas pixel. The position is relative: 0 is left or top, 1 is right or bottom. */
export function readPixel(page: Page, x: number, y: number): Promise<number[]> {
  return page.getByTestId('screen-canvas').evaluate(
    (element, position) => {
      const canvas = element as HTMLCanvasElement;
      const context = canvas.getContext('2d') as CanvasRenderingContext2D;
      const left = Math.floor(canvas.width * position.x);
      const top = Math.floor(canvas.height * position.y);
      return [...context.getImageData(left, top, 1, 1).data.slice(0, 3)];
    },
    { x, y },
  );
}
