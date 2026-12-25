import { app } from 'electron';

const ENABLED_FEATURES = [
  // The page only loads local files, so the network service does not earn a process of its own.
  'NetworkServiceInProcess2',
  // Frees the spare buffers of the canvas while the remote picture stands still.
  'Canvas2DReclaimUnusedResources',
];

/** Call before `ready`, because Chromium reads the switches when it starts. */
export function appendCommandLineSwitches(): void {
  // Each tile is drawn once, so the GPU cache of decoded images, up to 256 MB, would only hold
  // textures that are never used again.
  app.commandLine.appendSwitch('force-gpu-mem-discardable-limit-mb', '4');
  // appendSwitch replaces a value that the user gave, such as Wayland features on Linux.
  const userFeatures = app.commandLine.getSwitchValue('enable-features');
  const features = userFeatures ? [userFeatures, ...ENABLED_FEATURES] : ENABLED_FEATURES;
  app.commandLine.appendSwitch('enable-features', features.join(','));
}
