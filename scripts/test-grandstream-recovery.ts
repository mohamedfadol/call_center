import 'dotenv/config';

import { GrandstreamRecoveryService } from '../src/modules/grandstream/grandstream-recovery.service';
import { GrandstreamCallTrackerService } from '../src/modules/grandstream/grandstream-call-tracker.service';

async function main(): Promise<void> { 
  process.env.GRANDSTREAM_CDR_DRY_RUN = 'true';

  console.log('[Recovery Test] Starting...');
  console.log('[Recovery Test] Dry Run enabled');

  const tracker = new GrandstreamCallTrackerService();
  const recovery = new GrandstreamRecoveryService(tracker);

  await recovery.auditUnfinishedCalls('STARTUP');

  console.log('[Recovery Test] Completed');
}

main().catch((error) => {
  console.error('[Recovery Test] Failed:', error);
  process.exitCode = 1;
});