import { type ChildProcess, spawn } from 'node:child_process';
import { once } from 'node:events';
import { type Browser, chromium, expect, type Page, test } from '@playwright/test';
import { DRIVER_PORT } from '../../src/main/protocol/constants.ts';
import { connect, createProfile, readQuarterColors } from '../e2e/launch-viewer.ts';
import { MockDriver } from '../support/mock-driver.ts';

const DEBUGGING_PORT = 9333;

let driver: MockDriver;
let application: ChildProcess;
let browser: Browser | undefined;

test.beforeEach(async () => {
  const executable = process.env.VIEWER_EXECUTABLE;
  if (!executable) throw new Error('Set VIEWER_EXECUTABLE to the installed app');
  driver = new MockDriver({ port: DRIVER_PORT });
  await driver.start();
  // The fuses of the packaged app block the Node inspector, which Playwright needs to start it.
  application = spawn(
    executable,
    [`--user-data-dir=${await createProfile()}`, `--remote-debugging-port=${DEBUGGING_PORT}`],
    { stdio: 'inherit' },
  );
});

test.afterEach(async () => {
  await browser?.close();
  browser = undefined;
  if (application.exitCode === null && application.kill()) await once(application, 'exit');
  await driver.stop();
});

test('the installed app connects and shows the picture', async () => {
  await expect(async () => {
    browser ??= await chromium.connectOverCDP(`http://127.0.0.1:${DEBUGGING_PORT}`);
    // The debugging port opens before the app creates its window.
    expect(browser.contexts()[0]?.pages()).toHaveLength(1);
  }).toPass({ timeout: 45_000 });
  const page = browser?.contexts()[0]?.pages()[0] as Page;

  await connect(page, '127.0.0.1');
  await expect(page.locator('body')).toHaveAttribute('data-state', 'connected');
  await expect
    .poll(() => readQuarterColors(page))
    .toEqual([
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
      [1, 1, 1],
    ]);
});
