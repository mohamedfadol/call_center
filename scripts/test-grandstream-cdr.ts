
import 'dotenv/config';

import {GrandstreamClient} from '../src/modules/grandstream/grandstream.client';

function formatPbxTime(date: Date): string {
  const timeZone = process.env.GRANDSTREAM_TIMEZONE ?? 'Asia/Riyadh';
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);

  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]),);

  return (
    `${values.year}-${values.month}-${values.day} ` +
    `${values.hour}:${values.minute}:${values.second}`
  );
}

async function main(): Promise<void> {
  const client = new GrandstreamClient();
  try { 
    const startTime = process.env.CDR_TEST_START ?? '2026-11-17 00:00:00';
    const endTime = process.env.CDR_TEST_END ?? '2026-11-18 00:00:00';
    console.log('[CDR Test] Requesting records', {
      startTime,
      endTime,
      timeZone:
        process.env.GRANDSTREAM_TIMEZONE ?? 'Asia/Riyadh',
      currentPbxTime: formatPbxTime(new Date()),
    });

    const records = await client.getCdrRecords({
      startTime,
      endTime,
      offset: 0,
      numRecords: 100,
    });

console.log(
  '[CDR Test] First record structure:',
  JSON.stringify(records[0] ?? null, null, 2),
);

console.log(
  '[CDR Test] Record field names:',
  records.map((record) => Object.keys(record)),
);

    console.log('[CDR Test] Records returned:', records.length);
    console.table(
      records.map((record) => {
        const main = record.main_cdr ?? record;

        return {
          uniqueid: main.uniqueid ?? null,
          caller: main.src ?? null,
          callee: main.dst ?? null,
          start: main.start ?? null,
          answer: main.answer ?? null,
          end: main.end ?? null,
          disposition: main.disposition ?? null,
          duration: main.duration ?? null,
          billsec: main.billsec ?? null,
        };
      }),
    );

    const summary: Record<string, number> = {};
    for (const record of records) {
      const main = record.main_cdr ?? record;
      const disposition = String(main.disposition ?? 'UNKNOWN').toUpperCase();
      summary[disposition] = (summary[disposition] ?? 0) + 1;
    }
    console.log('[CDR Test] Disposition summary:', summary);
    if (records.length === 100) {
      console.warn('[CDR Test] Page is full. More records may exist.',);
    }
    console.log('[CDR Test] Completed successfully');
  } finally {
    await client.logout();
  }
}

main().catch((error: unknown) => {
  console.error('[CDR Test] Failed:',error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
