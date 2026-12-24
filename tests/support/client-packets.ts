import { PACKET_TYPES } from '../../src/main/protocol/constants.ts';
import { type Packet, ProtocolError } from '../../src/main/protocol/packet-reader.ts';
import type { Size } from '../../src/shared/session-types.ts';

const IDENTIFICATION_PAYLOAD_LENGTH = 334;
const CLIENT_ID_PATTERN = /^\{[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\}$/i;

export type ReceivedPacket =
  | {
      type: 'identification';
      /** Includes the braces. */
      clientId: string;
      deviceName: string;
      resolution: Size;
      quality: number;
      frameRate: number;
    }
  | { type: 'ping'; payload: Buffer }
  | { type: 'acknowledgement' }
  | { type: 'disconnect' }
  | { type: 'mouse'; deltaX: number; deltaY: number; wheelDelta: number; flags: number }
  | { type: 'keyboard'; virtualKey: number; scanCode: number; flags: number }
  | { type: 'touch'; x: number; y: number; screen: Size; flags: number; timestamp: number };

/** Decodes a viewer packet the way the driver does. Throws a `ProtocolError` for an invalid packet. */
export function decodeClientPacket({ type, header, payload }: Packet): ReceivedPacket {
  switch (type) {
    case PACKET_TYPES.identification:
      return decodeIdentification(header, payload);
    case PACKET_TYPES.ping:
      return { type: 'ping', payload };
    case PACKET_TYPES.flowControlAcknowledgement:
      return { type: 'acknowledgement' };
    case PACKET_TYPES.disconnect:
      return { type: 'disconnect' };
    case PACKET_TYPES.mouse:
      return {
        type: 'mouse',
        deltaX: header.readInt32LE(8),
        deltaY: header.readInt32LE(12),
        wheelDelta: header.readInt32LE(16),
        flags: header.readUInt32LE(20),
      };
    case PACKET_TYPES.keyboard:
      return {
        type: 'keyboard',
        virtualKey: header.readUInt32LE(8),
        scanCode: header.readUInt32LE(12),
        flags: header.readUInt32LE(16),
      };
    case PACKET_TYPES.touch:
      return {
        type: 'touch',
        x: header.readInt32LE(8),
        y: header.readInt32LE(12),
        screen: { width: header.readInt32LE(16), height: header.readInt32LE(20) },
        flags: header.readUInt32LE(24),
        timestamp: header.readUInt32LE(28),
      };
    default:
      throw new ProtocolError(`Unexpected packet type ${type}`);
  }
}

function decodeIdentification(header: Buffer, payload: Buffer): ReceivedPacket {
  const clientId = payload.toString('utf16le', 4, 80);
  const deviceName = payload.toString('utf16le', 80);
  const terminatorIndex = deviceName.indexOf('\0');
  const isValid =
    payload.length === IDENTIFICATION_PAYLOAD_LENGTH &&
    header.readUInt32LE(8) === 4 &&
    header.readUInt32LE(12) === 8 &&
    header.readUInt32LE(20) === 3 &&
    header.readUInt32LE(24) === 3 &&
    CLIENT_ID_PATTERN.test(clientId) &&
    terminatorIndex >= 0;
  if (!isValid) throw new ProtocolError('Invalid identification');
  return {
    type: 'identification',
    clientId,
    deviceName: deviceName.slice(0, terminatorIndex),
    resolution: { width: header.readUInt32LE(52), height: header.readUInt32LE(88) },
    quality: header.readUInt32LE(32),
    frameRate: header.readUInt16LE(44),
  };
}
