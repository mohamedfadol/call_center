import 'dotenv/config';
import prisma from '../shared/prisma';
import { GrandstreamConnectionManager } from '../src/modules/grandstream/grandstream-connection-manager';

// Diagnostic only: no call writes, no FCM and no routing actions.
const manager = new GrandstreamConnectionManager(async (context, event) => {
  console.info('[PBX Event]', { ...context, action: event.action, state: event.state, chantype: event.chantype });
});
let stopping = false;
async function shutdown(): Promise<void> {
  if (stopping) return;
  stopping = true;
  await manager.stop();
  await prisma.$disconnect();
}
process.once('SIGINT', () => void shutdown());
process.once('SIGTERM', () => void shutdown());
manager.start();
