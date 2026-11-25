import { Queue } from 'bullmq';
import { Redis } from 'ioredis';

export const PIXCARD_QUEUES = {
  WHATSAPP_DISPATCH: 'pixcard-whatsapp-dispatch',
  NFSE_ISSUE: 'pixcard-nfse-issue',
  EXPIRATION_REFUND: 'pixcard-expiration-refund',
  BATCH_CSV: 'pixcard-batch-csv',
} as const;

export interface QueueRuntime {
  redis: Redis;
  queues: Record<keyof typeof PIXCARD_QUEUES, Queue>;
  ping(): Promise<string>;
  close(): Promise<void>;
}

export function createQueueRuntime(redisUrl = process.env.REDIS_URL ?? 'redis://127.0.0.1:6379'): QueueRuntime {
  const redis = new Redis(redisUrl, {
    maxRetriesPerRequest: null,
    enableReadyCheck: true,
    lazyConnect: false,
  });

  const connection = { url: redisUrl };
  const queues: Record<keyof typeof PIXCARD_QUEUES, Queue> = {
    WHATSAPP_DISPATCH: new Queue(PIXCARD_QUEUES.WHATSAPP_DISPATCH, { connection }),
    NFSE_ISSUE: new Queue(PIXCARD_QUEUES.NFSE_ISSUE, { connection }),
    EXPIRATION_REFUND: new Queue(PIXCARD_QUEUES.EXPIRATION_REFUND, { connection }),
    BATCH_CSV: new Queue(PIXCARD_QUEUES.BATCH_CSV, { connection }),
  };

  return {
    redis,
    queues,
    async ping() {
      return redis.ping();
    },
    async close() {
      await Promise.all(Object.values(queues).map((q) => q.close()));
      await redis.quit();
    },
  };
}
