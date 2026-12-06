import 'dotenv/config';
import { PrismaClient } from '../generated/prisma/client';

import { PrismaMariaDb } from '@prisma/adapter-mariadb';
import { Queue } from 'bullmq';

const DID = '+966114885180';
const QUEUE_NAME = 'grandstream-config-sync';

function databaseConfig() {
  const raw = process.env.DATABASE_URL;
  if (!raw) throw new Error('DATABASE_URL is required; refusing to guess database credentials');
  const url = new URL(raw);
  if (!['mysql:', 'mariadb:'].includes(url.protocol)) throw new Error('DATABASE_URL must use mysql:// or mariadb://');
  const database = decodeURIComponent(url.pathname.replace(/^\//, ''));
  if (!database) throw new Error('DATABASE_URL has no database name');
  return {
    host: url.hostname,
    port: Number(url.port || 3306),
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    database,
    connectionLimit: 5,
    acquireTimeout: 30000,
  };
}

async function main() {
  const prisma = new PrismaClient({ adapter: new PrismaMariaDb(databaseConfig()) });
  const queue = new Queue(QUEUE_NAME, {
    connection: {
      host: process.env.REDIS_HOST || '127.0.0.1',
      port: Number(process.env.REDIS_PORT || 6379),
      password: process.env.REDIS_PASSWORD || undefined,
    },
  });
  try {
    // Fail early if Redis is unavailable, before changing database state.
    await queue.waitUntilReady();
    await prisma.$connect();

    const result = await prisma.$transaction(async (tx) => {
      const phone = await tx.pbxPhoneNumber.findUnique({ where: { phoneNumber: DID } });
      if (!phone) throw new Error(`DID not found: ${DID}`);
      if (!phone.enabled) throw new Error('DID is disabled');
      if (phone.trunkKey !== 'STC_SIP') throw new Error(`Unexpected trunk: ${phone.trunkKey}`);
      const pending = await tx.pbxConfigJob.count({
        where: { phoneNumberId: phone.id, status: { in: ['PENDING', 'PROCESSING'] } },
      });
      if (pending > 0) throw new Error('An active DID sync job already exists; refusing duplicate retry');
      const updated = await tx.pbxPhoneNumber.update({
        where: { id: phone.id, version: phone.version },
        data: { version: { increment: 1 }, syncStatus: 'PENDING' },
      });
      const job = await tx.pbxConfigJob.create({
        data: {
          organizationId: updated.organizationId,
          phoneNumberId: updated.id,
          version: updated.version,
          status: 'PENDING',
        },
      });
      return { jobId: job.id, version: updated.version };
    }, { maxWait: 30000, timeout: 30000 });

    console.log('[DID retry] Database job created', result);
    try {
      await queue.add('sync-did', { configJobId: result.jobId }, {
        jobId: result.jobId,
        attempts: 3,
        backoff: { type: 'exponential', delay: 2000 },
        removeOnComplete: { age: 86400 },
        removeOnFail: false,
      });
      console.log('[DID retry] Job queued successfully', result);
    } catch (error) {
      console.error('[DID retry] Queue publish failed; database job remains PENDING for reconciliation:', result.jobId);
      throw error;
    }
  } finally {
    await queue.close();
    await prisma.$disconnect();
  }
}   

main().catch(error => {
  console.error('[DID retry] Failed:', error);
  process.exitCode = 1;
});
