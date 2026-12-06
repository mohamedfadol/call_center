import 'dotenv/config';
import prisma from '../shared/prisma';
import { createPbxClient } from '../src/modules/grandstream/grandstream-client.factory';

async function main() {
  const servers = await prisma.pbxServer.findMany({ where: { enabled: true }, select: { id: true, code: true } });
  const unmapped = await prisma.pbxCall.groupBy({ by: ['organizationId'], where: { provider: 'GRANDSTREAM', pbxServerId: null }, _count: { _all: true } });
  console.log('[Cutover audit] Unmapped calls', unmapped);
  let failed = !servers.length;
  for (const server of servers) {
    const client = await createPbxClient(prisma, server.id);
    try {
      const bridged = await client.getBridgedChannels();
      const unbridged = await client.getUnbridgedChannels();
      const unfinished = await prisma.pbxCall.count({ where: { pbxServerId: server.id, provider: 'GRANDSTREAM', status: { in: ['REQUESTED', 'INITIATED', 'RINGING', 'ANSWERED'] } } });
      console.log('[Cutover audit] PBX', { code: server.code, bridged: bridged.length, unbridged: unbridged.length, unfinished });
      if (bridged.length || unbridged.length) failed = true;
    } catch (error) { failed = true; console.error('[Cutover audit] PBX failed', server.code, error); }
    finally { await client.logout().catch(() => { failed = true; }); }
  }
  console.log('[Cutover audit] Read-only checks completed; not a production readiness certification');
  if (failed || unmapped.length) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => prisma.$disconnect());
