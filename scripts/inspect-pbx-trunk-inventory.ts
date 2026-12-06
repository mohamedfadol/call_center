import 'dotenv/config';
import { prisma } from '../shared/prisma';
import { GrandstreamClient } from '../src/modules/grandstream/grandstream.client';
import { allowedHost } from '../src/modules/pbx/pbx-server.service';
import { decrypt } from '../src/modules/pbx/pbx-crypto';

// Read-only discovery. Do not print credentials or arbitrary response values.
function describe(value: unknown, depth = 0): unknown {
  if (depth > 5) return '[nested]';
  if (Array.isArray(value)) return { count: value.length, sample: value.slice(0, 3).map(v => describe(v, depth + 1)) };
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).filter(([k]) => !/password|secret|token|cookie|auth|credential/i.test(k)).map(([k,v]) => [k, /^(trunk_index|trunk_name|analog_trunk_index|analog_trunk_name|fxo_port|fxo_ports|port|ports|total_page|total_item|out_of_service)$/i.test(k) && (typeof v === 'string' || typeof v === 'number') ? v : describe(v, depth + 1)]));
  }
  return typeof value;
}
async function main() {
  const servers = await prisma.pbxServer.findMany({ where: { enabled: true }, orderBy: { code: 'asc' } });
  if (!servers.length) throw new Error('No enabled PBX servers');
  for (const server of servers) {
    console.log('[PBX]', server.code);
    if (!allowedHost(server.host) || server.port !== 18089) { console.log('Endpoint outside approved PBX network'); continue; }
    const client = new GrandstreamClient({ host: server.host, port: server.port, username: server.username, password: decrypt(server.passwordEncrypted) });
    try {
      for (const action of ['listVoIPTrunk', 'listAnalogTrunk']) {
        try {
          const result = await client.authenticatedRequest<unknown>(action, { page: '1', item_num: '1000' });
          console.log(action, JSON.stringify(describe(result.response), null, 2));
        } catch { console.log(action, 'FAILED: unsupported action or PBX request error'); process.exitCode = 1; }
      }
      const mappings = await prisma.pbxTrunk.findMany({where:{pbxServerId:server.id},select:{name:true,externalTrunkId:true,enabled:true}});
      console.table(mappings);
      console.log('Scoped mapping counts', {
        agents: await prisma.sipAgentExtension.count({where:{enabled:true,sipConnection:{pbxServerId:server.id}}}),
        groups: await prisma.pbxRingGroup.count({where:{enabled:true,pbxServerId:server.id}}),
        phones: await prisma.pbxPhoneNumber.count({where:{enabled:true,pbxTrunk:{pbxServerId:server.id}}})
      });
    } finally { await client.logout().catch(() => undefined); }
  }
}
main().catch(() => { console.error('Inventory inspection failed; verify PBX configuration and database connection'); process.exitCode = 1; }).finally(() => prisma.$disconnect());
