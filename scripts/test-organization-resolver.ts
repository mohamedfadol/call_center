import 'dotenv/config';
import prisma from '../shared/prisma';
import { GrandstreamOrganizationResolver } from '../src/modules/grandstream/grandstream-organization-resolver';
import { GrandstreamConnectionManager } from '../src/modules/grandstream/grandstream-connection-manager';

const resolver = new GrandstreamOrganizationResolver(prisma);
async function main() {
  const servers = await prisma.pbxServer.findMany({where: {enabled: true}, select: {id: true, code: true}});
  for (const server of servers) {
    const trunks = await prisma.pbxTrunk.findMany({where: {pbxServerId: server.id, enabled: true}});
    const agents = await prisma.sipAgentExtension.findMany({where: {enabled: true, sipConnection: {pbxServerId: server.id}}});
    const groups = await prisma.pbxRingGroup.findMany({where: {pbxServerId: server.id, enabled: true}});
    const phones = await prisma.pbxPhoneNumber.findMany({where: {enabled: true, pbxTrunk: {pbxServerId: server.id}}});
    for (const row of trunks) console.log(server.code, 'TRUNK', row.name, await resolver.resolve(server.id, {trunkNames: [row.name]}));
    for (const row of agents) console.log(server.code, 'AGENT', row.extension, await resolver.resolve(server.id, {agentExtensions: [row.extension]}));
    for (const row of groups) console.log(server.code, 'GROUP', row.extension, await resolver.resolve(server.id, {groupExtensions: [row.extension]}));
    for (const row of phones) console.log(server.code, 'DID', row.phoneNumber, await resolver.resolve(server.id, {did: row.phoneNumber}));
    console.log(server.code, 'NO EVIDENCE', await resolver.resolve(server.id, {}));
  }
  if (!process.argv.includes('--live')) return;
  const manager = new GrandstreamConnectionManager(async (context, event) => {
    const trunkNames = [event.inbound_trunk_name, event.outbound_trunk_name].filter((v): v is string => typeof v === 'string' && v.trim().length > 0);
    console.log('[Ownership Event]', {...context, action: event.action, state: event.state, chantype: event.chantype, linkedid: event.linkedid, uniqueid: event.uniqueid, channel: event.channel, channel1: event.channel1, channel2: event.channel2, callernum: event.callernum, connectednum: event.connectednum, dial_service: event.dial_service, trunkNames, result: await resolver.resolve(context.pbxServerId, {trunkNames})});
  });
  await new Promise<void>(resolve => {
    const stop = () => { void manager.stop().then(resolve); };
    process.once('SIGINT', stop);
    process.once('SIGTERM', stop);
    manager.start();
  });
}
main().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => prisma.$disconnect());
