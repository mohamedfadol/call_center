import 'dotenv/config';
import { GrandstreamClient } from '../src/modules/grandstream/grandstream.client';

async function main(): Promise<void> {
  const client = new GrandstreamClient();

  try {
    console.log('[Grandstream] Reading inbound route #1...');

    const result = await client.authenticatedRequest<Record<string, unknown>>(
      'getInboundRoute',
      {
        inbound_route: '1',
      },
    );

    console.log(
      '[Grandstream] Inbound Route Response:',
      JSON.stringify(result.response, null, 2),
    );
  } finally {
    await client.logout().catch((error) => {
      console.error('[Grandstream] Logout failed:', error);
    });
  }
}

main().catch((error) => {
  console.error('[Grandstream] Test failed:', error);
  process.exitCode = 1;
});
