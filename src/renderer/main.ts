import type { ConnectionStatus } from '../shared/session-types';
import { requireElement } from './elements';
import { InputController } from './input-controller';
import { ScreenView } from './screen-view';
import { SettingsForm } from './settings-form';
import { StatusPanel } from './status-panel';
import { Toolbar } from './toolbar';

const HINT_DURATION = 3000;

const { viewer } = window;
const startScreen = requireElement('#start-screen', HTMLElement);
const connectForm = requireElement('#connect-form', HTMLFormElement);
const hostInput = requireElement('#host', HTMLInputElement);
const hostError = requireElement('#host-error', HTMLElement);
const session = requireElement('#session', HTMLElement);
const sessionHost = requireElement('#session-host', HTMLElement);
const screenMessage = requireElement('#screen-message', HTMLElement);
const captureHint = requireElement('#capture-hint', HTMLElement);
const controlButton = requireElement('#control-button', HTMLButtonElement);
const fullscreenButton = requireElement('#fullscreen-button', HTMLButtonElement);

let status: ConnectionStatus = { state: 'idle' };
let isRemoteScreenOn = true;
let hintTimer: number | undefined;

const settingsForm = new SettingsForm(viewer);
const statusPanel = new StatusPanel();
const toolbar = new Toolbar();
const screenView = new ScreenView({
  onTilesDone: (allDrawn) => viewer.tilesDone(allDrawn),
  onFirstPicture: () => updateScreenMessage(),
  onContextRestored: async () => {
    // The new GPU process can draw in software now, which needs the other decoder.
    screenView.useVideoFrames(await viewer.canDrawVideoFrames());
    viewer.requestFullFrame();
  },
});
const inputController = new InputController({
  surface: screenView.canvas,
  send: (event) => viewer.sendInput(event),
  toRemotePoint: (point) => screenView.toRemotePoint(point),
  getRemotePixelsPerCssPixel: () => screenView.remotePixelsPerCssPixel,
  getTouchMode: () => settingsForm.settings.touchMode,
  onCaptureChange: (isCaptured) => {
    if (isCaptured) {
      toolbar.close();
      showHint('Press Esc to release the mouse');
    } else {
      hideHint();
    }
  },
  onCaptureRefused: () => showHint('Wait a moment, then click the picture again'),
});

function showHint(text: string): void {
  window.clearTimeout(hintTimer);
  captureHint.textContent = text;
  captureHint.hidden = false;
  hintTimer = window.setTimeout(hideHint, HINT_DURATION);
}

function hideHint(): void {
  window.clearTimeout(hintTimer);
  captureHint.hidden = true;
}

function updateScreenMessage(): void {
  const isWaiting = isRemoteScreenOn && !screenView.hasPicture;
  screenMessage.textContent = isWaiting
    ? 'Waiting for the picture'
    : 'The screen is off on the primary PC';
  screenMessage.hidden = status.state !== 'connected' || (isRemoteScreenOn && !isWaiting);
  session.toggleAttribute('data-screen-off', !isRemoteScreenOn);
}

function setRemoteScreenOn(isOn: boolean): void {
  if (isRemoteScreenOn === isOn) return;
  isRemoteScreenOn = isOn;
  updateScreenMessage();
}

function applyStatus(nextStatus: ConnectionStatus): void {
  const { state } = nextStatus;
  const isConnected = state === 'connected';
  const hasSession = isConnected || state === 'reconnecting';
  const hasStateChanged = state !== status.state;
  status = nextStatus;

  document.body.dataset.state = state;
  startScreen.hidden = state !== 'idle';
  session.hidden = !hasSession;
  session.inert = !isConnected;
  if (hasSession) sessionHost.textContent = nextStatus.host;
  inputController.setEnabled(isConnected && settingsForm.settings.inputEnabled);
  controlButton.hidden = !settingsForm.settings.inputEnabled;
  statusPanel.show(nextStatus);

  if (hasStateChanged) {
    if (!hasSession) screenView.clear();
    if (!isConnected) {
      screenView.clearCursor();
      isRemoteScreenOn = true;
      toolbar.close();
      hideHint();
    }
    if (isConnected) toolbar.introduce();
    if (state === 'idle') hostInput.focus();
  }
  updateScreenMessage();
}

function showHostError(message: string): void {
  hostError.textContent = message;
  hostInput.ariaInvalid = String(message !== '');
}

async function connect(): Promise<void> {
  const host = hostInput.value.trim();
  if (host === '') {
    showHostError('Enter the address of the primary PC.');
    hostInput.focus();
    return;
  }
  showHostError('');
  // The main process reads the stored settings, so the last change must arrive first. The answer
  // about video frames arrives before the connection starts, so it cannot delay any tile.
  const [, canDrawVideoFrames] = await Promise.all([
    settingsForm.save(),
    viewer.canDrawVideoFrames(),
  ]);
  screenView.useVideoFrames(canDrawVideoFrames);
  await viewer.connect(host);
}

connectForm.addEventListener('submit', (event) => {
  event.preventDefault();
  connect();
});
hostInput.addEventListener('input', () => showHostError(''));
requireElement('#cancel-button', HTMLButtonElement).addEventListener('click', () =>
  viewer.disconnect(),
);
requireElement('#retry-button', HTMLButtonElement).addEventListener('click', () => connect());
// A failed session is already over, so there is nothing to disconnect.
requireElement('#back-button', HTMLButtonElement).addEventListener('click', () =>
  applyStatus({ state: 'idle' }),
);
requireElement('#disconnect-button', HTMLButtonElement).addEventListener('click', () =>
  viewer.disconnect(),
);
controlButton.addEventListener('click', () => inputController.startCapture());
fullscreenButton.addEventListener('click', () => viewer.toggleFullscreen());
session.addEventListener('contextmenu', (event) => event.preventDefault());
window.addEventListener('keydown', (event) => {
  if (event.code !== 'F11') return;
  event.preventDefault();
  if (!event.repeat) viewer.toggleFullscreen();
});

viewer.onStatus(applyStatus);
viewer.onTiles((tiles) => {
  setRemoteScreenOn(true);
  screenView.showTiles(tiles);
});
viewer.onScreenVisible(setRemoteScreenOn);
viewer.onCursorPosition((position) => screenView.setCursorPosition(position));
viewer.onCursorBitmap((bitmap) => screenView.setCursorBitmap(bitmap));
viewer.onFullscreen((isFullscreen) => {
  const label = isFullscreen ? 'Exit full screen' : 'Enter full screen';
  fullscreenButton.toggleAttribute('data-fullscreen', isFullscreen);
  fullscreenButton.ariaLabel = label;
  fullscreenButton.title = label;
});

await settingsForm.load();
startScreen.hidden = status.state !== 'idle';
hostInput.focus();
