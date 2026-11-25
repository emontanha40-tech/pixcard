import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Writable } from 'node:stream';
import test, { after, before } from 'node:test';
import { MockPixCashInAdapter, MockWhatsAppAdapter } from '@pixcard/core';
import {
  createDatabasePool,
  type DatabasePool,
  FiscalExpirationRepository,
  LedgerRepository,
  runMigrations,
} from '@pixcard/database';
import { createExternalAdapters } from '../src/adapters.js';
import { createQueueRuntime, type QueueRuntime } from '../src/queue.js';
import { buildServer } from '../src/server.js';

let pool: DatabasePool;
let queueRuntime: QueueRuntime;
let ledgerRepo: LedgerRepository;
let fiscalRepo: FiscalExpirationRepository;

before(async () => {
  pool = createDatabasePool();
  await runMigrations(pool);
  queueRuntime = createQueueRuntime(undefined, `pixcard_test_${randomUUID().slice(0, 8)}`);
  ledgerRepo = new LedgerRepository(pool);
  fiscalRepo = new FiscalExpirationRepository(pool);
});

after(async () => {
  await queueRuntime.close();
  await pool.end();
});

async function waitForCondition(check: () => Promise<boolean>, timeoutMs = 8000): Promise<void> {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (await check()) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`Timed out after ${timeoutMs}ms waiting for condition`);
}

test('Phase 1 & Security: /health, invariants, security headers, and Pino LGPD redaction', async () => {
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
  assert.equal(healthRes.headers['x-content-type-options'], 'nosniff');
  assert.equal(healthRes.headers['x-frame-options'], 'DENY');
  const healthBody = healthRes.json() as { status: string; phase: number; dependencies: { ledgerBalanced: boolean } };
  assert.equal(healthBody.status, 'ok');
  assert.equal(healthBody.phase, 5);
  assert.equal(healthBody.dependencies.ledgerBalanced, true);

  const allLogs = logChunks.join('\n');
  assert.equal(allLogs.includes('52998224725'), false);
  assert.equal(allLogs.includes('987654321'), false);
  assert.equal(allLogs.includes('maria@example.com'), false);
  assert.equal(allLogs.includes('123456'), false);
  assert.equal(allLogs.includes('[REDACTED]'), true);

  await app.close();
});

test('Phases 2, 3 & 4 E2E: B2C Purchase -> Webhook (2x) -> NFS-e over fee -> Unboxing + OTP + CPF DICT Lock + Concurrent Double-Redemption Guard', async () => {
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

  // 1) Create B2C order (R$ 100 net + R$ 9.90 fee = R$ 109.90 gross)
  const createRes = await app.inject({
    method: 'POST',
    url: '/api/v1/orders/b2c',
    headers: { 'idempotency-key': `e2e-p3-${randomUUID()}` },
    payload: {
      netAmountCents: 10000,
      themeId: 'aniversario',
      personalMessage: 'Feliz aniversario, Ana!',
      buyer: { name: 'Carlos Comprador', cpf: '111.444.777-35', whatsapp: '(11) 99111-2222' },
      recipient: { name: 'Ana Presenteada', cpf: '529.982.247-25', whatsapp: '(11) 98222-3333' },
    },
  });
  assert.equal(createRes.statusCode, 201);
  const created = createRes.json() as {
    order: {
      id: string;
      pix: { providerTxId: string };
      giftCards: Array<{ id: string; mockUnboxingPath: string }>;
    };
  };
  const orderId = created.order.id;
  const token = created.order.giftCards[0]!.mockUnboxingPath.replace('/v/', '');

  // 2) Settle via signed webhook TWICE (proving idempotency)
  const webhookPayload = JSON.stringify({
    eventId: `evt_${randomUUID()}`,
    providerTxId: created.order.pix.providerTxId,
    paidAmountCents: 10990,
    paidAt: new Date().toISOString(),
    endToEndId: `E2E${randomUUID().replace(/-/g, '').slice(0, 16)}`,
  });
  const sig = mockCashIn.signWebhookPayload(webhookPayload);

  const settle1 = await app.inject({
    method: 'POST',
    url: '/api/v1/webhooks/pix/cash-in',
    headers: { 'content-type': 'application/json', 'x-pix-signature': sig },
    payload: webhookPayload,
  });
  assert.equal(settle1.statusCode, 200);
  const settle2 = await app.inject({
    method: 'POST',
    url: '/api/v1/webhooks/pix/cash-in',
    headers: { 'content-type': 'application/json', 'x-pix-signature': sig },
    payload: webhookPayload,
  });
  assert.equal((settle2.json() as { status: string }).status, 'duplicate_ignored');

  // 3) Wait for BOTH WhatsApp dispatch AND NFS-e strictly over fee (990 cents!)
  await waitForCondition(async () => {
    const inv = await fiscalRepo.findNfseByOrderId(orderId);
    const hasLink = mockWa.outbox.some((m) => m.kind === 'GIFT_CARD_LINK');
    return Boolean(inv && inv.status === 'ISSUED' && hasLink);
  });

  const nfseInvoice = await fiscalRepo.findNfseByOrderId(orderId);
  assert.ok(nfseInvoice);
  assert.equal(nfseInvoice.serviceFeeCents, 990); // STRICTLY over fee, NEVER 10000 or 10990!

  // 4) Public unboxing view returns card info WITHOUT exposing raw CPF or WhatsApp
  const unboxRes = await app.inject({ method: 'GET', url: `/api/v1/gift-cards/unboxing/${token}` });
  assert.equal(unboxRes.statusCode, 200);
  assert.equal(unboxRes.body.includes('52998224725'), false);
  assert.equal(unboxRes.body.includes('982223333'), false);

  // 5) Request 6-digit OTP -> reject invalid OTP first -> verify DICT CPF mismatch BLOCKS with 403!
  const otpReq1 = await app.inject({
    method: 'POST',
    url: `/api/v1/gift-cards/unboxing/${token}/request-otp`,
    payload: { recipientName: 'Ana Presenteada', recipientCpf: '529.982.247-25' },
  });
  assert.equal(otpReq1.statusCode, 200);
  const otp1 = String(mockWa.outbox.filter((m) => m.kind === 'OTP').at(-1)?.payload.otpCode);
  assert.match(otp1, /^\d{6}$/);

  const wrongOtpRes = await app.inject({
    method: 'POST',
    url: `/api/v1/gift-cards/unboxing/${token}/redeem`,
    payload: {
      recipientName: 'Ana Presenteada',
      recipientCpf: '529.982.247-25',
      otpCode: otp1 === '000000' ? '111111' : '000000',
      pixKey: '52998224725',
    },
  });
  assert.equal(wrongOtpRes.statusCode, 401);

  // Valid OTP + DIVERGENT CPF key in DICT -> MUST BLOCK with 403 CPF_OWNERSHIP_MISMATCH!
  const mismatchRes = await app.inject({
    method: 'POST',
    url: `/api/v1/gift-cards/unboxing/${token}/redeem`,
    payload: {
      recipientName: 'Ana Presenteada',
      recipientCpf: '529.982.247-25',
      otpCode: otp1,
      pixKey: 'mismatch:third-party-account',
    },
  });
  assert.equal(mismatchRes.statusCode, 403);
  assert.equal((mismatchRes.json() as { error: string }).error, 'CPF_OWNERSHIP_MISMATCH');
  assert.equal(await ledgerRepo.getAccountBalanceCents('LIABILITY_GIFT_CUSTODY'), custodyBefore + 10000);

  // 6) Request fresh OTP and fire TWO CONCURRENT redemption requests -> strictly ONE succeeds, ONE rejected!
  const otpReq2 = await app.inject({
    method: 'POST',
    url: `/api/v1/gift-cards/unboxing/${token}/request-otp`,
    payload: { recipientName: 'Ana Presenteada', recipientCpf: '529.982.247-25' },
  });
  assert.equal(otpReq2.statusCode, 200);
  const otp2 = String(mockWa.outbox.filter((m) => m.kind === 'OTP').at(-1)?.payload.otpCode);

  const [r1, r2] = await Promise.all([
    app.inject({
      method: 'POST',
      url: `/api/v1/gift-cards/unboxing/${token}/redeem`,
      payload: {
        recipientName: 'Ana Presenteada',
        recipientCpf: '529.982.247-25',
        otpCode: otp2,
        pixKey: '52998224725',
      },
    }),
    app.inject({
      method: 'POST',
      url: `/api/v1/gift-cards/unboxing/${token}/redeem`,
      payload: {
        recipientName: 'Ana Presenteada',
        recipientCpf: '529.982.247-25',
        otpCode: otp2,
        pixKey: '52998224725',
      },
    }),
  ]);

  const statuses = [r1.statusCode, r2.statusCode].sort();
  assert.equal(statuses[0], 200);
  assert.ok(statuses[1] === 409 || statuses[1] === 401);

  // Custody released back to baseline; revenue kept (+990); global trial balance strictly zero-sum!
  assert.equal(await ledgerRepo.getAccountBalanceCents('LIABILITY_GIFT_CUSTODY'), custodyBefore);
  assert.equal(await ledgerRepo.getAccountBalanceCents('REVENUE_PLATFORM_FEE'), revenueBefore + 990);
  assert.equal((await ledgerRepo.getTrialBalance()).isBalanced, true);

  // Verify LGPD: ZERO raw CPFs, WhatsApps, or OTP codes leaked into structured logs
  const allLogs = logChunks.join('\n');
  assert.equal(allLogs.includes('52998224725'), false);
  assert.equal(allLogs.includes('982223333'), false);
  assert.equal(allLogs.includes(otp1), false);
  assert.equal(allLogs.includes(otp2), false);

  await app.close();
});

test('Phase 4 E2E: 30-day Expiration Sweep automatically refunds buyer with immutable Ledger contra-entry', async () => {
  const adapters = createExternalAdapters('mock');
  const mockCashIn = adapters.pixCashIn as MockPixCashInAdapter;
  const mockWa = adapters.whatsapp as MockWhatsAppAdapter;
  const app = buildServer({ pool, queueRuntime, adapters, startWorkers: false });

  const custodyBefore = await ledgerRepo.getAccountBalanceCents('LIABILITY_GIFT_CUSTODY');
  const revenueBefore = await ledgerRepo.getAccountBalanceCents('REVENUE_PLATFORM_FEE');

  const createRes = await app.inject({
    method: 'POST',
    url: '/api/v1/orders/b2c',
    payload: {
      idempotencyKey: `e2e-exp-${randomUUID()}`,
      netAmountCents: 15000,
      themeId: 'gratidao',
      buyer: { name: 'Lucas Comprador', cpf: '111.444.777-35', whatsapp: '(11) 99555-6666' },
      recipient: { name: 'Beatriz Ausente', cpf: '529.982.247-25', whatsapp: '(11) 98555-7777' },
    },
  });
  const created = createRes.json() as {
    order: { id: string; pix: { providerTxId: string }; giftCards: Array<{ id: string; mockUnboxingPath: string }> };
  };
  const giftCardId = created.order.giftCards[0]!.id;
  const token = created.order.giftCards[0]!.mockUnboxingPath.replace('/v/', '');

  const payload = JSON.stringify({
    eventId: `evt_exp_${randomUUID()}`,
    providerTxId: created.order.pix.providerTxId,
    paidAmountCents: 15990,
    paidAt: new Date().toISOString(),
    endToEndId: `E2EEXP${randomUUID().replace(/-/g, '').slice(0, 14)}`,
  });
  await app.inject({
    method: 'POST',
    url: '/api/v1/webhooks/pix/cash-in',
    headers: { 'content-type': 'application/json', 'x-pix-signature': mockCashIn.signWebhookPayload(payload) },
    payload,
  });

  // Simulate 30 days elapsed and run expiration sweep twice (idempotent!)
  await fiscalRepo.backdateExpirationForTest(giftCardId);

  const sweep1 = await app.inject({ method: 'POST', url: '/api/v1/admin/jobs/run-expiration-sweep' });
  assert.equal(sweep1.statusCode, 200);
  const sweep1Body = sweep1.json() as { refundedCount: number; refundedGiftCardIds: string[] };
  assert.ok(sweep1Body.refundedGiftCardIds.includes(giftCardId));

  const sweep2 = await app.inject({ method: 'POST', url: '/api/v1/admin/jobs/run-expiration-sweep' });
  assert.equal((sweep2.json() as { refundedGiftCardIds: string[] }).refundedGiftCardIds.includes(giftCardId), false);

  // Attempting to redeem an expired/refunded gift card MUST be blocked!
  const lateRedeem = await app.inject({
    method: 'POST',
    url: `/api/v1/gift-cards/unboxing/${token}/request-otp`,
    payload: { recipientName: 'Beatriz Ausente', recipientCpf: '529.982.247-25' },
  });
  assert.equal(lateRedeem.statusCode, 409);

  // Custody reversed cleanly; platform fee retained; buyer notified via WhatsApp
  assert.equal(await ledgerRepo.getAccountBalanceCents('LIABILITY_GIFT_CUSTODY'), custodyBefore);
  assert.equal(await ledgerRepo.getAccountBalanceCents('REVENUE_PLATFORM_FEE'), revenueBefore + 990);
  assert.equal((await ledgerRepo.getTrialBalance()).isBalanced, true);
  assert.ok(mockWa.outbox.some((m) => m.kind === 'STATUS_NOTIFICATION'));

  await app.close();
});

test('Phase 5 E2E: B2B/Church CSV Dry-Run + Single Consolidated Pix + Multi-Dispatch + Ops Reconciliation & LGPD Audit', async () => {
  const adapters = createExternalAdapters('mock');
  const mockCashIn = adapters.pixCashIn as MockPixCashInAdapter;
  const mockWa = adapters.whatsapp as MockWhatsAppAdapter;
  const app = buildServer({ pool, queueRuntime, adapters, startWorkers: true });

  const csvContent = [
    'nome;cpf;whatsapp;valor_reais;tema;mensagem',
    'Ana Igreja;52998224725;(11) 98111-1111;100;bencao;Deus abencoe!',
    'Linha Invalida;00000000000;123;5;ruim;Ignorar',
    'Bruno Equipe;11144477735;(21) 98222-2222;150,00;metas;Excelente resultado!',
  ].join('\n');

  // 1) Dry-run report
  const dryRunRes = await app.inject({
    method: 'POST',
    url: '/api/v1/batches/dry-run',
    payload: { csvContent },
  });
  assert.equal(dryRunRes.statusCode, 200);
  const dry = dryRunRes.json() as {
    validCount: number;
    invalidCount: number;
    consolidatedPricing: { totalNetCents: number; totalFeeCents: number; totalGrossCents: number };
  };
  assert.equal(dry.validCount, 2);
  assert.equal(dry.invalidCount, 1);
  assert.equal(dry.consolidatedPricing.totalNetCents, 25000);
  assert.equal(dry.consolidatedPricing.totalFeeCents, 1980);
  assert.equal(dry.consolidatedPricing.totalGrossCents, 26980);

  // 2) Create consolidated batch order
  const batchRes = await app.inject({
    method: 'POST',
    url: '/api/v1/batches',
    payload: {
      idempotencyKey: `batch-e2e-${randomUUID()}`,
      organizationType: 'CHURCH',
      fileName: 'campanha-solidaria.csv',
      csvContent,
      buyer: { name: 'Igreja Comunidade', cpf: '111.444.777-35', whatsapp: '(11) 99000-1111' },
    },
  });
  assert.equal(batchRes.statusCode, 201);
  const batchBody = batchRes.json() as {
    order: { id: string; giftCardCount: number; pix: { providerTxId: string } };
  };
  assert.equal(batchBody.order.giftCardCount, 2);

  // 3) Pay single consolidated Pix -> settles BOTH gift cards, issues NFS-e on 1980 cents, dispatches BOTH WhatsApps!
  const whPayload = JSON.stringify({
    eventId: `evt_batch_${randomUUID()}`,
    providerTxId: batchBody.order.pix.providerTxId,
    paidAmountCents: 26980,
    paidAt: new Date().toISOString(),
    endToEndId: `E2EBAT${randomUUID().replace(/-/g, '').slice(0, 14)}`,
  });
  const settleBatch = await app.inject({
    method: 'POST',
    url: '/api/v1/webhooks/pix/cash-in',
    headers: { 'content-type': 'application/json', 'x-pix-signature': mockCashIn.signWebhookPayload(whPayload) },
    payload: whPayload,
  });
  assert.equal(settleBatch.statusCode, 200);

  await waitForCondition(async () => {
    const inv = await fiscalRepo.findNfseByOrderId(batchBody.order.id);
    const linkCount = mockWa.outbox.filter((m) => m.kind === 'GIFT_CARD_LINK').length;
    return Boolean(inv && inv.serviceFeeCents === 1980 && linkCount === 2);
  });

  // 4) Operational Dashboard & LGPD Database Audit
  const dashRes = await app.inject({ method: 'GET', url: '/api/v1/ops/dashboard' });
  assert.equal(dashRes.statusCode, 200);
  const dash = dashRes.json() as {
    ledgerZeroSumVerified: boolean;
    counts: { batchUploadsCount: number; nfseIssuedCount: number };
  };
  assert.equal(dash.ledgerZeroSumVerified, true);
  assert.ok(dash.counts.batchUploadsCount >= 1);
  assert.ok(dash.counts.nfseIssuedCount >= 1);

  // LGPD Audit on PostgreSQL audit_logs table: ZERO raw CPFs or raw WhatsApp numbers stored!
  const auditDump = await pool.query<{ metadata: string }>(
    'SELECT redacted_metadata::text AS metadata FROM audit_logs',
  );
  const combinedAudit = auditDump.rows.map((r) => r.metadata).join('\n');
  assert.equal(combinedAudit.includes('52998224725'), false);
  assert.equal(combinedAudit.includes('11144477735'), false);
  assert.equal(combinedAudit.includes('981111111'), false);
  assert.equal(combinedAudit.includes('982222222'), false);

  await app.close();
});
