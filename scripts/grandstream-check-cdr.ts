import 'dotenv/config';

import { GrandstreamClient } from '../src/modules/grandstream/grandstream.client';

type CdrRecord = Record<string, unknown>;

interface CdrResponse {
  cdr_root?: CdrRecord[];
  total_item?: number;
  total_page?: number;
}

function asRecord(value: unknown): CdrRecord | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }

  return value as CdrRecord;
}

function summarizeCdr(record: CdrRecord) {
  const main = asRecord(record.main_cdr) ?? record;

  const children = Object.entries(record)
    .filter(([key]) => /^sub_cdr_\d+$/.test(key))
    .map(([, value]) => asRecord(value))
    .filter((value): value is CdrRecord => value !== null);

  const entries = children.length > 0 ? children : [main];

  return {
    cdr: record.cdr,
    start: main.start,
    src: main.src,
    dst: main.dst,
    uniqueids: [...new Set(
      entries.map((item) => String(item.uniqueid ?? '')).filter(Boolean),
    )],
    dispositions: [...new Set(
      entries.map((item) => String(item.disposition ?? '')).filter(Boolean),
    )],
    duration: main.duration,
    billsec: main.billsec,
    subRecords: children.length,
  };
}

async function checkQuery(
  client: GrandstreamClient,
  name: string,
  fields: Record<string, unknown>,
): Promise<void> {
  console.log(`\n========== ${name} ==========`);

  try {
    const result = await client.authenticatedRequest<CdrResponse>(
      'cdrapi',
      fields,
    );

    const records = result.response?.cdr_root ?? [];

    console.log({
      status: result.status,
      returned: records.length,
      totalItem: result.response?.total_item,
      totalPage: result.response?.total_page,
    });

    if (!Array.isArray(records)) {
      console.log('Unexpected CDR response structure');
      return;
    }

    for (const record of records.slice(0, 5)) {
      console.log(summarizeCdr(record));
    }
  } catch (error) {
    console.error(
      `${name} failed:`,
      error instanceof Error ? error.message : String(error),
    );
  }
}

async function main(): Promise<void> {
  const client = new GrandstreamClient();

  try {
    const queries = [
      {
        name: 'Default',
        fields: {
          format: 'json',
          numRecords: 5,
        },
      },
      {
        name: 'Descending by start',
        fields: {
          format: 'json',
          numRecords: 5,
          sidx: 'start',
          sord: 'desc',
        },
      },
      {
        name: 'Descending by AcctId',
        fields: {
          format: 'json',
          numRecords: 5,
          sidx: 'AcctId',
          sord: 'desc',
        },
      },
      {
        name: 'Page 2',
        fields: {
          format: 'json',
          numRecords: 5,
          page: 2,
        },
      },
    ];

    for (const query of queries) {
      await checkQuery(client, query.name, query.fields);
    }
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
  console.error(error);
  process.exitCode = 1;
});