import { createHash, createHmac } from 'node:crypto';
import { cpfsMatch, isValidCpf, normalizeCpf } from '../../cpf.js';
import { assertCents } from '../../money.js';
import type {
  CreatePixChargeInput,
  DictLookupResult,
  ExecutePixPayoutInput,
  IssueNfseInput,
  NfsePort,
  NfseResult,
  PixCashInPort,
  PixCashInWebhookEvent,
  PixChargeResult,
  PixPayoutDictPort,
  PixPayoutResult,
  PixRefundInput,
  PixRefundResult,
  WhatsAppDeliveryResult,
  WhatsAppPort,
} from '../../ports/index.js';

function deterministicHash(seed: string): string {
  return createHash('sha256').update(seed).digest('hex').slice(0, 16);
}

export class MockPixCashInAdapter implements PixCashInPort {
  private readonly charges = new Map<string, PixChargeResult>();
  private readonly refunds = new Map<string, PixRefundResult>();
  private readonly webhookSecret: string;

  constructor(webhookSecret = 'pixcard-mock-webhook-secret') {
    this.webhookSecret = webhookSecret;
  }

  signWebhookPayload(rawBody: string): string {
    return createHmac('sha256', this.webhookSecret).update(rawBody).digest('hex');
  }

  async createCharge(input: CreatePixChargeInput): Promise<PixChargeResult> {
    assertCents(input.grossAmountCents, { fieldName: 'grossAmountCents' });
    const existing = this.charges.get(input.idempotencyKey);
    if (existing) {
      return existing;
    }

    const txId = `mock_tx_${deterministicHash(input.idempotencyKey)}`;
    const result: PixChargeResult = {
      providerTxId: txId,
      qrCodePayload: `00020126580014BR.GOV.BCB.PIX0114PIXCARDMOCK${txId}54${String(input.grossAmountCents)}6304MOCK`,
      expiresAt: new Date(Date.now() + input.expiresInSeconds * 1000),
    };
    this.charges.set(input.idempotencyKey, result);
    return result;
  }

  async verifyAndParseWebhook(rawBody: string, signatureHeader: string): Promise<PixCashInWebhookEvent> {
    const expected = this.signWebhookPayload(rawBody);
    if (signatureHeader !== expected) {
      throw new Error('Invalid Pix webhook signature');
    }
    const parsed = JSON.parse(rawBody) as {
      eventId: string;
      providerTxId: string;
      paidAmountCents: number;
      paidAt: string;
      endToEndId: string;
    };
    return {
      eventId: parsed.eventId,
      providerTxId: parsed.providerTxId,
      paidAmountCents: assertCents(parsed.paidAmountCents, { fieldName: 'paidAmountCents' }),
      paidAt: new Date(parsed.paidAt),
      endToEndId: parsed.endToEndId,
    };
  }

  async requestRefund(input: PixRefundInput): Promise<PixRefundResult> {
    assertCents(input.refundAmountCents, { fieldName: 'refundAmountCents' });
    const existing = this.refunds.get(input.idempotencyKey);
    if (existing) {
      return existing;
    }
    const result: PixRefundResult = {
      providerRefundId: `mock_rf_${deterministicHash(input.idempotencyKey)}`,
      status: 'SETTLED',
    };
    this.refunds.set(input.idempotencyKey, result);
    return result;
  }
}

export class MockPixPayoutDictAdapter implements PixPayoutDictPort {
  private readonly payoutsByIdempotency = new Map<string, PixPayoutResult>();
  private readonly payoutsById = new Map<string, PixPayoutResult>();
  private readonly customDictRegistry = new Map<string, string>();
  private readonly failOnceConsumed = new Set<string>();

  // Valid test CPF used strictly for deterministic mismatch simulation
  static readonly MISMATCH_SIMULATED_CPF = '39053344705';

  registerMockDictEntry(pixKey: string, holderCpf: string): void {
    this.customDictRegistry.set(pixKey, normalizeCpf(holderCpf));
  }

  async lookupDictKey(pixKey: string): Promise<DictLookupResult> {
    const trimmed = pixKey.trim();
    if (trimmed.startsWith('notfound:')) {
      return { found: false, pixKey: trimmed, holderCpf: null, ispb: null };
    }
    if (this.customDictRegistry.has(trimmed)) {
      return {
        found: true,
        pixKey: trimmed,
        holderCpf: this.customDictRegistry.get(trimmed) ?? null,
        ispb: '00000000',
      };
    }
    if (trimmed.startsWith('mismatch:')) {
      return {
        found: true,
        pixKey: trimmed,
        holderCpf: MockPixPayoutDictAdapter.MISMATCH_SIMULATED_CPF,
        ispb: '00000000',
      };
    }
    if (trimmed.startsWith('valid:') || trimmed.startsWith('fail-once:')) {
      const candidate = trimmed.split(':')[1] ?? '';
      if (isValidCpf(candidate)) {
        return {
          found: true,
          pixKey: trimmed,
          holderCpf: normalizeCpf(candidate),
          ispb: '00000000',
        };
      }
    }
    if (isValidCpf(trimmed)) {
      return {
        found: true,
        pixKey: trimmed,
        holderCpf: normalizeCpf(trimmed),
        ispb: '00000000',
      };
    }
    return { found: false, pixKey: trimmed, holderCpf: null, ispb: null };
  }

  async executePayout(input: ExecutePixPayoutInput): Promise<PixPayoutResult> {
    assertCents(input.netAmountCents, { fieldName: 'netAmountCents' });

    const existing = this.payoutsByIdempotency.get(input.idempotencyKey);
    if (existing) {
      return existing;
    }

    const dict = await this.lookupDictKey(input.pixKey);
    if (!dict.found || !dict.holderCpf) {
      throw new Error('DICT lookup failed: Pix key not found');
    }
    if (!cpfsMatch(input.expectedHolderCpf, dict.holderCpf)) {
      throw new Error('CPF ownership lock triggered: DICT holder CPF diverges from recipient CPF');
    }

    if (input.pixKey.startsWith('fail-once:') && !this.failOnceConsumed.has(input.idempotencyKey)) {
      this.failOnceConsumed.add(input.idempotencyKey);
      throw new Error('Transient mock payout provider timeout (retryable)');
    }

    const hash = deterministicHash(input.idempotencyKey);
    const result: PixPayoutResult = {
      providerPayoutId: `mock_po_${hash}`,
      endToEndId: `E0000000020261125${hash.toUpperCase()}`,
      status: 'SETTLED',
    };

    this.payoutsByIdempotency.set(input.idempotencyKey, result);
    this.payoutsById.set(result.providerPayoutId, result);
    return result;
  }

  async getPayoutStatus(providerPayoutId: string): Promise<PixPayoutResult | null> {
    return this.payoutsById.get(providerPayoutId) ?? null;
  }
}

export class MockNfseAdapter implements NfsePort {
  private readonly invoicesByIdempotency = new Map<string, NfseResult>();
  private readonly invoicesById = new Map<string, NfseResult>();
  private sequence = 1000;

  async issueNfse(input: IssueNfseInput): Promise<NfseResult> {
    const feeCents = assertCents(input.serviceFeeCents, { fieldName: 'serviceFeeCents' });
    const existing = this.invoicesByIdempotency.get(input.idempotencyKey);
    if (existing) {
      return existing;
    }

    this.sequence += 1;
    const hash = deterministicHash(input.idempotencyKey);
    const result: NfseResult = {
      providerInvoiceId: `mock_nfse_${hash}`,
      nfseNumber: `NFSE-${this.sequence}`,
      serviceFeeCents: feeCents,
      status: 'ISSUED',
    };

    this.invoicesByIdempotency.set(input.idempotencyKey, result);
    this.invoicesById.set(result.providerInvoiceId, result);
    return result;
  }

  async getNfseStatus(providerInvoiceId: string): Promise<NfseResult | null> {
    return this.invoicesById.get(providerInvoiceId) ?? null;
  }
}

export interface MockWhatsAppMessage {
  providerMessageId: string;
  kind: 'GIFT_CARD_LINK' | 'OTP' | 'STATUS_NOTIFICATION';
  recipientWhatsapp: string;
  payload: Record<string, unknown>;
  acceptedAt: Date;
}

export class MockWhatsAppAdapter implements WhatsAppPort {
  public readonly outbox: MockWhatsAppMessage[] = [];
  private readonly sentByIdempotency = new Map<string, WhatsAppDeliveryResult>();

  async sendGiftCardLink(input: {
    idempotencyKey: string;
    recipientWhatsapp: string;
    recipientFirstName: string;
    unboxingUrl: string;
    themeId: string;
  }): Promise<WhatsAppDeliveryResult> {
    const existing = this.sentByIdempotency.get(input.idempotencyKey);
    if (existing) {
      return existing;
    }
    const result: WhatsAppDeliveryResult = {
      providerMessageId: `mock_wa_${deterministicHash(input.idempotencyKey)}`,
      acceptedAt: new Date(),
    };
    this.sentByIdempotency.set(input.idempotencyKey, result);
    this.outbox.push({
      providerMessageId: result.providerMessageId,
      kind: 'GIFT_CARD_LINK',
      recipientWhatsapp: input.recipientWhatsapp,
      payload: {
        recipientFirstName: input.recipientFirstName,
        unboxingUrl: input.unboxingUrl,
        themeId: input.themeId,
      },
      acceptedAt: result.acceptedAt,
    });
    return result;
  }

  async sendOtpCode(input: {
    recipientWhatsapp: string;
    otpCode: string;
    expiresInMinutes: number;
  }): Promise<WhatsAppDeliveryResult> {
    const result: WhatsAppDeliveryResult = {
      providerMessageId: `mock_wa_otp_${deterministicHash(`${input.recipientWhatsapp}:${Date.now()}:${this.outbox.length}`)}`,
      acceptedAt: new Date(),
    };
    this.outbox.push({
      providerMessageId: result.providerMessageId,
      kind: 'OTP',
      recipientWhatsapp: input.recipientWhatsapp,
      payload: {
        otpCode: input.otpCode,
        expiresInMinutes: input.expiresInMinutes,
      },
      acceptedAt: result.acceptedAt,
    });
    return result;
  }

  async sendStatusNotification(input: {
    idempotencyKey: string;
    recipientWhatsapp: string;
    template: 'REDEEMED' | 'EXPIRING_SOON' | 'EXPIRED_REFUNDED';
    variables: Record<string, string>;
  }): Promise<WhatsAppDeliveryResult> {
    const existing = this.sentByIdempotency.get(input.idempotencyKey);
    if (existing) {
      return existing;
    }
    const result: WhatsAppDeliveryResult = {
      providerMessageId: `mock_wa_${deterministicHash(input.idempotencyKey)}`,
      acceptedAt: new Date(),
    };
    this.sentByIdempotency.set(input.idempotencyKey, result);
    this.outbox.push({
      providerMessageId: result.providerMessageId,
      kind: 'STATUS_NOTIFICATION',
      recipientWhatsapp: input.recipientWhatsapp,
      payload: {
        template: input.template,
        variables: input.variables,
      },
      acceptedAt: result.acceptedAt,
    });
    return result;
  }
}
