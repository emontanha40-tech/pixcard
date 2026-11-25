import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import test from 'node:test';
import { assertCents } from '@pixcard/core';
import { createExternalAdapters } from '../src/adapters.js';
import { centsToDecimalString, decimalStringToCents } from '../src/adapters/prod/http-client.js';
import { HttpNfseAdapter } from '../src/adapters/prod/nfse.adapter.js';
import { HttpPixCashInAdapter } from '../src/adapters/prod/pix-cash-in.adapter.js';
import { HttpPixPayoutDictAdapter } from '../src/adapters/prod/pix-payout-dict.adapter.js';
import { HttpWhatsAppAdapter } from '../src/adapters/prod/whatsapp.adapter.js';
import { buildServer } from '../src/server.js';

interface RecordedCall {
  method: string;
  url: string;
  headers: IncomingMessage['headers'];
  body: string;
}

async function startStubProviderServer(
  handler: (req: RecordedCall, res: ServerResponse) => void,
): Promise<{ baseUrl: string; calls: RecordedCall[]; close: () => Promise<void> }> {
  const calls: RecordedCall[] = [];
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      const recorded: RecordedCall = {
        method: req.method ?? 'GET',
        url: req.url ?? '/',
        headers: req.headers,
        body: Buffer.concat(chunks).toString('utf8'),
      };
      calls.push(recorded);
      handler(recorded, res);
    });
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert(address && typeof address === 'object');
  const baseUrl = `http://127.0.0.1:${address.port}`;

  return {
    baseUrl,
    calls,
    close: () => new Promise<void>((resolve, reject) => server.close((e) => (e ? reject(e) : resolve()))),
  };
}

test('Exact integer-cent decimal conversion has zero float drift', () => {
  assert.equal(centsToDecimalString(assertCents(10990)), '109.90');
  assert.equal(centsToDecimalString(assertCents(990)), '9.90');
  assert.equal(centsToDecimalString(assertCents(1999)), '19.99');
  assert.equal(decimalStringToCents('109.90'), 10990);
  assert.equal(decimalStringToCents('19,99'), 1999);
  assert.equal(decimalStringToCents(100), 10000);
});

test('ADAPTER_MODE=production fails fast when required secrets are missing and boots when complete', () => {
  assert.throws(() => createExternalAdapters('production', {}), /Missing required production environment variable/);
  assert.throws(
    () =>
      createExternalAdapters('production', {
        OTP_PEPPER: 'short',
        PUBLIC_WEB_URL: 'https://pixcard.com.br',
        OPS_ADMIN_TOKEN: 'a'.repeat(32),
      }),
    /OTP_PEPPER must have at least 32/,
  );
  assert.throws(
    () =>
      createExternalAdapters('production', {
        OTP_PEPPER: 'p'.repeat(32),
        PUBLIC_WEB_URL: 'http://insecure.local',
        OPS_ADMIN_TOKEN: 'a'.repeat(32),
      }),
    /PUBLIC_WEB_URL must start with https/,
  );

  const prod = createExternalAdapters('production', {
    OTP_PEPPER: 'p'.repeat(32),
    PUBLIC_WEB_URL: 'https://pixcard.com.br',
    OPS_ADMIN_TOKEN: 't'.repeat(28),
    PIX_CASHIN_PROVIDER: 'asaas',
    PIX_CASHIN_BASE_URL: 'https://sandbox.asaas.com/api',
    PIX_CASHIN_API_KEY: 'test_key',
    PIX_CASHIN_WEBHOOK_SECRET: 'whsec_test_123456',
    PIX_PAYOUT_PROVIDER: 'asaas',
    PIX_PAYOUT_BASE_URL: 'https://sandbox.asaas.com/api',
    PIX_PAYOUT_API_KEY: 'test_key',
    NFSE_PROVIDER: 'focus_nfe',
    NFSE_BASE_URL: 'https://homologacao.focusnfe.com.br',
    NFSE_API_KEY: 'nfse_key',
    NFSE_ISSUER_CNPJ: '12345678000199',
    NFSE_SERVICE_CODE: '10.05',
    WHATSAPP_PROVIDER: 'evolution',
    WHATSAPP_BASE_URL: 'https://wa.internal',
    WHATSAPP_API_KEY: 'evo_key',
    WHATSAPP_SENDER_ID: 'pixcard-main',
  });
  assert.equal(prod.mode, 'production');
});

test('All 4 HTTP production adapters honor idempotency, DICT CPF, fee-only NFS-e, and webhook signing', async () => {
  const stub = await startStubProviderServer((req, res) => {
    res.setHeader('content-type', 'application/json');
    if (req.url === '/v3/pix/qrCodes/static') {
      res.end(JSON.stringify({ id: 'qr_asaas_01', payload: '000201PIXCARDPAYLOAD' }));
      return;
    }
    if (req.url.startsWith('/v3/payments/') && req.url.endsWith('/refund')) {
      res.end(JSON.stringify({ id: 'ref_asaas_01', status: 'REFUNDED' }));
      return;
    }
    if (req.url.startsWith('/v3/pix/addressKeys/lookup')) {
      res.end(JSON.stringify({ found: true, owner: { cpfCnpj: '529.982.247-25' }, ispb: '00000000' }));
      return;
    }
    if (req.url === '/v3/transfers') {
      res.end(JSON.stringify({ id: 'tr_asaas_01', endToEndIdentifier: 'E1234567890', status: 'DONE' }));
      return;
    }
    if (req.url.startsWith('/v2/nfse?ref=')) {
      res.end(JSON.stringify({ ref: 'nfse_ref_01', numero: '20260001', status: 'autorizado' }));
      return;
    }
    if (req.url === '/message/sendText/pixcard-main') {
      res.end(JSON.stringify({ key: { id: 'evo_msg_01' } }));
      return;
    }
    res.statusCode = 404;
    res.end(JSON.stringify({ error: 'NOT_FOUND' }));
  });

  try {
    // 1. Pix Cash-In + Webhook + Refund
    const cashIn = new HttpPixCashInAdapter({
      provider: 'asaas',
      baseUrl: stub.baseUrl,
      apiKey: 'asaas_test_key',
      webhookSecret: 'secret_wh_token',
      pixAddressKey: 'pix@pixcard.com.br',
    });
    const charge = await cashIn.createCharge({
      idempotencyKey: 'idem-charge-1',
      orderId: 'ord-1',
      grossAmountCents: assertCents(10990),
      expiresInSeconds: 3600,
      description: 'PixCard R$ 100 + Taxa',
    });
    assert.equal(charge.providerTxId, 'qr_asaas_01');
    assert.equal(stub.calls[0]?.headers['idempotency-key'], 'idem-charge-1');
    assert.equal(JSON.parse(stub.calls[0]!.body).value, 109.9);

    const rawWh = JSON.stringify({
      id: 'evt_asaas_1',
      payment: {
        id: 'pay_1',
        pixQrCodeId: 'qr_asaas_01',
        value: 109.9,
        endToEndIdentifier: 'E999999',
        confirmedDate: '2026-11-25T12:00:00Z',
      },
    });
    const parsedWh = await cashIn.verifyAndParseWebhook(rawWh, 'secret_wh_token');
    assert.equal(parsedWh.paidAmountCents, 10990);
    await assert.rejects(() => cashIn.verifyAndParseWebhook(rawWh, 'wrong_token'), /Invalid Pix cash-in webhook/);

    const genericCashIn = new HttpPixCashInAdapter({
      provider: 'generic_http',
      baseUrl: stub.baseUrl,
      apiKey: 'k',
      webhookSecret: 'hmac_secret',
    });
    const rawGen = JSON.stringify({
      eventId: 'ev1',
      providerTxId: 'tx1',
      paidAmountCents: 10990,
      endToEndId: 'E1',
      paidAt: '2026-11-25T12:00:00Z',
    });
    const sig = createHmac('sha256', 'hmac_secret').update(rawGen).digest('hex');
    const parsedGen = await genericCashIn.verifyAndParseWebhook(rawGen, sig);
    assert.equal(parsedGen.paidAmountCents, 10990);

    const refund = await cashIn.requestRefund({
      idempotencyKey: 'idem-ref-1',
      originalProviderTxId: 'pay_1',
      refundAmountCents: assertCents(10000),
      reason: 'Expiracao 30d',
    });
    assert.equal(refund.status, 'SETTLED');

    // 2. DICT Lookup + Payout
    const payoutDict = new HttpPixPayoutDictAdapter({
      provider: 'asaas',
      baseUrl: stub.baseUrl,
      apiKey: 'asaas_test_key',
    });
    const dict = await payoutDict.lookupDictKey('destinatario@email.com');
    assert.equal(dict.found, true);
    assert.equal(dict.holderCpf, '52998224725');

    const payout = await payoutDict.executePayout({
      idempotencyKey: 'idem-payout-1',
      giftCardId: 'gc-1',
      pixKey: 'destinatario@email.com',
      expectedHolderCpf: '52998224725',
      netAmountCents: assertCents(10000),
      description: 'Resgate PixCard',
    });
    assert.equal(payout.status, 'SETTLED');
    assert.equal(payout.endToEndId, 'E1234567890');

    // 3. NFS-e strictly over platform fee
    const nfse = new HttpNfseAdapter({
      provider: 'focus_nfe',
      baseUrl: stub.baseUrl,
      apiKey: 'focus_key',
      issuerCnpj: '12345678000199',
      municipalServiceCode: '10.05',
    });
    const invoice = await nfse.issueNfse({
      idempotencyKey: 'nfse-ord-1',
      orderId: 'ord-1',
      serviceFeeCents: assertCents(990),
      buyerDocument: '52998224725',
      serviceDescription: 'Taxa de intermediacao PixCard',
    });
    assert.equal(invoice.status, 'ISSUED');
    assert.equal(invoice.serviceFeeCents, 990);
    const nfseReq = stub.calls.find((c) => c.url.startsWith('/v2/nfse?ref='));
    assert.equal(JSON.parse(nfseReq!.body).servico.valor_servicos, 9.9);

    // 4. WhatsApp Evolution API
    const wa = new HttpWhatsAppAdapter({
      provider: 'evolution',
      baseUrl: stub.baseUrl,
      apiKey: 'evo_key',
      senderId: 'pixcard-main',
    });
    const delivery = await wa.sendGiftCardLink({
      idempotencyKey: 'wa-1',
      recipientWhatsapp: '+5511999998888',
      recipientFirstName: 'Maria',
      unboxingUrl: 'https://pixcard.com.br/v/tok123',
      themeId: 'aniversario',
    });
    assert.equal(delivery.providerMessageId, 'evo_msg_01');
  } finally {
    await stub.close();
  }
});

test('OPS_ADMIN_TOKEN protects /api/v1/ops/dashboard and OTP rate-limiter enforces 429', async () => {
  const prevToken = process.env.OPS_ADMIN_TOKEN;
  const prevLimit = process.env.OTP_RATE_LIMIT_PER_10M;
  const prevDisableSched = process.env.DISABLE_EXPIRATION_SCHEDULER;
  process.env.OPS_ADMIN_TOKEN = 'ops_super_secret_token_2026_valid';
  process.env.OTP_RATE_LIMIT_PER_10M = '2';
  process.env.DISABLE_EXPIRATION_SCHEDULER = 'true';

  const app = buildServer({ startWorkers: false });
  try {
    await app.ready();

    const unauth = await app.inject({ method: 'GET', url: '/api/v1/ops/dashboard' });
    assert.equal(unauth.statusCode, 401);

    const wrong = await app.inject({
      method: 'GET',
      url: '/api/v1/ops/dashboard',
      headers: { 'x-ops-token': 'wrong-token' },
    });
    assert.equal(wrong.statusCode, 401);

    const ok = await app.inject({
      method: 'GET',
      url: '/api/v1/ops/dashboard',
      headers: { 'x-ops-token': 'ops_super_secret_token_2026_valid' },
    });
    assert.equal(ok.statusCode, 200);

    // Rate-limit check on request-otp (limit=2 -> 3rd call returns 429)
    const tok = `rl-test-${Date.now()}`;
    const r1 = await app.inject({
      method: 'POST',
      url: `/api/v1/gift-cards/unboxing/${tok}/request-otp`,
      payload: { recipientName: 'Teste', recipientCpf: '52998224725' },
    });
    const r2 = await app.inject({
      method: 'POST',
      url: `/api/v1/gift-cards/unboxing/${tok}/request-otp`,
      payload: { recipientName: 'Teste', recipientCpf: '52998224725' },
    });
    const r3 = await app.inject({
      method: 'POST',
      url: `/api/v1/gift-cards/unboxing/${tok}/request-otp`,
      payload: { recipientName: 'Teste', recipientCpf: '52998224725' },
    });
    assert.equal(r1.statusCode, 404);
    assert.equal(r2.statusCode, 404);
    assert.equal(r3.statusCode, 429);
  } finally {
    await app.close();
    if (prevToken === undefined) delete process.env.OPS_ADMIN_TOKEN;
    else process.env.OPS_ADMIN_TOKEN = prevToken;
    if (prevLimit === undefined) delete process.env.OTP_RATE_LIMIT_PER_10M;
    else process.env.OTP_RATE_LIMIT_PER_10M = prevLimit;
    if (prevDisableSched === undefined) delete process.env.DISABLE_EXPIRATION_SCHEDULER;
    else process.env.DISABLE_EXPIRATION_SCHEDULER = prevDisableSched;
  }
});
