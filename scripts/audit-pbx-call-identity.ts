import { prisma } from '../shared/prisma';

async function main(): Promise<void> {
  const [groups, servers, trunks, connections, ringGroups] = await Promise.all([
    prisma.pbxCall.groupBy({ by: ['organizationId', 'pbxServerId', 'provider'], _count: { _all: true } }),
    prisma.pbxServer.findMany({ select: { id: true, code: true, enabled: true } }),
    prisma.pbxTrunk.findMany({ select: { organizationId: true, pbxServerId: true } }),
    prisma.sipConnection.findMany({ select: { organizationId: true, pbxServerId: true } }),
    prisma.pbxRingGroup.findMany({ select: { organizationId: true, pbxServerId: true } }),
  ]);
  const ownership = new Map<string, Set<string>>();
  for (const row of [...trunks, ...connections, ...ringGroups]) {
    if (!row.pbxServerId) continue;
    const ids = ownership.get(row.organizationId) ?? new Set<string>();
    ids.add(row.pbxServerId);
    ownership.set(row.organizationId, ids);
  }
  console.table(servers);
  console.table(groups.map(row => {
    const candidates = [...(ownership.get(row.organizationId) ?? [])];
    return {
      organizationId: row.organizationId,
      pbxServerId: row.pbxServerId ?? '(legacy)',
      provider: row.provider,
      count: row._count._all,
      candidateServers: candidates.join(', '),
      assessment: row.pbxServerId
        ? (candidates.includes(row.pbxServerId) ? 'CURRENT_MAPPING_PRESENT' : 'REVIEW_MAPPING')
        : candidates.length === 1 ? 'LEGACY_SINGLE_CURRENT_CANDIDATE' : 'LEGACY_REVIEW_REQUIRED',
    };
  }));
  console.log('[PBX identity audit] Read-only; no historical ownership inferred or written.');
}
main().catch(error => { console.error(error); process.exitCode = 1; }).finally(async () => { await prisma.$disconnect(); });
