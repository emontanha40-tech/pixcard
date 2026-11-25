import type { Cents } from '../money.js';

export interface CreatePixChargeInput {
  idempotencyKey: string;
  orderId: string;
  grossAmountCents: Cents;
  expiresInSeconds: number;
  description: string;
}

export interface PixChargeResult {
  providerTxId: string;
  qrCodePayload: string;
  expiresAt: Date;
}

export interface PixCashInWebhookEvent {
  eventId: string;
  providerTxId: string;
  paidAmountCents: Cents;
  paidAt: Date;
  endToEndId: string;
}

export interface PixRefundInput {
  idempotencyKey: string;
  originalProviderTxId: string;
  refundAmountCents: Cents;
  reason: string;
}

export interface PixRefundResult {
  providerRefundId: string;
  status: 'SETTLED' | 'PROCESSING';
}

export interface PixCashInPort {
  createCharge(input: CreatePixChargeInput): Promise<PixChargeResult>;
  verifyAndParseWebhook(rawBody: string, signatureHeader: string): Promise<PixCashInWebhookEvent>;
  requestRefund(input: PixRefundInput): Promise<PixRefundResult>;
}

export type PixKeyKind = 'CPF' | 'CNPJ' | 'PHONE' | 'EMAIL' | 'EVP' | 'UNKNOWN';

export interface DictLookupResult {
  found: boolean;
  pixKey: string;
  holderCpf: string | null;
  holderName?: string | null;
  bankName?: string | null;
  keyType?: PixKeyKind;
  ispb: string | null;
}

export interface ExecutePixPayoutInput {
  idempotencyKey: string;
  giftCardId: string;
  pixKey: string;
  expectedHolderCpf: string;
  netAmountCents: Cents;
  description: string;
}

export interface PixPayoutResult {
  providerPayoutId: string;
  endToEndId: string;
  status: 'SETTLED' | 'PROCESSING';
}

export interface PixPayoutDictPort {
  lookupDictKey(pixKey: string): Promise<DictLookupResult>;
  executePayout(input: ExecutePixPayoutInput): Promise<PixPayoutResult>;
  getPayoutStatus(providerPayoutId: string): Promise<PixPayoutResult | null>;
}

export interface IssueNfseInput {
  idempotencyKey: string;
  orderId: string;
  serviceFeeCents: Cents;
  buyerDocument: string;
  serviceDescription: string;
}

export interface NfseResult {
  providerInvoiceId: string;
  nfseNumber: string;
  serviceFeeCents: Cents;
  status: 'ISSUED' | 'ISSUING';
}

export interface NfsePort {
  issueNfse(input: IssueNfseInput): Promise<NfseResult>;
  getNfseStatus(providerInvoiceId: string): Promise<NfseResult | null>;
}

export interface WhatsAppDeliveryResult {
  providerMessageId: string;
  acceptedAt: Date;
}

export interface WhatsAppPort {
  sendGiftCardLink(input: {
    idempotencyKey: string;
    recipientWhatsapp: string;
    recipientFirstName: string;
    unboxingUrl: string;
    themeId: string;
  }): Promise<WhatsAppDeliveryResult>;

  sendOtpCode(input: {
    recipientWhatsapp: string;
    otpCode: string;
    expiresInMinutes: number;
  }): Promise<WhatsAppDeliveryResult>;

  sendStatusNotification(input: {
    idempotencyKey: string;
    recipientWhatsapp: string;
    template: 'REDEEMED' | 'EXPIRING_SOON' | 'EXPIRED_REFUNDED';
    variables: Record<string, string>;
  }): Promise<WhatsAppDeliveryResult>;
}
