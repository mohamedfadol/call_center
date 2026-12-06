import 'dotenv/config';
import prisma from '../shared/prisma';
import { createPbxClient } from '../src/modules/grandstream/grandstream-client.factory';
import { readAllLiveTrunks } from '../src/modules/grandstream/grandstream-trunk-ownership.service';
async function main() {
  const servers = await prisma.pbxServer.findMany({ where: { enabled: true }, select: { id: true, code: true } });
  if (!servers.length) throw new Error('No enabled PBX servers');
  for (const server of servers) {
    const client = await createPbxClient(prisma, server.id);
    try {
      const trunks = await readAllLiveTrunks(client);
      console.info('[PBX factory]', server.code, { sip: trunks.filter(t => t.trunkType === 'SIP').length, analog: trunks.filter(t => t.trunkType === 'ANALOG').length });
    } finally { await client.logout(); }
  }
}
main().catch(() => { console.error('PBX factory test failed'); process.exitCode = 1; }).finally(() => prisma.$disconnect());
