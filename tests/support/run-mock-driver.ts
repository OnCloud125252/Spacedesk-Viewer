import { DRIVER_PORT } from '../../src/main/protocol/constants.ts';
import { MockDriver } from './mock-driver.ts';

const driver = new MockDriver({ port: DRIVER_PORT });
driver.on('packet', (packet) => {
  // One acknowledgement arrives for each frame, which would hide the inputs.
  if (packet.type !== 'acknowledgement') console.log(packet);
});
await driver.start();
console.log(`Mock driver listens on 127.0.0.1:${driver.port}`);
