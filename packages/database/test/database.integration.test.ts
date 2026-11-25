import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test, { after, before } from 'node:test';
import {
  assertCents,
  buildCashInSettledTransaction,
  buildPayoutSettledTransaction,
} from '@pixcard/core';
import {
  createDatabasePool,
  type DatabasePool,
  IdempotencyRepository,
  LedgerRepository,
  OrderGiftCardRepository,
  runMigrations,
} from '../src/index.js';

let pool: DatabasePool;
let ledgerRepo: LedgerRepository;
let idempotencyRepo: IdempotencyRepository;
let orderRepo: OrderGiftCardRepository;

before(async () => {
  pool = createDatabasePool();
  await runMigrations(pool);
  ledgerRepo = new LedgerRepository(pool);
  idempotencyRepo = new IdempotencyRepository(pool);
  orderRepo = new OrderGiftCardRepository(pool);
});

after(async () => {
  await pool.end();
});

test('Migrations are idempotent and Ledger accounts are seeded', async () => {
  const secondRun = await runMigrations(pool);
  assert.equal(secondRun.length, 0);

  const trial = await ledgerRepo.getTrialBalance();
  assert.equal(trial.isBalanced, true);
  assert.ok('ASSET_PIX_CLEARING' in trial.accounts);
  assert.ok('LIABILITY_GIFT_CUSTODY' in trial.accounts);
  assert.ok('REVENUE_PLATFORM_FEE' in trial.accounts);
});

test('Double-entry Ledger posts Cash-In + Payout idempotently and preserves trial balance', async () => {
  const runId = randomUUID();
  const custodyBefore = await ledgerRepo.getAccountBalanceCents('LIABILITY_GIFT_CUSTODY');
  const revenueBefore = await ledgerRepo.getAccountBalanceCents('REVENUE_PLATFORM_FEE');
  const clearingBefore = await ledgerRepo.getAccountBalanceCents('ASSET_PIX_CLEARING');

  const cashInTx = buildCashInSettledTransaction({
    idempotencyKey: `test:cashin:${runId}`,
    orderId: `ord_${runId}`,
    netAmountCents: 10000,
    feeCents: 990,
  });

  const firstPost = await ledgerRepo.postTransaction(cashInTx);
  assert.equal(firstPost.alreadyExisted, false);

  // Idempotent replay MUST NOT duplicate entries
  const replayPost = await ledgerRepo.postTransaction(cashInTx);
  assert.equal(replayPost.alreadyExisted, true);
  assert.equal(replayPost.id, firstPost.id);

  assert.equal(await ledgerRepo.getAccountBalanceCents('LIABILITY_GIFT_CUSTODY'), custodyBefore + 10000);
  assert.equal(await ledgerRepo.getAccountBalanceCents('REVENUE_PLATFORM_FEE'), revenueBefore + 990);
  assert.equal(await ledgerRepo.getAccountBalanceCents('ASSET_PIX_CLEARING'), clearingBefore + 10990);

  const payoutTx = buildPayoutSettledTransaction({
    idempotencyKey: `test:payout:${runId}`,
    payoutId: `po_${runId}`,
    netAmountCents: 10000,
  });
  await ledgerRepo.postTransaction(payoutTx);

  assert.equal(await ledgerRepo.getAccountBalanceCents('LIABILITY_GIFT_CUSTODY'), custodyBefore);
  assert.equal(await ledgerRepo.getAccountBalanceCents('REVENUE_PLATFORM_FEE'), revenueBefore + 990);
  assert.equal(await ledgerRepo.getAccountBalanceCents('ASSET_PIX_CLEARING'), clearingBefore + 990);

  const trial = await ledgerRepo.getTrialBalance();
  assert.equal(trial.isBalanced, true);
});

test('PostgreSQL triggers forbid UPDATE and DELETE on immutable ledger tables', async () => {
  const runId = randomUUID();
  const posted = await ledgerRepo.postTransaction(
    buildCashInSettledTransaction({
      idempotencyKey: `test:immutable:${runId}`,
      orderId: `ord_${runId}`,
      netAmountCents: 15000,
      feeCents: 990,
    }),
  );

  await assert.rejects(
    () =>
      pool.query('UPDATE ledger_entries SET amount_cents = 1 WHERE transaction_id = $1', [posted.id]),
    /append-only/i,
  );

  await assert.rejects(
    () => pool.query('DELETE FROM ledger_entries WHERE transaction_id = $1', [posted.id]),
    /append-only/i,
  );

  await assert.rejects(
    () => pool.query('DELETE FROM ledger_transactions WHERE id = $1', [posted.id]),
    /append-only/i,
  );
});

test('PostgreSQL deferred constraint trigger rejects unbalanced raw SQL ledger commit', async () => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const txRes = await client.query<{ id: string }>(
      `INSERT INTO ledger_transactions (idempotency_key, reference_type, reference_id, description)
       VALUES ($1, 'ADJUSTMENT', 'raw_sql', 'Should fail at commit') RETURNING id`,
      [`test:unbalanced:${randomUUID()}`],
    );
    const txId = txRes.rows[0]!.id;
    await client.query(
      `INSERT INTO ledger_entries (transaction_id, account_code, direction, amount_cents)
       VALUES ($1, 'ASSET_PIX_CLEARING', 'DEBIT', 5000),
              ($1, 'LIABILITY_GIFT_CUSTODY', 'CREDIT', 4999)`,
      [txId],
    );
    await assert.rejects(() => client.query('COMMIT'), /Unbalanced ledger transaction/i);
  } finally {
    await client.query('ROLLBACK').catch(() => undefined);
    client.release();
  }
});

test('IdempotencyRepository handles concurrent claims atomically', async () => {
  const key = `webhook:${randomUUID()}`;
  const results = await Promise.all([
    idempotencyRepo.claim('pix_webhook', key, 'hash_abc'),
    idempotencyRepo.claim('pix_webhook', key, 'hash_abc'),
    idempotencyRepo.claim('pix_webhook', key, 'hash_abc'),
  ]);

  const acquiredCount = results.filter((r) => r.acquired).length;
  assert.equal(acquiredCount, 1);

  await idempotencyRepo.markCompleted('pix_webhook', key, { ok: true });
  const afterComplete = await idempotencyRepo.claim('pix_webhook', key, 'hash_abc');
  assert.equal(afterComplete.acquired, false);
  if (!afterComplete.acquired) {
    assert.equal(afterComplete.status, 'COMPLETED');
  }
});

test('OrderGiftCardRepository settles B2C order atomically with Ledger and rejects duplicate webhooks', async () => {
  const runId = randomUUID();
  const custodyBefore = await ledgerRepo.getAccountBalanceCents('LIABILITY_GIFT_CUSTODY');
  const revenueBefore = await ledgerRepo.getAccountBalanceCents('REVENUE_PLATFORM_FEE');

  const created = await orderRepo.createB2COrderWithGiftCard({
    idempotencyKey: `ord:${runId}`,
    buyerName: 'Joao Comprador',
    buyerDocument: '11144477735',
    buyerWhatsapp: '+5511999998888',
    netAmountCents: assertCents(10000),
    feeCents: assertCents(990),
    grossAmountCents: assertCents(10990),
    themeId: 'aniversario',
    personalMessage: 'Feliz aniversario!',
    recipientName: 'Maria Presenteada',
    recipientCpf: '52998224725',
    recipientWhatsapp: '+5511988887777',
    scheduledAt: null,
    providerTxId: `tx_${runId}`,
    pixQrPayload: `QR_${runId}`,
  });
  assert.equal(created.alreadyExisted, false);
  assert.equal(created.order.status, 'PENDING_PAYMENT');
  assert.equal(created.order.giftCards.length, 1);

  // Underpayment MUST fail and roll back atomically
  await assert.rejects(
    () =>
      orderRepo.settleOrderCashIn({
        webhookEventId: `evt_bad_${runId}`,
        providerTxId: `tx_${runId}`,
        paidAmountCents: assertCents(10000),
        paidAt: new Date(),
        endToEndId: `E2E_BAD_${runId}`,
      }),
    /diverges from order totalGrossCents/,
  );

  // Valid settlement
  const settled1 = await orderRepo.settleOrderCashIn({
    webhookEventId: `evt_ok_${runId}`,
    providerTxId: `tx_${runId}`,
    paidAmountCents: assertCents(10990),
    paidAt: new Date(),
    endToEndId: `E2E_OK_${runId}`,
  });
  assert.equal(settled1.alreadyProcessed, false);
  assert.equal(settled1.order.status, 'PAID');
  assert.equal(settled1.order.giftCards[0]?.status, 'AVAILABLE');

  // Duplicate webhook replay MUST be idempotent
  const settled2 = await orderRepo.settleOrderCashIn({
    webhookEventId: `evt_ok_${runId}`,
    providerTxId: `tx_${runId}`,
    paidAmountCents: assertCents(10990),
    paidAt: new Date(),
    endToEndId: `E2E_OK_${runId}`,
  });
  assert.equal(settled2.alreadyProcessed, true);

  assert.equal(await ledgerRepo.getAccountBalanceCents('LIABILITY_GIFT_CUSTODY'), custodyBefore + 10000);
  assert.equal(await ledgerRepo.getAccountBalanceCents('REVENUE_PLATFORM_FEE'), revenueBefore + 990);
});
