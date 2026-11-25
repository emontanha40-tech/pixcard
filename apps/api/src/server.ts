import Fastify, { type FastifyInstance } from 'fastify';
import {
  buildPinoRedactionConfig,
  DEFAULT_PLATFORM_FEE_CENTS,
  GIFT_NET_PRESETS_CENTS,
} from '@pixcard/core';
import {
  BatchOperationsRepository,
  createDatabasePool,
  type DatabasePool,
  FiscalExpirationRepository,
  getLatestMigrationVersion,
  LedgerRepository,
  OrderGiftCardRepository,
  RedemptionRepository,
} from '@pixcard/database';
import { createExternalAdapters, type ExternalAdapters } from './adapters.js';
import { createQueueRuntime, PIXCARD_QUEUES, type QueueRuntime } from './queue.js';
import { registerBatchOpsRoutes } from './routes/batch-ops.routes.js';
import { registerOrderRoutes } from './routes/orders.routes.js';
import { registerRedemptionRoutes } from './routes/redemption.routes.js';
import { DictValidationService } from './services/dict-validation.service.js';
import { OtpService } from './services/otp.service.js';
import { RedisRateLimiter } from './services/rate-limit.service.js';
import { RiskControlService } from './services/risk-control.service.js';
import { createExpirationRefundWorker } from './workers/expiration-refund.worker.js';
import { createNfseIssueWorker } from './workers/nfse.worker.js';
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
  const redemptionRepo = new RedemptionRepository(pool);
  const fiscalRepo = new FiscalExpirationRepository(pool);
  const batchOpsRepo = new BatchOperationsRepository(pool);
  const otpService = new OtpService(queueRuntime.redis, adapters.whatsapp, queueRuntime.prefix);
  const rateLimiter = new RedisRateLimiter(queueRuntime.redis, queueRuntime.prefix);
  const dictValidationService = new DictValidationService(queueRuntime.redis, queueRuntime.prefix);
  const riskControl = new RiskControlService(queueRuntime.redis, queueRuntime.prefix);

  const ownsPool = !options.pool;
  const ownsQueue = !options.queueRuntime;

  const loggerConfig = {
    level: process.env.LOG_LEVEL ?? 'info',
    redact: buildPinoRedactionConfig(),
    ...(options.loggerStream ? { stream: options.loggerStream } : {}),
  };

  const app = Fastify({
    logger: loggerConfig,
    bodyLimit: 2 * 1024 * 1024,
  });

  // Security headers hardening
  app.addHook('onSend', async (_request, reply, payload) => {
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('X-Frame-Options', 'DENY');
    reply.header('Referrer-Policy', 'no-referrer');
    reply.header('Cache-Control', 'no-store');
    return payload;
  });

  const startWorkers = options.startWorkers !== false;
  const whatsappWorker = startWorkers
    ? createWhatsAppDispatchWorker({
        redisUrl: queueRuntime.redisUrl,
        prefix: queueRuntime.prefix,
        orderRepo,
        adapters,
        logger: app.log,
      })
    : null;

  const nfseWorker = startWorkers
    ? createNfseIssueWorker({
        redisUrl: queueRuntime.redisUrl,
        prefix: queueRuntime.prefix,
        orderRepo,
        fiscalRepo,
        adapters,
        logger: app.log,
      })
    : null;

  const expirationWorker = startWorkers
    ? createExpirationRefundWorker({
        redisUrl: queueRuntime.redisUrl,
        prefix: queueRuntime.prefix,
        fiscalRepo,
        adapters,
        logger: app.log,
      })
    : null;

  // Automatic recurring 30-day expiration sweep scheduler (every hour)
  if (startWorkers && process.env.DISABLE_EXPIRATION_SCHEDULER !== 'true') {
    void queueRuntime.queues.EXPIRATION_REFUND.upsertJobScheduler(
      'pixcard-expiration-sweep-hourly',
      { every: 60 * 60 * 1000 },
      { name: 'sweep-expired-gift-cards', data: {} },
    ).catch((err) => {
      app.log.warn({ err: (err as Error).message }, 'Could not register recurring expiration sweep scheduler');
    });
  }

  app.get('/health', async (_request, reply) => {
    try {
      await pool.query('SELECT 1');
      const redisPong = await queueRuntime.ping();
      const trialBalance = await ledgerRepo.getTrialBalance();

      const ok = redisPong === 'PONG' && trialBalance.isBalanced;
      return reply.code(ok ? 200 : 503).send({
        status: ok ? 'ok' : 'degraded',
        service: 'pixcard-api',
        version: '1.0.0',
        phase: 5,
        adapterMode: adapters.mode,
        dependencies: {
          postgres: 'ok',
          redis: redisPong === 'PONG' ? 'ok' : 'error',
          ledgerBalanced: trialBalance.isBalanced,
          workers: {
            whatsappDispatch: Boolean(whatsappWorker),
            nfseIssue: Boolean(nfseWorker),
            expirationRefund: Boolean(expirationWorker),
          },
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
      version: '1.0.0',
      phase: 5,
      adapterMode: adapters.mode,
      opsAuthRequired: Boolean(process.env.OPS_ADMIN_TOKEN?.trim()) || adapters.mode === 'production',
      currencyUnit: 'BRL_INTEGER_CENTS',
      netPresetsCents: GIFT_NET_PRESETS_CENTS,
      defaultPlatformFeeCents: DEFAULT_PLATFORM_FEE_CENTS,
      latestMigration,
      ledgerBalanced: trialBalance.isBalanced,
      queuesConfigured: Object.values(PIXCARD_QUEUES),
    };
  });

  void app.register(async (instance) => {
    await registerOrderRoutes(instance, { orderRepo, adapters, queueRuntime, rateLimiter, dictValidationService, riskControl });
    await registerRedemptionRoutes(instance, { redemptionRepo, otpService, rateLimiter, adapters, queueRuntime, riskControl });
    await registerBatchOpsRoutes(instance, { batchOpsRepo, fiscalRepo, adapters, dictValidationService, riskControl });
  });

  app.addHook('onClose', async () => {
    if (whatsappWorker) await whatsappWorker.close(true);
    if (nfseWorker) await nfseWorker.close(true);
    if (expirationWorker) await expirationWorker.close(true);
    if (ownsQueue) await queueRuntime.close();
    if (ownsPool) await pool.end();
  });

  return app;
}
