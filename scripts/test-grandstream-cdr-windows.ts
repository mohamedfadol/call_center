
import 'dotenv/config';
import {
  GrandstreamClient,
} from '../src/modules/grandstream/grandstream.client';

type Window = {
  name: string;
  startTime: string;
  endTime: string;
};

const windows: Window[] = [
  {
    name: 'FULL_DAY',
    startTime: '2026-11-22 00:00:00',
    endTime: '2026-11-22 23:59:59',
  },
  {
    name: 'THREE_HOURS',
    startTime: '2026-11-22 07:42:33',
    endTime: '2026-11-22 10:42:33',
  },
  {
    name: 'ROUNDED_HOURS',
    startTime: '2026-11-22 07:00:00',
    endTime: '2026-11-22 11:00:00',
  },
  {
    name: 'ONE_HOUR',
    startTime: '2026-11-22 09:00:00',
    endTime: '2026-11-22 10:00:00',
  },
];

async function main(): Promise<void> {
  const client = new GrandstreamClient();

  try {
    for (const window of windows) {
      console.log('\n[CDR Window Test] Starting', window);

      try {
        const records = await client.getCdrRecords({
          startTime: window.startTime,
          endTime: window.endTime,
          offset: 0,
          numRecords: 100,
        });

        console.log('[CDR Window Test] Result', {
          name: window.name,
          count: records.length,
          cdrIds: records.map((record) => record.cdr),
          uniqueids: records.map(
            (record) =>
              record.main_cdr?.uniqueid ??
              record.uniqueid ??
              null,
          ),
        });
      } catch (error) {
        console.error('[CDR Window Test] Failed', {
          name: window.name,
          message:
            error instanceof Error
              ? error.message
              : String(error),
        });
      }
    }
  } finally {
    await client.logout();
  }
}

main().catch((error) => {
  console.error('[CDR Window Test] Fatal', error);
  process.exitCode = 1;
});
