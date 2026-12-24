import { app } from 'electron';

/** Call before `ready`, because Chromium reads the switches when it starts. */
export function appendCommandLineSwitches(): void {
  // Each tile is drawn once, so the GPU cache of decoded images, up to 256 MB, would only hold
  // textures that are never used again.
  app.commandLine.appendSwitch('force-gpu-mem-discardable-limit-mb', '16');
  // The page only loads local files, so the network service does not earn a process of its own.
  app.commandLine.appendSwitch('enable-features', 'NetworkServiceInProcess2');
}
