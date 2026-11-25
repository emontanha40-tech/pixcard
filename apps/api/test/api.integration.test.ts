import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Writable } from 'node:stream';
import test, { after, before } from 'node:test';
import { MockPixCashInAdapter, MockWhatsAppAdapter } from '@pixcard/core';
import { createDatabasePool, type DatabasePool, LedgerRepository, runMigrations } from '@pixcard/database';
import { createExternalAdapters } from '../src/adapters.js';
import { createQueueRuntime, type QueueRuntime } from '../src/queue.js';
import { buildServer } from '../src/server.js';

let pool: DatabasePool;
let queueRuntime: QueueRuntime;
let ledgerRepo: LedgerRepository;

before(async () => {
  pool = createDatabasePool();
  await runMigrations(pool);
  queueRuntime = createQueueRuntime(undefined, `pixcard_test_${randomUUID().slice(0, 8)}`);
  ledgerRepo = new LedgerRepository(pool);
});

after(async () => {
  await queueRuntime.close();
  await pool.end();
});

async function waitForCondition(check: () => Promise<boolean>, timeoutMs = 6000): Promise<void> {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (await check()) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`Timed out after ${timeoutMs}ms waiting for condition`);
}

test('API /health, invariants, and Pino LGPD PII redaction work cleanly', async () => {
  const logChunks: string[] = [];
  const logStream = new Writable({
    write(chunk, _encoding, callback) {
      logChunks.push(chunk.toString());
      callback();
    },
  });

  const app = buildServer({ pool, queueRuntime, loggerStream: logStream, startWorkers: false });

  app.log.info(
    {
      recipientCpf: '52998224725',
      recipientWhatsapp: '+5511987654321',
      pixKey: 'maria@example.com',
      otpCode: '123456',
      orderId: 'ord_safe_1',
    },
    'PII redaction smoke check',
  );

  const healthRes = await app.inject({ method: 'GET', url: '/health' });
  assert.equal(healthRes.statusCode, 200);
  const healthBody = healthRes.json() as {
    status: string;
    phase: number;
    dependencies: { postgres: string; redis: string; ledgerBalanced: boolean };
  };
  assert.equal(healthBody.status, 'ok');
  assert.equal(healthBody.phase, 2);
  assert.equal(healthBody.dependencies.postgres, 'ok');
  assert.equal(healthBody.dependencies.redis, 'ok');
  assert.equal(healthBody.dependencies.ledgerBalanced, true);

  const invRes = await app.inject({ method: 'GET', url: '/api/v1/system/invariants' });
  assert.equal(invRes.statusCode, 200);
  const invBody = invRes.json() as { product: string; adapterMode: string; defaultPlatformFeeCents: number };
  assert.equal(invBody.product, 'PixCard');
  assert.equal(invBody.adapterMode, 'mock');
  assert.equal(invBody.defaultPlatformFeeCents, 990);

  const allLogs = logChunks.join('\n');
  assert.equal(allLogs.includes('52998224725'), false);
  assert.equal(allLogs.includes('987654321'), false);
  assert.equal(allLogs.includes('maria@example.com'), false);
  assert.equal(allLogs.includes('123456'), false);
  assert.equal(allLogs.includes('[REDACTED]'), true);

  await app.close();
});

test('Phase 2 E2E: B2C order -> signed webhook (2x idempotent) -> Ledger -> BullMQ immediate WhatsApp dispatch', async () => {
  const adapters = createExternalAdapters('mock');
  const mockCashIn = adapters.pixCashIn as MockPixCashInAdapter;
  const mockWa = adapters.whatsapp as MockWhatsAppAdapter;

  const logChunks: string[] = [];
  const logStream = new Writable({
    write(chunk, _encoding, callback) {
      logChunks.push(chunk.toString());
      callback();
    },
  });

  const app = buildServer({ pool, queueRuntime, adapters, loggerStream: logStream, startWorkers: true });

  const custodyBefore = await ledgerRepo.getAccountBalanceCents('LIABILITY_GIFT_CUSTODY');
  const revenueBefore = await ledgerRepo.getAccountBalanceCents('REVENUE_PLATFORM_FEE');

  const idempotencyKey = `e2e-imm-${randomUUID()}`;
  const createRes = await app.inject({
    method: 'POST',
    url: '/api/v1/orders/b2c',
    headers: { 'idempotency-key': idempotencyKey },
    payload: {
      netAmountCents: 10000,
      themeId: 'aniversario',
      personalMessage: 'Parabens pelo seu dia!',
      buyer: {
        name: 'Carlos Comprador',
        cpf: '111.444.777-35',
        whatsapp: '(11) 99111-2222',
      },
      recipient: {
        name: 'Ana Presenteada',
        cpf: '529.982.247-25',
        whatsapp: '(11) 98222-3333',
      },
    },
  });

  assert.equal(createRes.statusCode, 201);
  const createdBody = createRes.json() as {
    order: {
      id: string;
      status: string;
      pricing: { netAmountCents: number; feeCents: number; grossAmountCents: number };
      pix: { providerTxId: string; qrCodePayload: string };
      giftCards: Array<{ id: string; status: string }>;
    };
  };
  assert.equal(createdBody.order.pricing.netAmountCents, 10000);
  assert.equal(createdBody.order.pricing.feeCents, 990);
  assert.equal(createdBody.order.pricing.grossAmountCents, 10990);
  assert.equal(createdBody.order.status, 'PENDING_PAYMENT');

  const webhookPayload = JSON.stringify({
    eventId: `evt_${randomUUID()}`,
    providerTxId: createdBody.order.pix.providerTxId,
    paidAmountCents: 10990,
    paidAt: new Date().toISOString(),
    endToEndId: `E2E${randomUUID().replace(/-/g, '').slice(0, 16)}`,
  });

  // 1) Unsigned / tampered webhook MUST be rejected
  const badSigRes = await app.inject({
    method: 'POST',
    url: '/api/v1/webhooks/pix/cash-in',
    headers: { 'content-type': 'application/json', 'x-pix-signature': 'invalid-signature' },
    payload: webhookPayload,
  });
  assert.equal(badSigRes.statusCode, 401);

  // 2) Signed webhook settles order, posts Ledger, and enqueues BullMQ WhatsApp dispatch
  const signature = mockCashIn.signWebhookPayload(webhookPayload);
  const settleRes1 = await app.inject({
    method: 'POST',
    url: '/api/v1/webhooks/pix/cash-in',
    headers: { 'content-type': 'application/json', 'x-pix-signature': signature },
    payload: webhookPayload,
  });
  assert.equal(settleRes1.statusCode, 200);
  const settleBody1 = settleRes1.json() as { status: string; alreadyProcessed: boolean };
  assert.equal(settleBody1.status, 'settled');
  assert.equal(settleBody1.alreadyProcessed, false);

  // 3) Duplicate webhook replay MUST NOT duplicate Ledger or WhatsApp
  const settleRes2 = await app.inject({
    method: 'POST',
    url: '/api/v1/webhooks/pix/cash-in',
    headers: { 'content-type': 'application/json', 'x-pix-signature': signature },
    payload: webhookPayload,
  });
  assert.equal(settleRes2.statusCode, 200);
  const settleBody2 = settleRes2.json() as { status: string; alreadyProcessed: boolean };
  assert.equal(settleBody2.status, 'duplicate_ignored');
  assert.equal(settleBody2.alreadyProcessed, true);

  // Verify Ledger balances moved exactly once
  assert.equal(await ledgerRepo.getAccountBalanceCents('LIABILITY_GIFT_CUSTODY'), custodyBefore + 10000);
  assert.equal(await ledgerRepo.getAccountBalanceCents('REVENUE_PLATFORM_FEE'), revenueBefore + 990);
  assert.equal((await ledgerRepo.getTrialBalance()).isBalanced, true);

  // Wait for BullMQ worker to process WhatsApp dispatch and update PostgreSQL
  await waitForCondition(async () => {
    const orderRes = await app.inject({ method: 'GET', url: `/api/v1/orders/${createdBody.order.id}` });
    const data = orderRes.json() as { order: { giftCards: Array<{ dispatchedAt: string | null }> } };
    return Boolean(data.order.giftCards[0]?.dispatchedAt);
  });

  assert.equal(mockWa.outbox.length, 1);
  assert.equal(mockWa.outbox[0]?.kind, 'GIFT_CARD_LINK');

  // Verify LGPD: no raw CPF or WhatsApp leaked in API/Worker logs
  const allLogs = logChunks.join('\n');
  assert.equal(allLogs.includes('52998224725'), false);
  assert.equal(allLogs.includes('982223333'), false);
  assert.equal(allLogs.includes('Ana Presenteada'), false);

  await app.close();
});

test('Phase 2 E2E: Scheduled B2C order holds WhatsApp delivery in BullMQ delayed queue', async () => {
  const adapters = createExternalAdapters('mock');
  const mockCashIn = adapters.pixCashIn as MockPixCashInAdapter;
  const mockWa = adapters.whatsapp as MockWhatsAppAdapter;
  const app = buildServer({ pool, queueRuntime, adapters, startWorkers: true });

  const futureDate = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();
  const createRes = await app.inject({
    method: 'POST',
    url: '/api/v1/orders/b2c',
    payload: {
      idempotencyKey: `e2e-sched-${randomUUID()}`,
      netAmountCents: 20000,
      themeId: 'celebracao',
      scheduledAt: futureDate,
      buyer: {
        name: 'Pedro Comprador',
        cpf: '111.444.777-35',
        whatsapp: '(11) 99333-4444',
      },
      recipient: {
        name: 'Julia Presenteada',
        cpf: '529.982.247-25',
        whatsapp: '(11) 98444-5555',
      },
    },
  });
  assert.equal(createRes.statusCode, 201);
  const created = createRes.json() as {
    order: {
      id: string;
      pix: { providerTxId: string };
      giftCards: Array<{ id: string }>;
    };
  };

  const payload = JSON.stringify({
    eventId: `evt_sched_${randomUUID()}`,
    providerTxId: created.order.pix.providerTxId,
    paidAmountCents: 20990,
    paidAt: new Date().toISOString(),
    endToEndId: `E2ESCH${randomUUID().replace(/-/g, '').slice(0, 14)}`,
  });

  const settleRes = await app.inject({
    method: 'POST',
    url: '/api/v1/webhooks/pix/cash-in',
    headers: {
      'content-type': 'application/json',
      'x-pix-signature': mockCashIn.signWebhookPayload(payload),
    },
    payload,
  });
  assert.equal(settleRes.statusCode, 200);
  const settleBody = settleRes.json() as { dispatches: Array<{ giftCardId: string; delayMs: number }> };
  assert.ok((settleBody.dispatches[0]?.delayMs ?? 0) > 60 * 60 * 1000);

  const orderRes = await app.inject({ method: 'GET', url: `/api/v1/orders/${created.order.id}` });
  const orderBody = orderRes.json() as {
    order: { status: string; giftCards: Array<{ id: string; status: string; dispatchedAt: string | null }> };
  };
  assert.equal(orderBody.order.status, 'PAID');
  assert.equal(orderBody.order.giftCards[0]?.status, 'PAID_SCHEDULED');
  assert.equal(orderBody.order.giftCards[0]?.dispatchedAt, null);

  // Confirm BullMQ holds the delayed job and did NOT send WhatsApp prematurely
  const jobId = `dispatch_${created.order.giftCards[0]!.id}`;
  const job = await queueRuntime.queues.WHATSAPP_DISPATCH.getJob(jobId);
  assert.ok(job);
  assert.equal(await job.getState(), 'delayed');
  assert.equal(mockWa.outbox.length, 0);

  // Clean up test delayed job
  await job.remove();
  await app.close();
});
