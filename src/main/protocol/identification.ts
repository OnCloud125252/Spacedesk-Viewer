import type { Size } from '../../shared/session-types.ts';
import type { FrameRate } from '../../shared/settings.ts';
import { HEADER_LENGTH, JPEG_COMPRESSION, PACKET_TYPES } from './constants.ts';

const PAYLOAD_LENGTH = 334;
const CLIENT_ID_OFFSET = HEADER_LENGTH + 4;
const DEVICE_NAME_OFFSET = HEADER_LENGTH + 80;
const DEVICE_NAME_MAXIMUM_CHARACTERS = (PAYLOAD_LENGTH - 80) / 2 - 1;

export interface Identification {
  /** A UUID without braces. Windows uses it to remember the display arrangement. */
  clientId: string;
  deviceName: string;
  resolution: Size;
  quality: number;
  frameRate: FrameRate;
}

export function encodeIdentification(identification: Identification): Buffer {
  const { clientId, deviceName, resolution, quality, frameRate } = identification;
  const packet = Buffer.alloc(HEADER_LENGTH + PAYLOAD_LENGTH);
  packet.writeUInt32LE(PACKET_TYPES.identification, 0);
  packet.writeUInt32LE(PAYLOAD_LENGTH, 4);
  packet.writeUInt32LE(4, 8); // Major protocol version
  packet.writeUInt32LE(8, 12); // Minor protocol version
  packet.writeUInt32LE(0, 16); // Client type
  packet.writeUInt32LE(3, 20); // The driver closes the socket if this is 0.
  packet.writeUInt32LE(JPEG_COMPRESSION, 24);
  packet.writeUInt32LE(2, 28);
  packet.writeUInt32LE(quality, 32);
  packet.writeUInt32LE(0x10003, 36);
  packet.writeUInt16LE(frameRate, 44);
  packet.writeUInt16LE(4, 46);
  packet.writeUInt32LE(1, 48);
  packet.writeUInt32LE(resolution.width, 52);
  packet.writeUInt32LE(resolution.height, 88);
  packet.writeUInt32LE(1, HEADER_LENGTH);
  packet.write(`{${clientId}}`, CLIENT_ID_OFFSET, 'utf16le');
  packet.write(deviceName.slice(0, DEVICE_NAME_MAXIMUM_CHARACTERS), DEVICE_NAME_OFFSET, 'utf16le');
  return packet;
}
