import {
  DEFAULT_SETTINGS,
  MAX_HEIGHT,
  MAX_QUALITY,
  MAX_WIDTH,
  MIN_HEIGHT,
  MIN_QUALITY,
  MIN_WIDTH,
  type ViewerSettings,
} from '../shared/settings';
import type { ViewerApi } from '../shared/viewer-api';
import { requireElement } from './elements';

type ChoiceSetting = 'resolutionMode' | 'frameRate' | 'touchMode';

function readChoice(name: ChoiceSetting): string {
  return requireElement(`input[name="${name}"]:checked`, HTMLInputElement).value;
}

function showChoice(name: ChoiceSetting, value: string | number): void {
  requireElement(`input[name="${name}"][value="${value}"]`, HTMLInputElement).checked = true;
}

function setRange(input: HTMLInputElement, minimum: number, maximum: number): void {
  input.min = String(minimum);
  input.max = String(maximum);
}

/** Keeps the controls on the start screen and the stored settings the same. */
export class SettingsForm {
  readonly #viewer: Pick<ViewerApi, 'getSettings' | 'saveSettings'>;
  readonly #section = requireElement('#settings', HTMLElement);
  readonly #error = requireElement('#settings-error', HTMLElement);
  readonly #host = requireElement('#host', HTMLInputElement);
  readonly #customSize = requireElement('#custom-size', HTMLFieldSetElement);
  readonly #customSizeLimits = requireElement('#custom-size-limits', HTMLElement);
  readonly #customWidth = requireElement('#custom-width', HTMLInputElement);
  readonly #customHeight = requireElement('#custom-height', HTMLInputElement);
  readonly #quality = requireElement('#quality', HTMLInputElement);
  readonly #qualityValue = requireElement('#quality-value', HTMLOutputElement);
  readonly #inputEnabled = requireElement('#input-enabled', HTMLInputElement);
  readonly #touchMode = requireElement('#touch-mode', HTMLFieldSetElement);
  readonly #fullscreenOnConnect = requireElement('#fullscreen-on-connect', HTMLInputElement);
  readonly #autoReconnect = requireElement('#auto-reconnect', HTMLInputElement);
  readonly #preventSleep = requireElement('#prevent-sleep', HTMLInputElement);
  #settings = DEFAULT_SETTINGS;
  #saveCount = 0;

  constructor(viewer: Pick<ViewerApi, 'getSettings' | 'saveSettings'>) {
    this.#viewer = viewer;
    setRange(this.#customWidth, MIN_WIDTH, MAX_WIDTH);
    setRange(this.#customHeight, MIN_HEIGHT, MAX_HEIGHT);
    setRange(this.#quality, MIN_QUALITY, MAX_QUALITY);
    this.#customSizeLimits.textContent = `${MIN_WIDTH} × ${MIN_HEIGHT} to ${MAX_WIDTH} × ${MAX_HEIGHT}`;
    this.#section.addEventListener('change', () => this.save());
    this.#host.addEventListener('change', () => this.save());
    this.#quality.addEventListener('input', () => this.#showQuality());
  }

  get settings(): ViewerSettings {
    return this.#settings;
  }

  async load(): Promise<void> {
    try {
      this.#settings = await this.#viewer.getSettings();
    } catch (error) {
      this.#showError('The settings could not be loaded.', error);
    }
    this.#show();
  }

  async save(): Promise<void> {
    this.#saveCount += 1;
    const saveNumber = this.#saveCount;
    this.#settings = this.#read();
    this.#updateDependentControls();
    try {
      const stored = await this.#viewer.saveSettings(this.#settings);
      // A newer change is already on its way, so this answer would undo it on screen.
      if (saveNumber !== this.#saveCount) return;
      this.#settings = stored;
      this.#error.textContent = '';
      this.#show();
    } catch (error) {
      this.#showError('The settings could not be saved.', error);
    }
  }

  #read(): ViewerSettings {
    const { customWidth, customHeight } = this.#settings;
    return {
      host: this.#host.value,
      resolutionMode: readChoice('resolutionMode') === 'custom' ? 'custom' : 'display',
      // An empty field has no number: the last valid one comes back.
      customWidth: this.#customWidth.valueAsNumber || customWidth,
      customHeight: this.#customHeight.valueAsNumber || customHeight,
      quality: this.#quality.valueAsNumber,
      frameRate: readChoice('frameRate') === '30' ? 30 : 60,
      inputEnabled: this.#inputEnabled.checked,
      touchMode: readChoice('touchMode') === 'touchpad' ? 'touchpad' : 'touchscreen',
      fullscreenOnConnect: this.#fullscreenOnConnect.checked,
      autoReconnect: this.#autoReconnect.checked,
      preventSleep: this.#preventSleep.checked,
    };
  }

  #show(): void {
    const settings = this.#settings;
    this.#host.value = settings.host;
    showChoice('resolutionMode', settings.resolutionMode);
    this.#customWidth.valueAsNumber = settings.customWidth;
    this.#customHeight.valueAsNumber = settings.customHeight;
    this.#quality.valueAsNumber = settings.quality;
    showChoice('frameRate', settings.frameRate);
    this.#inputEnabled.checked = settings.inputEnabled;
    showChoice('touchMode', settings.touchMode);
    this.#fullscreenOnConnect.checked = settings.fullscreenOnConnect;
    this.#autoReconnect.checked = settings.autoReconnect;
    this.#preventSleep.checked = settings.preventSleep;
    this.#showQuality();
    this.#updateDependentControls();
  }

  #updateDependentControls(): void {
    this.#customSize.disabled = this.#settings.resolutionMode !== 'custom';
    this.#touchMode.disabled = !this.#settings.inputEnabled;
  }

  #showQuality(): void {
    const { valueAsNumber } = this.#quality;
    const filledShare = (valueAsNumber - MIN_QUALITY) / (MAX_QUALITY - MIN_QUALITY);
    this.#qualityValue.value = `${valueAsNumber}%`;
    this.#quality.style.setProperty('--filled-share', String(filledShare));
  }

  #showError(message: string, error: unknown): void {
    console.error(message, error);
    this.#error.textContent = message;
  }
}
