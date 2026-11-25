import assert from 'node:assert/strict';
import test from 'node:test';
import {
  assertCents,
  assertGiftCardTransition,
  assertThemeId,
  buildCashInSettledTransaction,
  buildExpirationRefundTransaction,
  buildPayoutSettledTransaction,
  calculateTaxaPorFora,
  cpfsMatch,
  extractFirstName,
  generateOtpCode,
  GIFT_CARD_THEMES,
  hashOtpCode,
  InvalidCpfError,
  InvalidStateTransitionError,
  InvalidThemeError,
  InvalidWhatsappError,
  LedgerInvariantError,
  maskCpf,
  MockNfseAdapter,
  MockPixCashInAdapter,
  MockPixPayoutDictAdapter,
  MockWhatsAppAdapter,
  MoneyInvariantError,
  namesMatch,
  normalizeBrazilianWhatsapp,
  normalizeCpf,
  parseAndValidateBatchCsv,
  parseBrlStringToIntegerCents,
  redactPiiValue,
  validateBalancedTransaction,
  verifyOtpHash,
} from '../src/index.js';

const VALID_CPF_A = '52998224725';
const VALID_CPF_B = '11144477735';

test('Money invariant: rejects floats and computes Taxa por Fora in exact integer cents', () => {
  assert.throws(() => assertCents(100.5), MoneyInvariantError);
  assert.throws(() => assertCents(9.9), MoneyInvariantError);
  assert.throws(() => assertCents(Number.NaN), MoneyInvariantError);
  assert.throws(() => assertCents(-100), MoneyInvariantError);
  assert.throws(() => assertCents(0), MoneyInvariantError);

  const pricing = calculateTaxaPorFora(10000);
  assert.equal(pricing.netAmountCents, 10000);
  assert.equal(pricing.feeCents, 990);
  assert.equal(pricing.grossAmountCents, 10990);
});

test('CPF validation, normalization, matching, and masking', () => {
  assert.equal(normalizeCpf('529.982.247-25'), VALID_CPF_A);
  assert.equal(cpfsMatch('529.982.247-25', VALID_CPF_A), true);
  assert.equal(cpfsMatch(VALID_CPF_A, VALID_CPF_B), false);
  assert.equal(maskCpf(VALID_CPF_A), '***.982.247-**');

  assert.throws(() => normalizeCpf('111.111.111-11'), InvalidCpfError);
  assert.throws(() => normalizeCpf('529.982.247-00'), InvalidCpfError);
});

test('LGPD PII redaction scrubs CPF, WhatsApp, Pix key, full name, and OTP', () => {
  const rawPayload = {
    orderId: 'ord_123',
    recipientName: 'Maria Silva',
    recipientCpf: '529.982.247-25',
    recipientWhatsapp: '+5511987654321',
    pixKey: 'maria@example.com',
    otpCode: '482910',
    nested: {
      note: 'Contato 529.982.247-25 tel +5511987654321',
    },
  };

  const scrubbed = redactPiiValue(rawPayload) as Record<string, unknown>;
  const serialized = JSON.stringify(scrubbed);

  assert.equal(serialized.includes('52998224725'), false);
  assert.equal(serialized.includes('529.982.247-25'), false);
  assert.equal(serialized.includes('987654321'), false);
  assert.equal(serialized.includes('482910'), false);
  assert.equal(serialized.includes('Maria Silva'), false);
  assert.equal(serialized.includes('maria@example.com'), false);
  assert.equal(scrubbed.orderId, 'ord_123');
});

test('State machine blocks invalid GiftCard transitions', () => {
  assert.doesNotThrow(() => assertGiftCardTransition('PENDING_PAYMENT', 'AVAILABLE'));
  assert.doesNotThrow(() => assertGiftCardTransition('AVAILABLE', 'REDEEMING'));
  assert.doesNotThrow(() => assertGiftCardTransition('REDEEMING', 'REDEEMED'));
  assert.throws(() => assertGiftCardTransition('REDEEMED', 'REFUNDED'), InvalidStateTransitionError);
  assert.throws(() => assertGiftCardTransition('EXPIRED', 'REDEEMED'), InvalidStateTransitionError);
});

test('Ledger domain enforces strict double-entry balance', () => {
  const cashIn = buildCashInSettledTransaction({
    idempotencyKey: 'cashin:ord_1',
    orderId: 'ord_1',
    netAmountCents: 10000,
    feeCents: 990,
  });
  assert.equal(cashIn.entries.length, 3);

  const payout = buildPayoutSettledTransaction({
    idempotencyKey: 'payout:gc_1',
    payoutId: 'po_1',
    netAmountCents: 10000,
  });
  assert.equal(payout.entries.length, 2);

  const refund = buildExpirationRefundTransaction({
    idempotencyKey: 'refund:gc_2',
    giftCardId: 'gc_2',
    netAmountCents: 10000,
  });
  assert.equal(refund.entries.length, 2);

  assert.throws(
    () =>
      validateBalancedTransaction({
        idempotencyKey: 'bad:1',
        referenceType: 'ADJUSTMENT',
        referenceId: 'adj_1',
        description: 'Unbalanced test',
        entries: [
          { accountCode: 'ASSET_PIX_CLEARING', direction: 'DEBIT', amountCents: assertCents(10000) },
          { accountCode: 'LIABILITY_GIFT_CUSTODY', direction: 'CREDIT', amountCents: assertCents(9999) },
        ],
      }),
    LedgerInvariantError,
  );
});

test('Deterministic MockAdapters enforce DICT CPF lock, idempotency, retry, and NFS-e over fee', async () => {
  const cashIn = new MockPixCashInAdapter();
  const charge1 = await cashIn.createCharge({
    idempotencyKey: 'chg:1',
    orderId: 'ord_1',
    grossAmountCents: assertCents(10990),
    expiresInSeconds: 3600,
    description: 'PixCard R$ 100 + taxa',
  });
  const charge2 = await cashIn.createCharge({
    idempotencyKey: 'chg:1',
    orderId: 'ord_1',
    grossAmountCents: assertCents(10990),
    expiresInSeconds: 3600,
    description: 'PixCard R$ 100 + taxa',
  });
  assert.equal(charge1.providerTxId, charge2.providerTxId);

  const payoutAdapter = new MockPixPayoutDictAdapter();
  await assert.rejects(
    () =>
      payoutAdapter.executePayout({
        idempotencyKey: 'po:mismatch',
        giftCardId: 'gc_1',
        pixKey: 'mismatch:any-key',
        expectedHolderCpf: VALID_CPF_A,
        netAmountCents: assertCents(10000),
        description: 'Should be blocked by CPF lock',
      }),
    /CPF ownership lock/,
  );

  // Fail-once deterministic retry + idempotency
  await assert.rejects(
    () =>
      payoutAdapter.executePayout({
        idempotencyKey: 'po:retry',
        giftCardId: 'gc_2',
        pixKey: `fail-once:${VALID_CPF_A}`,
        expectedHolderCpf: VALID_CPF_A,
        netAmountCents: assertCents(10000),
        description: 'Transient failure first call',
      }),
    /Transient mock payout/,
  );
  const settled1 = await payoutAdapter.executePayout({
    idempotencyKey: 'po:retry',
    giftCardId: 'gc_2',
    pixKey: `fail-once:${VALID_CPF_A}`,
    expectedHolderCpf: VALID_CPF_A,
    netAmountCents: assertCents(10000),
    description: 'Retry succeeds',
  });
  const settled2 = await payoutAdapter.executePayout({
    idempotencyKey: 'po:retry',
    giftCardId: 'gc_2',
    pixKey: `fail-once:${VALID_CPF_A}`,
    expectedHolderCpf: VALID_CPF_A,
    netAmountCents: assertCents(10000),
    description: 'Idempotent replay returns same payout',
  });
  assert.equal(settled1.providerPayoutId, settled2.providerPayoutId);

  const nfse = new MockNfseAdapter();
  const inv1 = await nfse.issueNfse({
    idempotencyKey: 'nfse:ord_1',
    orderId: 'ord_1',
    serviceFeeCents: assertCents(990),
    buyerDocument: VALID_CPF_B,
    serviceDescription: 'Taxa de intermediacao PixCard',
  });
  const inv2 = await nfse.issueNfse({
    idempotencyKey: 'nfse:ord_1',
    orderId: 'ord_1',
    serviceFeeCents: assertCents(990),
    buyerDocument: VALID_CPF_B,
    serviceDescription: 'Taxa de intermediacao PixCard',
  });
  assert.equal(inv1.serviceFeeCents, 990);
  assert.equal(inv1.providerInvoiceId, inv2.providerInvoiceId);

  const wa = new MockWhatsAppAdapter();
  const msg1 = await wa.sendGiftCardLink({
    idempotencyKey: 'wa:gc_1',
    recipientWhatsapp: '+5511987654321',
    recipientFirstName: 'Maria',
    unboxingUrl: 'https://pixcard.local/v/token123',
    themeId: 'aniversario',
  });
  const msg2 = await wa.sendGiftCardLink({
    idempotencyKey: 'wa:gc_1',
    recipientWhatsapp: '+5511987654321',
    recipientFirstName: 'Maria',
    unboxingUrl: 'https://pixcard.local/v/token123',
    themeId: 'aniversario',
  });
  assert.equal(msg1.providerMessageId, msg2.providerMessageId);
  assert.equal(wa.outbox.length, 1);
});

test('Themes and Brazilian WhatsApp normalization validate cleanly', () => {
  assert.ok(GIFT_CARD_THEMES.length >= 5);
  assert.equal(assertThemeId('aniversario'), 'aniversario');
  assert.throws(() => assertThemeId('tema-inexistente'), InvalidThemeError);

  assert.equal(normalizeBrazilianWhatsapp('(11) 98765-4321'), '+5511987654321');
  assert.equal(normalizeBrazilianWhatsapp('+55 21 99988-7766'), '+5521999887766');
  assert.throws(() => normalizeBrazilianWhatsapp('1133334444'), InvalidWhatsappError);
  assert.equal(extractFirstName('Maria Clara Souza'), 'Maria');
});

test('OTP cryptographic hashing, accent-insensitive name match, and integer CSV validation', () => {
  const otp = generateOtpCode();
  assert.match(otp, /^\d{6}$/);
  const hash = hashOtpCode('gc_1', otp);
  assert.equal(verifyOtpHash('gc_1', otp, hash), true);
  assert.equal(verifyOtpHash('gc_1', '000000', hash), otp === '000000');

  assert.equal(namesMatch('João da Silva', 'joao da silva'), true);
  assert.equal(namesMatch('João da Silva', 'Maria Souza'), false);

  assert.equal(parseBrlStringToIntegerCents('R$ 150,00'), 15000);
  assert.equal(parseBrlStringToIntegerCents('200'), 20000);

  const csv = [
    'nome;cpf;whatsapp;valor_reais;tema;mensagem',
    'Maria Oliveira;52998224725;(11) 98765-4321;100,00;metas;Parabens pela meta!',
    'Jose Invalido;11111111111;1133334444;10;inexistente;Erro esperado',
    'Carlos Lima;11144477735;+5521999887766;200;bencao;Gratidão!',
  ].join('\n');

  const report = parseAndValidateBatchCsv(csv);
  assert.equal(report.totalRows, 3);
  assert.equal(report.validRows.length, 2);
  assert.equal(report.invalidRows.length, 1);
  assert.equal(report.invalidRows[0]?.lineNumber, 3);
  assert.equal(report.totalNetCents, 30000);
  assert.equal(report.totalFeeCents, 1980);
  assert.equal(report.totalGrossCents, 31980);
});
