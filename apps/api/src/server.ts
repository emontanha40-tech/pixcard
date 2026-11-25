import Fastify, { type FastifyInstance } from 'fastify';
import {
  buildPinoRedactionConfig,
  DEFAULT_PLATFORM_FEE_CENTS,
  GIFT_NET_PRESETS_CENTS,
} from '@pixcard/core';
import {
  createDatabasePool,
  type DatabasePool,
  getLatestMigrationVersion,
  LedgerRepository,
  OrderGiftCardRepository,
} from '@pixcard/database';
import { createExternalAdapters, type ExternalAdapters } from './adapters.js';
import { createQueueRuntime, PIXCARD_QUEUES, type QueueRuntime } from './queue.js';
import { registerOrderRoutes } from './routes/orders.routes.js';
import { createWhatsAppDispatchWorker } from './workers/whatsapp-dispatch.worker.js';

export interface AppServerOptions {
  pool?: DatabasePool;
  queueRuntime?: QueueRuntime;
  adapters?: ExternalAdapters;
  loggerStream?: NodeJS.WritableStream;
  startWorkers?: boolean;
}

export function buildServer(options: AppServerOptions = {}): FastifyInstance {
  const pool = options.pool ?? createDatabasePool();
  const queueRuntime = options.queueRuntime ?? createQueueRuntime();
  const adapters = options.adapters ?? createExternalAdapters();
  const ledgerRepo = new LedgerRepository(pool);
  const orderRepo = new OrderGiftCardRepository(pool);

  const ownsPool = !options.pool;
  const ownsQueue = !options.queueRuntime;

  const loggerConfig = {
    level: process.env.LOG_LEVEL ?? 'info',
    redact: buildPinoRedactionConfig(),
    ...(options.loggerStream ? { stream: options.loggerStream } : {}),
  };

  const app = Fastify({
    logger: loggerConfig,
  });

  const whatsappWorker =
    options.startWorkers !== false
      ? createWhatsAppDispatchWorker({
          redisUrl: queueRuntime.redisUrl,
          prefix: queueRuntime.prefix,
          orderRepo,
          adapters,
          logger: app.log,
        })
      : null;

  app.get('/health', async (_request, reply) => {
    try {
      await pool.query('SELECT 1');
      const redisPong = await queueRuntime.ping();
      const trialBalance = await ledgerRepo.getTrialBalance();

      const ok = redisPong === 'PONG' && trialBalance.isBalanced;
      return reply.code(ok ? 200 : 503).send({
        status: ok ? 'ok' : 'degraded',
        service: 'pixcard-api',
        phase: 2,
        dependencies: {
          postgres: 'ok',
          redis: redisPong === 'PONG' ? 'ok' : 'error',
          ledgerBalanced: trialBalance.isBalanced,
          whatsappWorkerRunning: Boolean(whatsappWorker),
        },
        timestamp: new Date().toISOString(),
      });
    } catch (error) {
      app.log.error({ err: error }, 'Health check failed');
      return reply.code(503).send({
        status: 'error',
        service: 'pixcard-api',
        timestamp: new Date().toISOString(),
      });
    }
  });

  app.get('/api/v1/system/invariants', async () => {
    const latestMigration = await getLatestMigrationVersion(pool);
    const trialBalance = await ledgerRepo.getTrialBalance();
    return {
      product: 'PixCard',
      phase: 2,
      adapterMode: adapters.mode,
      currencyUnit: 'BRL_INTEGER_CENTS',
      netPresetsCents: GIFT_NET_PRESETS_CENTS,
      defaultPlatformFeeCents: DEFAULT_PLATFORM_FEE_CENTS,
      latestMigration,
      ledgerBalanced: trialBalance.isBalanced,
      queuesConfigured: Object.values(PIXCARD_QUEUES),
    };
  });

  void app.register(async (instance) => {
    await registerOrderRoutes(instance, { orderRepo, adapters, queueRuntime });
  });

  app.addHook('onClose', async () => {
    if (whatsappWorker) {
      await whatsappWorker.close(true);
    }
    if (ownsQueue) {
      await queueRuntime.close();
    }
    if (ownsPool) {
      await pool.end();
    }
  });

  return app;
}
