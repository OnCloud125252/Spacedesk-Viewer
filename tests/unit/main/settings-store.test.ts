import { mkdtemp, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SettingsStore } from '../../../src/main/settings-store';
import { DEFAULT_SETTINGS } from '../../../src/shared/settings';

describe('SettingsStore', () => {
  let directory: string;
  let filePath: string;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'viewer-settings-'));
    filePath = join(directory, 'nested', 'settings.json');
  });

  /** `open` writes in the background. */
  async function waitForFile(): Promise<void> {
    await vi.waitFor(() => stat(filePath), { timeout: 2_000, interval: 2 });
  }

  it('starts with the defaults and keeps the client ID across restarts', async () => {
    const first = await SettingsStore.open(filePath);
    await waitForFile();
    const second = await SettingsStore.open(filePath);
    expect(first.settings).toEqual(DEFAULT_SETTINGS);
    expect(second.clientId).toBe(first.clientId);
  });

  it('does not write a file that has not changed', async () => {
    await SettingsStore.open(filePath);
    await waitForFile();
    const before = await stat(filePath);
    await SettingsStore.open(filePath);
    await sleep(50);
    // Each write replaces the file, which gives it a new inode.
    expect((await stat(filePath)).ino).toBe(before.ino);
  });

  it('corrects a file that differs from the normalized settings', async () => {
    const correctablePath = join(directory, 'settings.json');
    await writeFile(correctablePath, '{"settings":{"quality":900}}');
    const store = await SettingsStore.open(correctablePath);
    await vi.waitFor(async () =>
      expect(JSON.parse(await readFile(correctablePath, 'utf8'))).toEqual({
        clientId: store.clientId,
        settings: { ...DEFAULT_SETTINGS, quality: 100 },
      }),
    );
  });

  it('normalizes and persists saved settings', async () => {
    const store = await SettingsStore.open(filePath);
    const saved = await store.save({ host: ' 10.0.0.2 ', quality: 900, frameRate: 30, extra: 1 });
    expect(saved).toEqual({ ...DEFAULT_SETTINGS, host: '10.0.0.2', quality: 100, frameRate: 30 });
    expect((await SettingsStore.open(filePath)).settings).toEqual(saved);
  });

  it.each(['not json', 'null', '[]', '{"clientId":"x","settings":7}'])(
    'recovers from the damaged file %s',
    async (text) => {
      const damagedPath = join(directory, 'settings.json');
      await writeFile(damagedPath, text);
      const store = await SettingsStore.open(damagedPath);
      expect(store.settings).toEqual(DEFAULT_SETTINGS);
      expect(store.clientId).toMatch(/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
    },
  );

  it('keeps the last of many overlapping saves', async () => {
    const store = await SettingsStore.open(filePath);
    await Promise.all(
      Array.from({ length: 20 }, (_, index) => store.save({ quality: 20 + index })),
    );
    expect(JSON.parse(await readFile(filePath, 'utf8')).settings.quality).toBe(39);
    expect(await readdir(join(directory, 'nested'))).toEqual(['settings.json']);
  });
});
