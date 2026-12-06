import 'dotenv/config';

import { GrandstreamClient } from '../src/modules/grandstream/grandstream.client';

type ApiResponse = {
  channel?: unknown;
  total_item?: number;
  total_page?: number;
  page?: number;
};

type ActiveChannel = Record<string, unknown>;

function getChannels(
  response: ApiResponse | undefined,
): ActiveChannel[] {
  if (!Array.isArray(response?.channel)) {
    return [];
  }

  return response.channel.filter(
    (item): item is ActiveChannel =>
      typeof item === 'object' &&
      item !== null &&
      !Array.isArray(item),
  );
}

async function checkAction(
  client: GrandstreamClient,
  action: 'listBridgedChannels' | 'listUnBridgedChannels',
): Promise<void> {
  console.log(`\n========== ${action} ==========`);

  try {
    const result =
      await client.authenticatedRequest<ApiResponse>(action);

    const channels = getChannels(result.response);

    console.log('API status:', result.status);
    console.log('Total items:', result.response?.total_item);
    console.log('Total pages:', result.response?.total_page);
    console.log('Returned channels:', channels.length);

    for (const channel of channels) {
      console.log({
        channel: channel.channel,
        channel1: channel.channel1,
        channel2: channel.channel2,
        uniqueid: channel.uniqueid,
        uniqueid1: channel.uniqueid1,
        uniqueid2: channel.uniqueid2,
        callerid1: channel.callerid1,
        callerid2: channel.callerid2,
        callernum: channel.callernum,
        connectednum: channel.connectednum,
        state: channel.state,
        bridge_time: channel.bridge_time,
      });
    }
  } catch (error) {
    console.error(
      `${action} failed:`,
      error instanceof Error ? error.message : String(error),
    );
  }
}

async function main(): Promise<void> {
  const client = new GrandstreamClient();

  try {
    console.log('Checking Grandstream active-call APIs...');

    await checkAction(client, 'listBridgedChannels');
    await checkAction(client, 'listUnBridgedChannels');

    console.log('\nDiagnostic completed.');
  } finally {
    try {
      await client.logout();
    } catch (error) {
      console.error(
        'Logout failed:',
        error instanceof Error ? error.message : String(error),
      );
    }
  }
}

main().catch((error) => {
  console.error(
    'Diagnostic failed:',
    error instanceof Error ? error.message : String(error),
  );

  process.exitCode = 1;
});