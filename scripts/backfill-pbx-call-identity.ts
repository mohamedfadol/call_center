import { prisma } from '../shared/prisma';

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const mode = args[0];
  const organizationId = args[1];
  const code = args[2];
  const expected = args[3];
  if (!['--dry-run', '--apply'].includes(mode) || !organizationId || !code ||
      (mode === '--dry-run' && args.length !== 3) ||
      (mode === '--apply' && (args.length !== 4 || !/^\d+$/.test(expected ?? '') || !Number.isSafeInteger(Number(expected))))) {
    throw new Error('Usage: --dry-run <organizationId> <serverCode> OR --apply <organizationId> <serverCode> <expectedCount>');
  }
  await prisma.$transaction(async tx => {
    const server = await tx.pbxServer.findUnique({ where: { code }, select: { id: true, enabled: true } });
    if (!server?.enabled) throw new Error('PBX not found or disabled');
    const [trunks, connections, groups] = await Promise.all([
      tx.pbxTrunk.findMany({ where: { organizationId }, select: { pbxServerId: true } }),
      tx.sipConnection.findMany({ where: { organizationId }, select: { pbxServerId: true } }),
      tx.pbxRingGroup.findMany({ where: { organizationId }, select: { pbxServerId: true } }),
    ]);
    const mappings = [...trunks, ...connections, ...groups];
    if (!mappings.length || mappings.some(row => row.pbxServerId !== server.id)) {
      throw new Error('Missing, unassigned or conflicting organization PBX mappings');
    }
    const where = { organizationId, provider: 'GRANDSTREAM', pbxServerId: null } as const;
    const count = await tx.pbxCall.count({ where });
    const other = await tx.pbxCall.count({ where: { organizationId, provider: 'GRANDSTREAM', pbxServerId: { not: null }, NOT: { pbxServerId: server.id } } });
    if (other) throw new Error('Organization already has calls mapped to another PBX');
    console.log('[PBX backfill]', { mode, organizationId, serverCode: code, pbxServerId: server.id, eligible: count });
    if (mode === '--dry-run') return;
    if (count === 0) { console.log('No eligible calls; nothing changed'); return; }
    if (count !== Number(expected)) throw new Error('Count changed; repeat dry run before applying');
    // Raw parameterized SQL deliberately preserves updatedAt and all other historical fields.
    const changed = await tx.$executeRaw`UPDATE pbx_calls SET pbxServerId = ${server.id} WHERE organizationId = ${organizationId} AND provider = 'GRANDSTREAM' AND pbxServerId IS NULL`;
    if (changed !== count) throw new Error('Unexpected affected row count; rolling back');
    if (await tx.pbxCall.count({ where })) throw new Error('Remaining legacy rows; rolling back');
    console.log('[PBX backfill] Rows prepared for commit:', changed);
  }, { isolationLevel: 'Serializable', timeout: 30000 });
  console.log(mode === '--apply' ? 'Transaction committed' : 'Dry run completed; no writes');
}
main().catch(error => { console.error(error); process.exitCode = 1; }).finally(async () => { await prisma.$disconnect(); });
