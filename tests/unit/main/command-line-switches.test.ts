import { app } from 'electron';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { appendCommandLineSwitches } from '../../../src/main/command-line-switches.ts';

vi.mock('electron', () => ({
  app: { commandLine: { appendSwitch: vi.fn(), getSwitchValue: vi.fn(() => '') } },
}));

function enabledFeatures(): string | undefined {
  const call = vi
    .mocked(app.commandLine.appendSwitch)
    .mock.calls.find(([name]) => name === 'enable-features');
  return call?.[1];
}

afterEach(() => {
  vi.clearAllMocks();
});

describe('appendCommandLineSwitches', () => {
  it('enables its own features', () => {
    appendCommandLineSwitches();
    expect(enabledFeatures()).toBe('NetworkServiceInProcess2,Canvas2DReclaimUnusedResources');
  });

  it("keeps the user's own features", () => {
    vi.mocked(app.commandLine.getSwitchValue).mockReturnValue(
      'UseOzonePlatform,WaylandWindowDecorations',
    );
    appendCommandLineSwitches();
    expect(enabledFeatures()).toBe(
      'UseOzonePlatform,WaylandWindowDecorations,NetworkServiceInProcess2,Canvas2DReclaimUnusedResources',
    );
    expect(app.commandLine.getSwitchValue).toHaveBeenCalledWith('enable-features');
  });
});
