import Redis from 'ioredis';

export const presenceRedis = new Redis({
  host: process.env.REDIS_HOST || '127.0.0.1',
  port: Number(process.env.REDIS_PORT || 6379),
  password: process.env.REDIS_PASSWORD || undefined,
  lazyConnect: true,
  maxRetriesPerRequest: 1,
});

presenceRedis.on('error', (error) => {
  console.error('[Agent Presence] Redis error:', error.message);
});

export async function connectPresenceRedis(): Promise<void> {
  if (presenceRedis.status === 'wait') {
    await presenceRedis.connect();
  }

  await presenceRedis.ping();
}
