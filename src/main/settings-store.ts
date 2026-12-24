import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { normalizeSettings, type ViewerSettings } from '../shared/settings';

const CLIENT_ID_PATTERN = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

interface StoredState {
  clientId: string;
  settings: ViewerSettings;
}

function parseState(text: string): StoredState {
  let source: Record<string, unknown> = {};
  try {
    source = Object(JSON.parse(text));
  } catch {
    // An unreadable file must not keep the app from starting, so it falls back to the defaults.
  }
  const { clientId, settings } = source;
  return {
    clientId:
      typeof clientId === 'string' && CLIENT_ID_PATTERN.test(clientId) ? clientId : randomUUID(),
    settings: normalizeSettings(settings),
  };
}

async function readIfPresent(filePath: string): Promise<string> {
  try {
    return await readFile(filePath, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return '{}';
    throw error;
  }
}

export class SettingsStore {
  readonly #filePath: string;
  readonly #state: StoredState;
  #lastWrite: Promise<void> = Promise.resolve();

  private constructor(filePath: string, state: StoredState) {
    this.#filePath = filePath;
    this.#state = state;
  }

  /** Does not wait for the write that stores a new client ID or a corrected file. */
  static async open(filePath: string): Promise<SettingsStore> {
    const text = await readIfPresent(filePath);
    const store = new SettingsStore(filePath, parseState(text));
    // Windows uses the client ID to remember the display arrangement, so it must survive restarts.
    // A failed write is tried again with the next save, which writes the whole state.
    if (store.#serialize() !== text) store.#write().catch(() => undefined);
    return store;
  }

  get clientId(): string {
    return this.#state.clientId;
  }

  get settings(): ViewerSettings {
    return this.#state.settings;
  }

  async save(input: unknown): Promise<ViewerSettings> {
    this.#state.settings = normalizeSettings(input);
    const saved = this.#state.settings;
    await this.#write();
    return saved;
  }

  #serialize(): string {
    return `${JSON.stringify(this.#state, null, 2)}\n`;
  }

  async #write(): Promise<void> {
    const text = this.#serialize();
    const previousWrite = this.#lastWrite;
    this.#lastWrite = (async () => {
      // A failed write is reported to its own caller and must not block the next one.
      await previousWrite.catch(() => undefined);
      await mkdir(dirname(this.#filePath), { recursive: true });
      const temporaryPath = `${this.#filePath}.tmp`;
      await writeFile(temporaryPath, text);
      await rename(temporaryPath, this.#filePath);
    })();
    await this.#lastWrite;
  }
}
