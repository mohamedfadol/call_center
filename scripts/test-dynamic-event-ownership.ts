import 'dotenv/config';
import prisma from '../shared/prisma';
import { GrandstreamConnectionManager } from '../src/modules/grandstream/grandstream-connection-manager';
import { GrandstreamEventOwnership } from '../src/modules/grandstream/grandstream-event-ownership';
const ownership = new GrandstreamEventOwnership(prisma);
const manager = new GrandstreamConnectionManager(async (context, event) => {
  const result = await ownership.observe(context, event);
  if (result) console.log('[Event ownership diagnostic]', result);
});
async function main() {
  if (!process.argv.includes('--live')) throw new Error('Pass --live to explicitly open diagnostic WebSocket connections');
  await new Promise<void>(resolve => {
    const stop = () => { void manager.stop().then(resolve); };
    process.once('SIGINT', stop); process.once('SIGTERM', stop); manager.start();
  });
}
main().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => prisma.$disconnect());
