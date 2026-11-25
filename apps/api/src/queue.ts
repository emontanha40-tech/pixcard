import { Queue } from 'bullmq';
import { Redis } from 'ioredis';

export const PIXCARD_QUEUES = {
  WHATSAPP_DISPATCH: 'pixcard-whatsapp-dispatch',
  NFSE_ISSUE: 'pixcard-nfse-issue',
  EXPIRATION_REFUND: 'pixcard-expiration-refund',
  BATCH_CSV: 'pixcard-batch-csv',
} as const;

export interface WhatsAppDispatchJobData {
  giftCardId: string;
  orderId: string;
}

export interface QueueRuntime {
  redisUrl: string;
  prefix: string;
  redis: Redis;
  queues: {
    WHATSAPP_DISPATCH: Queue<WhatsAppDispatchJobData>;
    NFSE_ISSUE: Queue;
    EXPIRATION_REFUND: Queue;
    BATCH_CSV: Queue;
  };
  ping(): Promise<string>;
  close(): Promise<void>;
}

export function createQueueRuntime(
  redisUrl = process.env.REDIS_URL ?? 'redis://127.0.0.1:6379',
  prefix = process.env.BULLMQ_PREFIX ?? 'pixcard',
): QueueRuntime {
  const redis = new Redis(redisUrl, {
    maxRetriesPerRequest: null,
    enableReadyCheck: true,
    lazyConnect: false,
  });

  const connection = { url: redisUrl };
  const queues = {
    WHATSAPP_DISPATCH: new Queue<WhatsAppDispatchJobData>(PIXCARD_QUEUES.WHATSAPP_DISPATCH, {
      connection,
      prefix,
      defaultJobOptions: {
        attempts: 5,
        backoff: { type: 'exponential', delay: 2000 },
        removeOnComplete: 500,
        removeOnFail: 500,
      },
    }),
    NFSE_ISSUE: new Queue(PIXCARD_QUEUES.NFSE_ISSUE, { connection, prefix }),
    EXPIRATION_REFUND: new Queue(PIXCARD_QUEUES.EXPIRATION_REFUND, { connection, prefix }),
    BATCH_CSV: new Queue(PIXCARD_QUEUES.BATCH_CSV, { connection, prefix }),
  };

  return {
    redisUrl,
    prefix,
    redis,
    queues,
    async ping() {
      return redis.ping();
    },
    async close() {
      await Promise.all(Object.values(queues).map((q) => q.close()));
      redis.disconnect();
    },
  };
}
