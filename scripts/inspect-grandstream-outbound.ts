import 'dotenv/config';
import { GrandstreamClient } from '../src/modules/grandstream/grandstream.client';

/** Read-only outbound route discovery. Does not create, edit, or apply routes. */
async function main(): Promise<void> {
  const client = new GrandstreamClient();
  try {
    const actions = ['listOutboundRoute'];
    for (const action of actions) {
      try {
        const result = await client.authenticatedRequest<Record<string, unknown>>(action);
        console.log(JSON.stringify({ action, result }, null, 2));
      } catch (error) {
        console.error(`[${action}] Not confirmed on this firmware:`, error instanceof Error ? error.message : String(error));
        process.exitCode = 1;
      }
    }
  } finally {
    await client.logout();
  }
}
main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
