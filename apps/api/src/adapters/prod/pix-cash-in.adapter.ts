import {
  assertCents,
  type CreatePixChargeInput,
  type PixCashInPort,
  type PixCashInWebhookEvent,
  type PixChargeResult,
  type PixRefundInput,
  type PixRefundResult,
} from '@pixcard/core';
import {
  centsToDecimalString,
  decimalStringToCents,
  providerJsonRequest,
  timingSafeEqualsString,
  verifyHmacSha256Hex,
} from './http-client.js';

export type PixCashInProviderKind = 'asaas' | 'woovi' | 'celcoin' | 'generic_http';

export interface HttpPixCashInConfig {
  provider: PixCashInProviderKind;
  baseUrl: string;
  apiKey: string;
  webhookSecret: string;
  pixAddressKey?: string;
  timeoutMs?: number;
}

export class HttpPixCashInAdapter implements PixCashInPort {
  private readonly baseUrl: string;

  constructor(private readonly config: HttpPixCashInConfig) {
    this.baseUrl = config.baseUrl.replace(/\/+$/, '');
  }

  async createCharge(input: CreatePixChargeInput): Promise<PixChargeResult> {
    const grossAmountCents = assertCents(input.grossAmountCents, { fieldName: 'grossAmountCents' });
    const expiresAt = new Date(Date.now() + input.expiresInSeconds * 1000);

    if (this.config.provider === 'asaas') {
      const data = await providerJsonRequest<{
        id: string;
        payload: string;
        expirationDate?: string;
      }>({
        providerName: 'AsaasPixCashIn',
        url: `${this.baseUrl}/v3/pix/qrCodes/static`,
        method: 'POST',
        headers: {
          access_token: this.config.apiKey,
          'Idempotency-Key': input.idempotencyKey,
        },
        body: {
          addressKey: this.config.pixAddressKey,
          description: input.description.slice(0, 140),
          value: Number(centsToDecimalString(grossAmountCents)),
          format: 'PAYLOAD',
          expirationSeconds: input.expiresInSeconds,
          allowsMultiplePayments: false,
          externalReference: input.orderId,
        },
        timeoutMs: this.config.timeoutMs,
      });

      return {
        providerTxId: data.id,
        qrCodePayload: data.payload,
        expiresAt: data.expirationDate ? new Date(data.expirationDate) : expiresAt,
      };
    }

    if (this.config.provider === 'woovi') {
      const data = await providerJsonRequest<{
        correlationID?: string;
        brCode?: string;
        charge?: { correlationID?: string; brCode?: string; expiresDate?: string };
      }>({
        providerName: 'WooviPixCashIn',
        url: `${this.baseUrl}/api/v1/charge`,
        method: 'POST',
        headers: {
          Authorization: this.config.apiKey,
          'Idempotency-Key': input.idempotencyKey,
        },
        body: {
          correlationID: input.orderId,
          value: grossAmountCents,
          comment: input.description.slice(0, 140),
          expiresIn: input.expiresInSeconds,
        },
        timeoutMs: this.config.timeoutMs,
      });

      const txId = data.charge?.correlationID ?? data.correlationID;
      const qr = data.charge?.brCode ?? data.brCode;
      if (!txId || !qr) {
        throw new Error('WooviPixCashIn returned incomplete charge payload');
      }

      return {
        providerTxId: txId,
        qrCodePayload: qr,
        expiresAt: data.charge?.expiresDate ? new Date(data.charge.expiresDate) : expiresAt,
      };
    }

    if (this.config.provider === 'celcoin') {
      const data = await providerJsonRequest<{
        transactionId?: string | number;
        emvqrcps?: string;
        payload?: string;
        expirationDate?: string;
      }>({
        providerName: 'CelcoinPixCashIn',
        url: `${this.baseUrl}/pix/v1/brcode/dynamic`,
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.config.apiKey}`,
          'Idempotency-Key': input.idempotencyKey,
        },
        body: {
          key: this.config.pixAddressKey,
          amount: Number(centsToDecimalString(grossAmountCents)),
          expiration: input.expiresInSeconds,
          clientRequestId: input.orderId,
          additionalInformation: [{ key: 'PixCard', value: input.description.slice(0, 120) }],
        },
        timeoutMs: this.config.timeoutMs,
      });

      const txId = data.transactionId ? String(data.transactionId) : input.orderId;
      const qr = data.emvqrcps ?? data.payload;
      if (!qr) {
        throw new Error('CelcoinPixCashIn returned incomplete charge payload');
      }
      return {
        providerTxId: txId,
        qrCodePayload: qr,
        expiresAt: data.expirationDate ? new Date(data.expirationDate) : expiresAt,
      };
    }

    // generic_http contract
    const data = await providerJsonRequest<{
      providerTxId: string;
      qrCodePayload: string;
      expiresAt?: string;
    }>({
      providerName: 'GenericPixCashIn',
      url: `${this.baseUrl}/v1/pix/charges`,
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.config.apiKey}`,
        'Idempotency-Key': input.idempotencyKey,
      },
      body: {
        orderId: input.orderId,
        grossAmountCents,
        grossAmountBrl: centsToDecimalString(grossAmountCents),
        expiresInSeconds: input.expiresInSeconds,
        description: input.description,
      },
      timeoutMs: this.config.timeoutMs,
    });

    if (!data.providerTxId || !data.qrCodePayload) {
      throw new Error('GenericPixCashIn returned incomplete charge payload');
    }

    return {
      providerTxId: data.providerTxId,
      qrCodePayload: data.qrCodePayload,
      expiresAt: data.expiresAt ? new Date(data.expiresAt) : expiresAt,
    };
  }

  async verifyAndParseWebhook(rawBody: string, signatureHeader: string): Promise<PixCashInWebhookEvent> {
    const valid =
      this.config.provider === 'asaas'
        ? timingSafeEqualsString(this.config.webhookSecret, signatureHeader.trim()) ||
          verifyHmacSha256Hex(rawBody, this.config.webhookSecret, signatureHeader)
        : verifyHmacSha256Hex(rawBody, this.config.webhookSecret, signatureHeader);

    if (!valid) {
      throw new Error('Invalid Pix cash-in webhook signature');
    }

    const parsed = JSON.parse(rawBody) as Record<string, unknown>;

    if (this.config.provider === 'asaas') {
      const payment = (parsed.payment ?? {}) as Record<string, unknown>;
      const eventId = String(parsed.id ?? payment.id ?? '');
      const providerTxId = String(payment.pixQrCodeId ?? payment.externalReference ?? payment.id ?? '');
      const rawValue = payment.value ?? parsed.value;
      const paidAmountCents = assertCents(
        typeof rawValue === 'number' || typeof rawValue === 'string' ? decimalStringToCents(rawValue) : NaN,
        { fieldName: 'paidAmountCents' },
      );
      const endToEndId = String(payment.endToEndIdentifier ?? payment.id ?? eventId);
      const paidAtRaw = String(payment.confirmedDate ?? payment.paymentDate ?? new Date().toISOString());
      if (!eventId || !providerTxId) {
        throw new Error('Incomplete Asaas webhook payload');
      }
      return {
        eventId,
        providerTxId,
        paidAmountCents,
        paidAt: new Date(paidAtRaw),
        endToEndId,
      };
    }

    if (this.config.provider === 'woovi') {
      const charge = (parsed.charge ?? {}) as Record<string, unknown>;
      const pix = (parsed.pix ?? {}) as Record<string, unknown>;
      const eventId = String(pix.endToEndId ?? parsed.eventId ?? charge.transactionID ?? '');
      const providerTxId = String(charge.correlationID ?? parsed.providerTxId ?? '');
      const paidAmountCents = assertCents(Number(pix.value ?? charge.value), { fieldName: 'paidAmountCents' });
      const endToEndId = String(pix.endToEndId ?? eventId);
      const paidAtRaw = String(pix.time ?? charge.paidAt ?? new Date().toISOString());
      if (!eventId || !providerTxId) {
        throw new Error('Incomplete Woovi webhook payload');
      }
      return {
        eventId,
        providerTxId,
        paidAmountCents,
        paidAt: new Date(paidAtRaw),
        endToEndId,
      };
    }

    if (this.config.provider === 'celcoin') {
      const requestBody = (parsed.requestBody ?? parsed) as Record<string, unknown>;
      const eventId = String(requestBody.endToEndId ?? requestBody.transactionId ?? parsed.id ?? '');
      const providerTxId = String(requestBody.transactionId ?? requestBody.clientRequestId ?? '');
      const rawVal = requestBody.amount ?? requestBody.value;
      const paidAmountCents = assertCents(
        typeof rawVal === 'number' || typeof rawVal === 'string' ? decimalStringToCents(rawVal) : NaN,
        { fieldName: 'paidAmountCents' },
      );
      const endToEndId = String(requestBody.endToEndId ?? eventId);
      const paidAtRaw = String(requestBody.createTimestamp ?? new Date().toISOString());
      if (!eventId || !providerTxId) {
        throw new Error('Incomplete Celcoin webhook payload');
      }
      return {
        eventId,
        providerTxId,
        paidAmountCents,
        paidAt: new Date(paidAtRaw),
        endToEndId,
      };
    }

    const eventId = String(parsed.eventId ?? '');
    const providerTxId = String(parsed.providerTxId ?? '');
    const paidAmountCents = assertCents(Number(parsed.paidAmountCents), { fieldName: 'paidAmountCents' });
    const endToEndId = String(parsed.endToEndId ?? '');
    const paidAt = new Date(String(parsed.paidAt ?? new Date().toISOString()));
    if (!eventId || !providerTxId || !endToEndId) {
      throw new Error('Incomplete generic Pix cash-in webhook payload');
    }

    return {
      eventId,
      providerTxId,
      paidAmountCents,
      paidAt,
      endToEndId,
    };
  }

  async requestRefund(input: PixRefundInput): Promise<PixRefundResult> {
    const refundAmountCents = assertCents(input.refundAmountCents, { fieldName: 'refundAmountCents' });

    if (this.config.provider === 'asaas') {
      const data = await providerJsonRequest<{ id: string; status?: string }>({
        providerName: 'AsaasPixRefund',
        url: `${this.baseUrl}/v3/payments/${encodeURIComponent(input.originalProviderTxId)}/refund`,
        method: 'POST',
        headers: {
          access_token: this.config.apiKey,
          'Idempotency-Key': input.idempotencyKey,
        },
        body: {
          value: Number(centsToDecimalString(refundAmountCents)),
          description: input.reason.slice(0, 140),
        },
        timeoutMs: this.config.timeoutMs,
      });

      return {
        providerRefundId: data.id,
        status: data.status === 'REFUNDED' || data.status === 'SETTLED' ? 'SETTLED' : 'PROCESSING',
      };
    }

    if (this.config.provider === 'woovi') {
      const data = await providerJsonRequest<{ refund?: { correlationID?: string; status?: string } }>({
        providerName: 'WooviPixRefund',
        url: `${this.baseUrl}/api/v1/refund`,
        method: 'POST',
        headers: {
          Authorization: this.config.apiKey,
          'Idempotency-Key': input.idempotencyKey,
        },
        body: {
          correlationID: input.idempotencyKey,
          transactionEndToEndId: input.originalProviderTxId,
          value: refundAmountCents,
          comment: input.reason.slice(0, 140),
        },
        timeoutMs: this.config.timeoutMs,
      });

      return {
        providerRefundId: data.refund?.correlationID ?? input.idempotencyKey,
        status: data.refund?.status === 'CONFIRMED' ? 'SETTLED' : 'PROCESSING',
      };
    }

    if (this.config.provider === 'celcoin') {
      const data = await providerJsonRequest<{ transactionId?: string | number; status?: string }>({
        providerName: 'CelcoinPixRefund',
        url: `${this.baseUrl}/pix/v1/payment/pi/refund`,
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.config.apiKey}`,
          'Idempotency-Key': input.idempotencyKey,
        },
        body: {
          endToEndId: input.originalProviderTxId,
          amount: Number(centsToDecimalString(refundAmountCents)),
          clientCode: input.idempotencyKey,
          reason: input.reason.slice(0, 140),
        },
        timeoutMs: this.config.timeoutMs,
      });

      return {
        providerRefundId: data.transactionId ? String(data.transactionId) : input.idempotencyKey,
        status: data.status === 'CONFIRMED' || data.status === 'SETTLED' ? 'SETTLED' : 'PROCESSING',
      };
    }

    const data = await providerJsonRequest<{ providerRefundId: string; status?: 'SETTLED' | 'PROCESSING' }>({
      providerName: 'GenericPixRefund',
      url: `${this.baseUrl}/v1/pix/refunds`,
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.config.apiKey}`,
        'Idempotency-Key': input.idempotencyKey,
      },
      body: {
        originalProviderTxId: input.originalProviderTxId,
        refundAmountCents,
        refundAmountBrl: centsToDecimalString(refundAmountCents),
        reason: input.reason,
      },
      timeoutMs: this.config.timeoutMs,
    });

    return {
      providerRefundId: data.providerRefundId,
      status: data.status === 'SETTLED' ? 'SETTLED' : 'PROCESSING',
    };
  }
}
