import { describe, expect, it } from 'vitest';
import { describeStatus } from '../../../src/renderer/status-text';
import type { FailureReason } from '../../../src/shared/session-types';

const HOST = '192.168.1.10';
const REASONS: FailureReason[] = [
  'invalid-host',
  'host-not-found',
  'refused',
  'unreachable',
  'timeout',
  'rejected',
  'connection-lost',
  'protocol-error',
];

describe('describeStatus', () => {
  it('has no text while idle or connected', () => {
    expect(describeStatus({ state: 'idle' })).toBeUndefined();
    expect(describeStatus({ state: 'connected', host: HOST })).toBeUndefined();
  });

  it('names the host while connecting', () => {
    expect(describeStatus({ state: 'connecting', host: HOST })?.title).toBe(
      `Connecting to ${HOST}`,
    );
  });

  it('tells a lost connection from one that never worked', () => {
    const titleOf = (reason: FailureReason) =>
      describeStatus({ state: 'failed', host: HOST, reason })?.title;
    expect(titleOf('connection-lost')).toBe(`Lost the connection to ${HOST}`);
    expect(titleOf('refused')).toBe(`Could not connect to ${HOST}`);
  });

  it('counts the reconnection attempts', () => {
    expect(
      describeStatus({ state: 'reconnecting', host: HOST, attempt: 2, maximumAttempts: 5 }),
    ).toEqual({ title: `Reconnecting to ${HOST}`, detail: 'Attempt 2 of 5' });
  });

  it.each(REASONS)('says in one sentence what to check after %s', (reason) => {
    const text = describeStatus({ state: 'failed', host: HOST, reason });
    expect(text?.title).toContain(HOST);
    expect(text?.detail).toMatch(/^Check .+\.$/);
    expect(text?.detail).not.toMatch(/[.!?] /);
  });
});
