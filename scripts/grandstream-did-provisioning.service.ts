import 'dotenv/config';
import { GrandstreamClient } from '../src/modules/grandstream/grandstream.client';
import { GrandstreamDidProvisioningService } from '../src/modules/grandstream/grandstream-did-provisioning.service';

async function main() {
  const [did, ringGroup, trunkName = 'STC_SIP', ...flags] = process.argv.slice(2);
  if (!did || !ringGroup) {
    throw new Error('Usage: npx tsx scripts/create-grandstream-did.ts +966114885182 4000 STC_SIP [--execute --confirm=+966114885182]');
  }
  const execute = flags.includes('--execute');
  const client = new GrandstreamClient();
  const service = new GrandstreamDidProvisioningService(client);
  try {
    const input = { did, ringGroup, trunkName };
    const plan = await service.inspect(input);
    console.log('[DID preflight]', JSON.stringify(plan, null, 2));
    if (!execute) {
      console.log('[DID] DRY RUN ONLY. No PBX writes sent.');
      return;
    }
    if (process.env.GRANDSTREAM_DID_CREATE_ENABLED !== 'true') {
      throw new Error('Creation disabled: set GRANDSTREAM_DID_CREATE_ENABLED=true only after approval and backup');
    }
    if (!flags.includes(`--confirm=${did}`)) throw new Error('Missing explicit --confirm=<DID>');
    if (plan.assessment === 'CONFLICT_REVIEW_REQUIRED') throw new Error('Existing pattern conflict. No write sent.');
    const result = await service.create(input);
    console.log('[DID creation result]', JSON.stringify(result, null, 2));
  } finally {
    await client.logout().catch(() => undefined);
  }
}
main().catch(error => {
  console.error('[DID creation failed]', error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
