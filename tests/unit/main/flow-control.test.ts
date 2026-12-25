import { afterEach, describe, expect, it, vi } from 'vitest';
import { FlowControl } from '../../../src/main/flow-control.ts';

const MAXIMUM_HOLD_TIME = 2_000;

function createFlowControl(isPictureWanted = true) {
  const writeAcknowledgement = vi.fn();
  const flowControl = new FlowControl(writeAcknowledgement, {
    isPictureWanted,
    maximumHoldTime: MAXIMUM_HOLD_TIME,
  });
  return { flowControl, writeAcknowledgement };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('FlowControl', () => {
  it('acknowledges after 4 settled fragments', () => {
    const { flowControl, writeAcknowledgement } = createFlowControl();
    for (let index = 0; index < 4; index++) flowControl.addSentTile(true);
    for (let index = 0; index < 3; index++) flowControl.settleSentTile();
    expect(writeAcknowledgement).not.toHaveBeenCalled();
    flowControl.settleSentTile();
    expect(writeAcknowledgement).toHaveBeenCalledTimes(1);
  });

  it('acknowledges each tile that is not a fragment', () => {
    const { flowControl, writeAcknowledgement } = createFlowControl();
    flowControl.addSkippedTile(false);
    flowControl.addSentTile(false);
    expect(writeAcknowledgement).toHaveBeenCalledTimes(1);
    flowControl.settleSentTile();
    expect(writeAcknowledgement).toHaveBeenCalledTimes(2);
  });

  it('settles skipped fragments at once when nothing waits for the renderer', () => {
    const { flowControl, writeAcknowledgement } = createFlowControl();
    for (let index = 0; index < 4; index++) flowControl.addSkippedTile(true);
    expect(writeAcknowledgement).toHaveBeenCalledTimes(1);
  });

  it('does not acknowledge while an earlier sent tile is undrawn', () => {
    const { flowControl, writeAcknowledgement } = createFlowControl();
    flowControl.addSentTile(true);
    for (let index = 0; index < 3; index++) flowControl.addSkippedTile(true);
    expect(writeAcknowledgement).not.toHaveBeenCalled();
    flowControl.settleSentTile();
    expect(writeAcknowledgement).toHaveBeenCalledTimes(1);
  });

  it('keeps a skipped tile behind an earlier sent tile, also across acknowledgements', () => {
    const { flowControl, writeAcknowledgement } = createFlowControl();
    flowControl.addSentTile(false);
    flowControl.addSkippedTile(false);
    flowControl.addSentTile(false);
    flowControl.addSkippedTile(false);
    expect(writeAcknowledgement).not.toHaveBeenCalled();
    flowControl.settleSentTile();
    expect(writeAcknowledgement).toHaveBeenCalledTimes(2);
    flowControl.settleSentTile();
    expect(writeAcknowledgement).toHaveBeenCalledTimes(4);
  });

  it('ignores a settlement without a sent tile', () => {
    const { flowControl, writeAcknowledgement } = createFlowControl();
    flowControl.settleSentTile();
    flowControl.addSkippedTile(false);
    expect(writeAcknowledgement).toHaveBeenCalledTimes(1);
  });

  it('holds acknowledgements while the picture is not wanted, and writes them later', () => {
    const { flowControl, writeAcknowledgement } = createFlowControl(false);
    flowControl.addSkippedTile(false);
    flowControl.addSentTile(false);
    flowControl.settleSentTile();
    expect(writeAcknowledgement).not.toHaveBeenCalled();
    flowControl.setPictureWanted(true);
    expect(writeAcknowledgement).toHaveBeenCalledTimes(2);
    flowControl.setPictureWanted(true);
    expect(writeAcknowledgement).toHaveBeenCalledTimes(2);
  });

  it('holds again after the picture is no longer wanted', () => {
    const { flowControl, writeAcknowledgement } = createFlowControl();
    flowControl.setPictureWanted(false);
    flowControl.addSkippedTile(false);
    expect(writeAcknowledgement).not.toHaveBeenCalled();
    flowControl.setPictureWanted(true);
    expect(writeAcknowledgement).toHaveBeenCalledTimes(1);
  });

  it('writes a held acknowledgement after the maximum hold time', () => {
    vi.useFakeTimers();
    const { flowControl, writeAcknowledgement } = createFlowControl(false);
    flowControl.addSkippedTile(false);
    vi.advanceTimersByTime(MAXIMUM_HOLD_TIME - 1);
    expect(writeAcknowledgement).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(writeAcknowledgement).toHaveBeenCalledTimes(1);

    flowControl.addSkippedTile(false);
    vi.advanceTimersByTime(MAXIMUM_HOLD_TIME);
    expect(writeAcknowledgement).toHaveBeenCalledTimes(2);
  });

  it('writes every acknowledgement that became due during one hold time with one timer', () => {
    vi.useFakeTimers();
    const { flowControl, writeAcknowledgement } = createFlowControl(false);
    flowControl.addSkippedTile(false);
    vi.advanceTimersByTime(MAXIMUM_HOLD_TIME / 2);
    flowControl.addSkippedTile(false);
    expect(vi.getTimerCount()).toBe(1);
    vi.advanceTimersByTime(MAXIMUM_HOLD_TIME / 2);
    expect(writeAcknowledgement).toHaveBeenCalledTimes(2);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('stops the hold timer when the picture is wanted again', () => {
    vi.useFakeTimers();
    const { flowControl, writeAcknowledgement } = createFlowControl(false);
    flowControl.addSkippedTile(false);
    flowControl.setPictureWanted(true);
    expect(writeAcknowledgement).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(MAXIMUM_HOLD_TIME);
    expect(writeAcknowledgement).toHaveBeenCalledTimes(1);
  });

  it('drops held acknowledgements on close', () => {
    vi.useFakeTimers();
    const { flowControl, writeAcknowledgement } = createFlowControl(false);
    flowControl.addSkippedTile(false);
    flowControl.close();
    vi.advanceTimersByTime(MAXIMUM_HOLD_TIME);
    flowControl.setPictureWanted(true);
    expect(writeAcknowledgement).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });
});
