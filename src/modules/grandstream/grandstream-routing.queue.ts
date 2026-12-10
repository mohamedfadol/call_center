import { Queue, type ConnectionOptions } from "bullmq";
import { createGrandstreamConfigQueue } from "./grandstream-config.queue";
import type { OutboundJobPayload } from "./grandstream-outbound.service";

export const OUTBOUND_QUEUE_NAME = "grandstream-outbound-config";

export function routingRedisConnection(): ConnectionOptions {
  return {
    host: process.env.REDIS_HOST ?? "127.0.0.1",
    port: Number(process.env.REDIS_PORT ?? 6379),
    ...(process.env.REDIS_PASSWORD
      ? { password: process.env.REDIS_PASSWORD }
      : {}),
    maxRetriesPerRequest: null,
  };
}

export function createRoutingQueues(connection: ConnectionOptions) {
  return {
    inbound: createGrandstreamConfigQueue(connection),
    outbound: new Queue<OutboundJobPayload>(OUTBOUND_QUEUE_NAME, {
      connection,
    }),
  };
}
