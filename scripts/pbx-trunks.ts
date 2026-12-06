import 'dotenv/config';
import { prisma } from '../shared/prisma';
import { inventory } from '../src/modules/pbx/pbx-server.service';
async function main() {
  const [command, code] = process.argv.slice(2);
  if (command !== 'list' || !code) throw new Error('Usage: pbx-trunks.ts list <server-code>. Assign trunks in PBX Servers dashboard.');
  const server = await prisma.pbxServer.findUniqueOrThrow({where: {code}});
  const live = await inventory(server.id);
  const mappings = await prisma.pbxTrunk.findMany({where: {pbxServerId: server.id}, include: {organization: {select: {slug: true}}}});
  console.table(live.map(t => ({...t, organization: mappings.find(m => m.enabled && m.trunkType === t.trunkType && m.externalTrunkId === t.externalTrunkId && m.name === t.name)?.organization.slug ?? 'UNASSIGNED / REVIEW'})));
}
main().catch(e => {console.error(e instanceof Error ? e.message : e); process.exitCode = 1;}).finally(() => prisma.$disconnect());
