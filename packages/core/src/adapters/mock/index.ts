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
  PixKeyKind,
  PixPayoutDictPort,
  PixPayoutResult,
  PixRefundInput,
  PixRefundResult,
  WhatsAppDeliveryResult,
  WhatsAppPort,
} from '../../ports/index.js';

const DEMO_HOLDER_NAMES = [
  'Tainá Montanha',
  'Mariana Almeida',
  'Lucas Ferreira',
  'Camila Rodrigues',
  'Rafael Oliveira',
  'Beatriz Santos',
  'Gabriel Costa',
  'Juliana Mendes',
] as const;

const DEMO_BANKS = [
  { ispb: '18236120', name: 'Nu Pagamentos S.A.' },
  { ispb: '60701190', name: 'Itaú Unibanco S.A.' },
  { ispb: '00000000', name: 'Banco do Brasil S.A.' },
  { ispb: '60746948', name: 'Banco Bradesco S.A.' },
  { ispb: '90400888', name: 'Banco Santander S.A.' },
  { ispb: '00416968', name: 'Banco Inter S.A.' },
] as const;

function buildValidDeterministicCpf(seed: string): string {
  const hex = createHash('sha256').update(`pixcard:demo-cpf:${seed}`).digest('hex');
  const digits: number[] = [];
  for (let i = 0; i < 9; i++) {
    digits.push(parseInt(hex.slice(i * 2, i * 2 + 2), 16) % 10);
  }
  if (digits.every((d) => d === digits[0])) {
    digits[8] = (digits[8]! + 1) % 10;
  }
  const calcCheck = (len: number) => {
    let sum = 0;
    for (let i = 0; i < len; i++) {
      sum += digits[i]! * (len + 1 - i);
    }
    const mod = (sum * 10) % 11;
    return mod === 10 ? 0 : mod;
  };
  digits.push(calcCheck(9));
  digits.push(calcCheck(10));
  return digits.join('');
}

function pickDemoMeta(seed: string): { holderName: string; bankName: string; ispb: string } {
  const hash = createHash('sha256').update(seed).digest();
  const holderName = DEMO_HOLDER_NAMES[hash[0]! % DEMO_HOLDER_NAMES.length]!;
  const bank = DEMO_BANKS[hash[1]! % DEMO_BANKS.length]!;
  return { holderName, bankName: bank.name, ispb: bank.ispb };
}

function classifyDemoPixKey(raw: string): PixKeyKind {
  const trimmed = raw.trim();
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) return 'EMAIL';
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(trimmed)) return 'EVP';
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length === 11 && isValidCpf(digits)) {
    if (trimmed.includes('(') || trimmed.startsWith('+55')) return 'PHONE';
    return 'CPF';
  }
  if (digits.length === 10 || digits.length === 11 || (digits.length === 13 && digits.startsWith('55'))) {
    return 'PHONE';
  }
  return 'UNKNOWN';
}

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
      return { found: false, pixKey: trimmed, holderCpf: null, holderName: null, bankName: null, keyType: 'UNKNOWN', ispb: null };
    }
    if (this.customDictRegistry.has(trimmed)) {
      const cpf = this.customDictRegistry.get(trimmed) ?? null;
      const meta = pickDemoMeta(cpf ?? trimmed);
      return {
        found: true,
        pixKey: trimmed,
        holderCpf: cpf,
        holderName: meta.holderName,
        bankName: meta.bankName,
        keyType: classifyDemoPixKey(trimmed),
        ispb: meta.ispb,
      };
    }
    if (trimmed.startsWith('mismatch:')) {
      const meta = pickDemoMeta(MockPixPayoutDictAdapter.MISMATCH_SIMULATED_CPF);
      return {
        found: true,
        pixKey: trimmed,
        holderCpf: MockPixPayoutDictAdapter.MISMATCH_SIMULATED_CPF,
        holderName: meta.holderName,
        bankName: meta.bankName,
        keyType: 'CPF',
        ispb: meta.ispb,
      };
    }
    if (trimmed.startsWith('valid:') || trimmed.startsWith('fail-once:')) {
      const candidate = trimmed.split(':')[1] ?? '';
      if (isValidCpf(candidate)) {
        const cpf = normalizeCpf(candidate);
        const meta = pickDemoMeta(cpf);
        return {
          found: true,
          pixKey: trimmed,
          holderCpf: cpf,
          holderName: meta.holderName,
          bankName: meta.bankName,
          keyType: 'CPF',
          ispb: meta.ispb,
        };
      }
    }
    const kind = classifyDemoPixKey(trimmed);
    if (kind === 'CPF') {
      const cpf = normalizeCpf(trimmed);
      const meta = pickDemoMeta(cpf);
      return {
        found: true,
        pixKey: trimmed,
        holderCpf: cpf,
        holderName: meta.holderName,
        bankName: meta.bankName,
        keyType: 'CPF',
        ispb: meta.ispb,
      };
    }
    if (kind === 'PHONE' || kind === 'EMAIL' || kind === 'EVP') {
      const normalizedSeed = kind === 'PHONE' ? trimmed.replace(/\D/g, '') : trimmed.toLowerCase();
      const cpf = buildValidDeterministicCpf(normalizedSeed);
      const meta = pickDemoMeta(normalizedSeed);
      return {
        found: true,
        pixKey: trimmed,
        holderCpf: cpf,
        holderName: meta.holderName,
        bankName: meta.bankName,
        keyType: kind,
        ispb: meta.ispb,
      };
    }
    return { found: false, pixKey: trimmed, holderCpf: null, holderName: null, bankName: null, keyType: 'UNKNOWN', ispb: null };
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
