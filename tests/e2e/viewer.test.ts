import { type ElectronApplication, expect, type Page, test } from '@playwright/test';
import { DRIVER_PORT } from '../../src/main/protocol/constants.ts';
import { fitToDriverLimits } from '../../src/main/requested-resolution.ts';
import { MockDriver, type MockDriverOptions } from '../support/mock-driver.ts';
import type { Color } from '../support/two-color-jpeg.ts';
import {
  connect,
  createProfile,
  launchViewer,
  readPixel,
  readQuarterColors,
} from './launch-viewer.ts';
import { createQuarterFrame, type QuarterColors } from './quarter-frame.ts';

const HOST = '127.0.0.1';
const RED: Color = [255, 0, 0];
const LIME: Color = [0, 255, 0];
const BLUE: Color = [0, 0, 255];
const WHITE: Color = [255, 255, 255];
/** The quarters of the picture that the mock driver sends by default. */
const TEST_PATTERN: QuarterColors = [RED, LIME, BLUE, WHITE];

function roundColors(colors: QuarterColors): number[][] {
  return colors.map((color) => color.map((channel) => Math.round(channel / 255)));
}

let driver: MockDriver;
let profile: string;
let application: ElectronApplication;
let page: Page;

test.beforeEach(async () => {
  driver = new MockDriver({ port: DRIVER_PORT });
  await driver.start();
  profile = await createProfile();
  ({ application, page } = await launchViewer(profile));
});

test.afterEach(async () => {
  await application.close();
  await driver.stop();
});

async function replaceDriver(options: MockDriverOptions): Promise<void> {
  await driver.stop();
  driver = new MockDriver({ port: DRIVER_PORT, ...options });
  await driver.start();
}

function setWindowShown(isShown: boolean): Promise<void> {
  return application.evaluate(({ BrowserWindow }, shown) => {
    const window = BrowserWindow.getAllWindows()[0];
    // A window that takes the focus would disturb whoever uses the computer during the tests.
    if (shown) window?.showInactive();
    else window?.hide();
  }, isShown);
}

function expectState(state: string): Promise<void> {
  return expect(page.locator('body')).toHaveAttribute('data-state', state, { timeout: 15_000 });
}

async function useCustomResolution(width: number, height: number): Promise<void> {
  await page.getByTestId('setting-resolutionMode').getByLabel('Custom').check();
  await page.getByTestId('setting-customWidth').fill(String(width));
  await page.getByTestId('setting-customHeight').fill(String(height));
  await page.getByTestId('setting-customHeight').blur();
}

async function connectToDriver(): Promise<void> {
  await connect(page, HOST);
  await expectState('connected');
  await expect.poll(() => readPixel(page, 0.25, 0.25)).not.toEqual([0, 0, 0]);
}

async function openToolbar(): Promise<void> {
  await page.mouse.move(500, 300);
  await page.mouse.move(500, 4);
  await expect(page.getByTestId('toolbar')).toHaveAttribute('data-open', '');
}

function isPointerLocked(): Promise<boolean> {
  return page.evaluate(() => document.pointerLockElement !== null);
}

function isSleepBlocked(): Promise<boolean> {
  return application.evaluate(({ powerSaveBlocker }) =>
    Array.from({ length: 10 }, (_, id) => powerSaveBlocker.isStarted(id)).includes(true),
  );
}

test('shows the remote screen in the requested format and keeps the frames coming', async () => {
  await useCustomResolution(1500, 1000);
  await page.getByTestId('setting-frameRate').getByLabel('30 fps').check();
  await connectToDriver();

  expect(driver.receivedOfType('identification')).toMatchObject([
    { resolution: { width: 1500, height: 1000 }, quality: 70, frameRate: 30 },
  ]);
  expect(await readQuarterColors(page)).toEqual(roundColors(TEST_PATTERN));

  const framesBefore = driver.framesSent;
  await expect.poll(() => driver.framesSent).toBeGreaterThan(framesBefore + 30);
  expect(driver.framesSent - driver.ackCount).toBeLessThanOrEqual(1);
});

test('keeps updating the picture after many identical frames', async () => {
  const identicalFrameCount = 60;
  const screen = { width: 1280, height: 720 };
  const changedPicture: QuarterColors = [WHITE, BLUE, LIME, RED];
  const identicalFrame = createQuarterFrame(screen, TEST_PATTERN);
  await replaceDriver({
    frames: [
      ...Array.from({ length: identicalFrameCount }, () => identicalFrame),
      createQuarterFrame(screen, changedPicture),
    ],
  });
  await useCustomResolution(screen.width, screen.height);
  await connectToDriver();

  await expect.poll(() => driver.framesSent).toBeGreaterThan(identicalFrameCount + 10);
  expect(await readQuarterColors(page)).toEqual(roundColors(changedPicture));
  expect(driver.framesSent - driver.ackCount).toBeLessThanOrEqual(1);
});

test('stops the frames while the window is hidden and resumes with a correct picture', async () => {
  await connectToDriver();
  await setWindowShown(false);
  // A frame can still be on its way when the window hides.
  await page.waitForTimeout(300);
  const framesWhileHidden = driver.framesSent;
  await page.waitForTimeout(1_500);
  // The main process may let one frame through, so that the driver keeps the connection.
  expect(driver.framesSent).toBeLessThanOrEqual(framesWhileHidden + 1);

  await setWindowShown(true);
  await expect.poll(() => driver.framesSent).toBeGreaterThan(framesWhileHidden + 30);
  expect(await readQuarterColors(page)).toEqual(roundColors(TEST_PATTERN));
});

function findGpuProcess(): Promise<number | undefined> {
  return application.evaluate(
    ({ app }) => app.getAppMetrics().find(({ type }) => type === 'GPU')?.pid,
  );
}

// The mock driver repeats one identical frame, so only a full frame or repeats that are drawn again
// can bring the picture back. Without a GPU, the canvas lives in the renderer and stays intact.
test('brings the picture back after a loss of the GPU process', async () => {
  await connectToDriver();
  expect(await readQuarterColors(page)).toEqual(roundColors(TEST_PATTERN));
  const gpuProcess = await findGpuProcess();
  if (gpuProcess === undefined) throw new Error('The app has no GPU process');
  await application.evaluate((_electron, pid) => process.kill(pid, 'SIGKILL'), gpuProcess);
  const lossTime = Date.now();
  const hasNewGpuProcess = async () => {
    const pid = await findGpuProcess();
    return pid !== undefined && pid !== gpuProcess;
  };
  await expect.poll(hasNewGpuProcess, { timeout: 15_000 }).toBe(true);
  // The renderer notices the lost canvas a moment after the new GPU process starts.
  await page.waitForTimeout(2_000);

  await expect
    .poll(() => readQuarterColors(page), { timeout: Math.max(1, lossTime + 20_000 - Date.now()) })
    .toEqual(roundColors(TEST_PATTERN));
  const acknowledgements = driver.ackCount;
  await expect.poll(() => driver.ackCount).toBeGreaterThan(acknowledgements + 10);
});

test('requests the physical size of the display by default', async () => {
  await connectToDriver();
  const { size, scaleFactor } = await application.evaluate(({ screen }) => {
    const display = screen.getPrimaryDisplay();
    return { size: display.size, scaleFactor: display.scaleFactor };
  });
  const [identification] = driver.receivedOfType('identification');
  expect(identification?.resolution).toEqual(
    fitToDriverLimits({ width: size.width * scaleFactor, height: size.height * scaleFactor }),
  );
});

test('disconnects cleanly and can connect again', async () => {
  await connectToDriver();
  await openToolbar();
  await page.getByTestId('disconnect-button').click();
  await expectState('idle');
  await expect.poll(() => driver.receivedOfType('disconnect').length).toBe(1);

  await connectToDriver();
  const framesBefore = driver.framesSent;
  await expect.poll(() => driver.framesSent).toBeGreaterThan(framesBefore + 10);
  const [first, second] = driver.receivedOfType('identification');
  expect(second?.clientId).toBe(first?.clientId);
});

test('switches the native window to full screen and back', async () => {
  const isFullScreen = () =>
    application.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.isFullScreen());
  await connectToDriver();
  await openToolbar();
  await page.getByTestId('fullscreen-button').click();
  await expect.poll(isFullScreen, { timeout: 10_000 }).toBe(true);
  await expect(page.getByTestId('fullscreen-button')).toHaveAttribute('data-fullscreen', '');
  await page.keyboard.press('F11');
  await expect.poll(isFullScreen, { timeout: 10_000 }).toBe(false);
});

test('enters full screen on connect when the setting is on', async () => {
  await page.getByTestId('setting-fullscreenOnConnect').check();
  await connectToDriver();
  await expect
    .poll(
      () =>
        application.evaluate(({ BrowserWindow }) =>
          BrowserWindow.getAllWindows()[0]?.isFullScreen(),
        ),
      { timeout: 10_000 },
    )
    .toBe(true);
});

test('sends the captured mouse and keyboard, and nothing after release', async () => {
  await connectToDriver();
  await page.getByTestId('screen-canvas').click();
  await expect.poll(isPointerLocked).toBe(true);
  expect(driver.receivedOfType('mouse')).toEqual([]);

  await page.mouse.move(540, 380);
  await page.mouse.move(560, 390);
  await page.mouse.down();
  await page.mouse.up();
  await page.mouse.down({ button: 'right' });
  await page.mouse.up({ button: 'right' });
  await page.mouse.wheel(0, -100);
  await expect
    .poll(() =>
      driver
        .receivedOfType('mouse')
        .map(({ flags }) => flags)
        .filter((flags) => flags !== 1),
    )
    .toEqual([0x2, 0x4, 0x8, 0x10, 0x800]);
  const moves = driver.receivedOfType('mouse').filter(({ flags }) => flags === 1);
  expect(moves.reduce((sum, { deltaX }) => sum + deltaX, 0)).toBeGreaterThan(0);
  expect(driver.receivedOfType('mouse').at(-1)?.wheelDelta).toBeGreaterThan(0);

  await page.keyboard.press('KeyA');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.down('ShiftLeft');
  await expect
    .poll(() =>
      driver.receivedOfType('keyboard').map(({ scanCode, flags }) => `${scanCode}/${flags}`),
    )
    .toEqual(['30/8', '30/10', '75/9', '75/11', '42/8']);

  await page.keyboard.press('Escape');
  await expect.poll(isPointerLocked).toBe(false);
  await expect
    .poll(() => driver.receivedOfType('keyboard').at(-1))
    .toMatchObject({ scanCode: 42, flags: 10 });
  const inputCount = driver.receivedOfType('mouse').length;
  await page.mouse.move(300, 300);
  await page.keyboard.press('KeyB');
  await page.waitForTimeout(200);
  expect(driver.receivedOfType('mouse')).toHaveLength(inputCount);
  expect(driver.receivedOfType('keyboard')).toHaveLength(6);
});

test('sends no input when input is off', async () => {
  await page.getByTestId('setting-inputEnabled').uncheck();
  await connectToDriver();
  await page.getByTestId('screen-canvas').click();
  await page.mouse.move(400, 400);
  await page.keyboard.press('KeyA');
  await page.waitForTimeout(300);
  expect(await isPointerLocked()).toBe(false);
  expect(driver.receivedOfType('mouse')).toEqual([]);
  expect(driver.receivedOfType('keyboard')).toEqual([]);
});

test('sends absolute positions in touchscreen mode', async () => {
  await useCustomResolution(1280, 720);
  await page.getByTestId('setting-touchMode').getByLabel('Touchscreen').check();
  await connectToDriver();
  const box = await page.getByTestId('screen-canvas').boundingBox();
  if (!box) throw new Error('The canvas has no size');
  const at = (x: number, y: number) => ({ x: box.x + box.width * x, y: box.y + box.height * y });
  const devtools = await page.context().newCDPSession(page);
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', points: object[]) =>
    devtools.send('Input.dispatchTouchEvent', { type, touchPoints: points as never });
  await touch('touchStart', [at(0.25, 0.25)]);
  await touch('touchMove', [at(0.5, 0.5)]);
  await touch('touchEnd', []);

  await expect.poll(() => driver.receivedOfType('touch').at(-1)?.flags).toBe(5);
  const touches = driver.receivedOfType('touch');
  expect(touches[0]).toMatchObject({ flags: 3, screen: { width: 1280, height: 720 } });
  expect(Math.abs((touches[0]?.x ?? 0) - 320)).toBeLessThanOrEqual(2);
  expect(Math.abs((touches[0]?.y ?? 0) - 180)).toBeLessThanOrEqual(2);
  expect(Math.abs((touches.at(-1)?.x ?? 0) - 640)).toBeLessThanOrEqual(2);
});

test('turns a touchpad tap into a click and a drag into movement', async () => {
  await connectToDriver();
  const devtools = await page.context().newCDPSession(page);
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', x?: number) =>
    devtools.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: x === undefined ? [] : [{ x, y: 350 }],
    });
  await touch('touchStart', 400);
  await touch('touchEnd');
  const flags = () => driver.receivedOfType('mouse').map((packet) => packet.flags);
  await expect.poll(flags).toEqual([0x2, 0x4]);

  await touch('touchStart', 400);
  await touch('touchMove', 440);
  await touch('touchMove', 500);
  await touch('touchEnd');
  await expect.poll(flags).toContain(0x1);
  expect(driver.receivedOfType('touch')).toEqual([]);
});

test('connects again while connected and keeps the frames coming', async () => {
  await connectToDriver();
  await page.evaluate((host) => window.viewer.connect(host), HOST);
  await expect.poll(() => driver.connectionCount).toBe(2);
  await expectState('connected');
  const framesBefore = driver.framesSent;
  await expect.poll(() => driver.framesSent).toBeGreaterThan(framesBefore + 30);
  expect(driver.receivedOfType('disconnect')).toHaveLength(1);
});

test('recovers from a crash of the page', async () => {
  await connectToDriver();
  await application.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0]?.webContents.forcefullyCrashRenderer(),
  );
  await expect.poll(() => driver.receivedOfType('disconnect').length).toBe(1);
  await expect
    .poll(
      () =>
        application.evaluate(({ BrowserWindow }) =>
          BrowserWindow.getAllWindows()[0]?.webContents.executeJavaScript(
            "document.querySelector('[data-testid=start-screen]')?.hidden === false",
          ),
        ),
      { timeout: 15_000 },
    )
    .toBe(true);
});

test('releases a held mouse button after a reconnect', async () => {
  await connectToDriver();
  await page.getByTestId('screen-canvas').click();
  await expect.poll(isPointerLocked).toBe(true);
  await page.mouse.down();
  await expect.poll(() => driver.receivedOfType('mouse').at(-1)?.flags).toBe(0x2);
  driver.dropConnections();
  await expect.poll(() => driver.connectionCount, { timeout: 15_000 }).toBe(2);
  await expect.poll(() => driver.receivedOfType('mouse').at(-1)?.flags).toBe(0x4);
});

test('reconnects after the connection drops and shows new frames', async () => {
  await connectToDriver();
  driver.dropConnections();
  await expectState('reconnecting');
  await expect(page.getByTestId('status')).toContainText('1 of 5');
  await expectState('connected');
  expect(driver.connectionCount).toBe(2);
  const framesBefore = driver.framesSent;
  await expect.poll(() => driver.framesSent).toBeGreaterThan(framesBefore + 10);
});

test('stops when a lost connection may not reconnect', async () => {
  await page.getByTestId('setting-autoReconnect').uncheck();
  await connectToDriver();
  driver.dropConnections();
  await expectState('failed');
  await page.getByTestId('retry-button').click();
  await expectState('connected');
});

test('explains a refused connection and returns to the start', async () => {
  await driver.stop();
  await connect(page, HOST);
  await expectState('failed');
  await expect(page.getByTestId('status')).toContainText(HOST);
  await page.getByTestId('back-button').click();
  await expect(page.getByTestId('start-screen')).toBeVisible();
});

test('keeps the computer awake only during a session', async () => {
  expect(await isSleepBlocked()).toBe(false);
  await connectToDriver();
  expect(await isSleepBlocked()).toBe(true);
  await openToolbar();
  await page.getByTestId('disconnect-button').click();
  await expectState('idle');
  expect(await isSleepBlocked()).toBe(false);

  await page.getByTestId('setting-preventSleep').uncheck();
  await connectToDriver();
  expect(await isSleepBlocked()).toBe(false);
});

test('remembers the settings after a restart', async () => {
  await useCustomResolution(1600, 900);
  await page.getByTestId('setting-quality').fill('40');
  await page.getByTestId('setting-autoReconnect').uncheck();
  await connectToDriver();
  await application.close();

  ({ application, page } = await launchViewer(profile));
  await expect(page.getByTestId('host-input')).toHaveValue(HOST);
  await expect(page.getByTestId('setting-customWidth')).toHaveValue('1600');
  await expect(page.getByTestId('setting-quality')).toHaveValue('40');
  await expect(page.getByTestId('setting-autoReconnect')).not.toBeChecked();
  await connectToDriver();
  expect(driver.receivedOfType('identification').at(-1)).toMatchObject({
    resolution: { width: 1600, height: 900 },
    quality: 40,
  });
});
