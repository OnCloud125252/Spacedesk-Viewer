import type { ConnectionStatus, FailureReason } from '../shared/session-types';

export interface StatusText {
  title: string;
  detail: string;
}

const FAILURE_ADVICE: Record<FailureReason, string> = {
  'invalid-host': 'Check that the address is an IP address or a computer name, like 192.168.1.10.',
  'host-not-found': 'Check the spelling, or use the IP address of the primary PC instead.',
  refused: 'Check that the primary PC has the spacedesk driver, and that the driver is turned on.',
  unreachable: 'Check that this computer and the primary PC are on the same network.',
  timeout: 'Check that the primary PC is on and that its firewall allows spacedesk.',
  rejected: 'Check the spacedesk settings on the primary PC, because it refused this viewer.',
  'connection-lost': 'Check that the primary PC is still on and connected to the network.',
  'protocol-error':
    'Check the spacedesk driver version on the primary PC, because its answer was not understood.',
};

/** Returns undefined for the states that have no status screen. */
export function describeStatus(status: ConnectionStatus): StatusText | undefined {
  switch (status.state) {
    case 'connecting':
      return { title: `Connecting to ${status.host}`, detail: 'This can take a few seconds.' };
    case 'reconnecting':
      return {
        title: `Reconnecting to ${status.host}`,
        detail: `Attempt ${status.attempt} of ${status.maximumAttempts}`,
      };
    case 'failed':
      return {
        title:
          status.reason === 'connection-lost'
            ? `Lost the connection to ${status.host}`
            : `Could not connect to ${status.host}`,
        detail: FAILURE_ADVICE[status.reason],
      };
    default:
      return undefined;
  }
}
