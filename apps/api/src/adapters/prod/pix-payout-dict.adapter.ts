import {
  assertCents,
  normalizeCpf,
  type DictLookupResult,
  type ExecutePixPayoutInput,
  type PixPayoutDictPort,
  type PixPayoutResult,
} from '@pixcard/core';
import { centsToDecimalString, providerJsonRequest } from './http-client.js';

export type PixPayoutProviderKind = 'asaas' | 'woovi' | 'celcoin' | 'generic_http';

export interface HttpPixPayoutDictConfig {
  provider: PixPayoutProviderKind;
  baseUrl: string;
  apiKey: string;
  timeoutMs?: number;
}

function safeNormalizeCpf(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const digits = raw.replace(/\D/g, '');
  if (digits.length !== 11) return null;
  try {
    return normalizeCpf(digits);
  } catch {
    return null;
  }
}

export class HttpPixPayoutDictAdapter implements PixPayoutDictPort {
  private readonly baseUrl: string;

  constructor(private readonly config: HttpPixPayoutDictConfig) {
    this.baseUrl = config.baseUrl.replace(/\/+$/, '');
  }

  private authHeaders(idempotencyKey?: string): Record<string, string> {
    const base: Record<string, string> =
      this.config.provider === 'asaas'
        ? { access_token: this.config.apiKey }
        : this.config.provider === 'woovi'
          ? { Authorization: this.config.apiKey }
          : { Authorization: `Bearer ${this.config.apiKey}` };
    if (idempotencyKey) {
      base['Idempotency-Key'] = idempotencyKey;
    }
    return base;
  }

  async lookupDictKey(pixKey: string): Promise<DictLookupResult> {
    const cleanedKey = pixKey.trim();

    if (this.config.provider === 'asaas') {
      const data = await providerJsonRequest<{
        found?: boolean;
        cpfCnpj?: string;
        ownerName?: string;
        bankName?: string;
        ispbName?: string;
        owner?: { cpfCnpj?: string; name?: string };
        ispb?: string;
      }>({
        providerName: 'AsaasDictLookup',
        url: `${this.baseUrl}/v3/pix/addressKeys/lookup?key=${encodeURIComponent(cleanedKey)}`,
        method: 'GET',
        headers: this.authHeaders(),
        timeoutMs: this.config.timeoutMs,
      });

      const holderCpf = safeNormalizeCpf(data.owner?.cpfCnpj ?? data.cpfCnpj);
      const holderName = (data.owner?.name ?? data.ownerName ?? '').trim() || null;
      const bankName = (data.ispbName ?? data.bankName ?? '').trim() || null;
      return {
        found: Boolean(data.found ?? holderCpf),
        pixKey: cleanedKey,
        holderCpf,
        holderName,
        bankName,
        ispb: data.ispb ?? null,
      };
    }

    if (this.config.provider === 'celcoin') {
      const data = await providerJsonRequest<{
        key?: string;
        owner?: { taxIdNumber?: string; name?: string };
        account?: { participant?: string; participantName?: string };
      }>({
        providerName: 'CelcoinDictLookup',
        url: `${this.baseUrl}/pix/v1/dict/v2/key`,
        method: 'POST',
        headers: this.authHeaders(),
        body: { key: cleanedKey },
        timeoutMs: this.config.timeoutMs,
      });

      const holderCpf = safeNormalizeCpf(data.owner?.taxIdNumber);
      const holderName = (data.owner?.name ?? '').trim() || null;
      const bankName = (data.account?.participantName ?? '').trim() || null;
      return {
        found: Boolean(holderCpf),
        pixKey: cleanedKey,
        holderCpf,
        holderName,
        bankName,
        ispb: data.account?.participant ?? null,
      };
    }

    const data = await providerJsonRequest<{
      found?: boolean;
      holderCpf?: string;
      holderName?: string;
      ownerName?: string;
      name?: string;
      bankName?: string;
      institutionName?: string;
      taxID?: string;
      ispb?: string | null;
    }>({
      providerName: `${this.config.provider}DictLookup`,
      url:
        this.config.provider === 'woovi'
          ? `${this.baseUrl}/api/v1/pix-key/lookup?pixKey=${encodeURIComponent(cleanedKey)}`
          : `${this.baseUrl}/v1/pix/dict/lookup?pixKey=${encodeURIComponent(cleanedKey)}`,
      method: 'GET',
      headers: this.authHeaders(),
      timeoutMs: this.config.timeoutMs,
    });

    const holderCpf = safeNormalizeCpf(data.holderCpf ?? data.taxID);
    const holderName = (data.holderName ?? data.ownerName ?? data.name ?? '').trim() || null;
    const bankName = (data.bankName ?? data.institutionName ?? '').trim() || null;
    return {
      found: Boolean(data.found ?? holderCpf),
      pixKey: cleanedKey,
      holderCpf,
      holderName,
      bankName,
      ispb: data.ispb ?? null,
    };
  }

  async executePayout(input: ExecutePixPayoutInput): Promise<PixPayoutResult> {
    const netAmountCents = assertCents(input.netAmountCents, { fieldName: 'netAmountCents' });
    const expectedCpf = normalizeCpf(input.expectedHolderCpf);

    if (this.config.provider === 'asaas') {
      const data = await providerJsonRequest<{
        id: string;
        endToEndIdentifier?: string;
        status?: string;
      }>({
        providerName: 'AsaasPixPayout',
        url: `${this.baseUrl}/v3/transfers`,
        method: 'POST',
        headers: this.authHeaders(input.idempotencyKey),
        body: {
          value: Number(centsToDecimalString(netAmountCents)),
          pixAddressKey: input.pixKey,
          description: input.description.slice(0, 140),
          externalReference: input.giftCardId,
        },
        timeoutMs: this.config.timeoutMs,
      });

      return {
        providerPayoutId: data.id,
        endToEndId: data.endToEndIdentifier ?? `E_PENDING_${data.id}`,
        status: data.status === 'DONE' || data.status === 'SETTLED' ? 'SETTLED' : 'PROCESSING',
      };
    }

    if (this.config.provider === 'woovi') {
      const data = await providerJsonRequest<{
        payment?: { correlationID?: string; endToEndId?: string; status?: string };
      }>({
        providerName: 'WooviPixPayout',
        url: `${this.baseUrl}/api/v1/payment`,
        method: 'POST',
        headers: this.authHeaders(input.idempotencyKey),
        body: {
          correlationID: input.idempotencyKey,
          destinationAlias: input.pixKey,
          value: netAmountCents,
          comment: input.description.slice(0, 140),
        },
        timeoutMs: this.config.timeoutMs,
      });

      const id = data.payment?.correlationID ?? input.idempotencyKey;
      return {
        providerPayoutId: id,
        endToEndId: data.payment?.endToEndId ?? `E_PENDING_${id}`,
        status: data.payment?.status === 'CONFIRMED' ? 'SETTLED' : 'PROCESSING',
      };
    }

    if (this.config.provider === 'celcoin') {
      const data = await providerJsonRequest<{
        transactionId?: string | number;
        endToEndId?: string;
        status?: string;
      }>({
        providerName: 'CelcoinPixPayout',
        url: `${this.baseUrl}/pix/v1/payment`,
        method: 'POST',
        headers: this.authHeaders(input.idempotencyKey),
        body: {
          amount: Number(centsToDecimalString(netAmountCents)),
          clientCode: input.idempotencyKey,
          initiationType: 'DICT',
          key: input.pixKey,
          remittanceInformation: input.description.slice(0, 140),
        },
        timeoutMs: this.config.timeoutMs,
      });

      const id = data.transactionId ? String(data.transactionId) : input.idempotencyKey;
      return {
        providerPayoutId: id,
        endToEndId: data.endToEndId ?? `E_PENDING_${id}`,
        status: data.status === 'CONFIRMED' || data.status === 'SETTLED' ? 'SETTLED' : 'PROCESSING',
      };
    }

    const data = await providerJsonRequest<{
      providerPayoutId: string;
      endToEndId: string;
      status?: 'SETTLED' | 'PROCESSING';
    }>({
      providerName: 'GenericPixPayout',
      url: `${this.baseUrl}/v1/pix/payouts`,
      method: 'POST',
      headers: this.authHeaders(input.idempotencyKey),
      body: {
        giftCardId: input.giftCardId,
        pixKey: input.pixKey,
        expectedHolderCpf: expectedCpf,
        netAmountCents,
        netAmountBrl: centsToDecimalString(netAmountCents),
        description: input.description,
      },
      timeoutMs: this.config.timeoutMs,
    });

    return {
      providerPayoutId: data.providerPayoutId,
      endToEndId: data.endToEndId,
      status: data.status === 'SETTLED' ? 'SETTLED' : 'PROCESSING',
    };
  }

  async getPayoutStatus(providerPayoutId: string): Promise<PixPayoutResult | null> {
    const url =
      this.config.provider === 'asaas'
        ? `${this.baseUrl}/v3/transfers/${encodeURIComponent(providerPayoutId)}`
        : this.config.provider === 'woovi'
          ? `${this.baseUrl}/api/v1/payment/${encodeURIComponent(providerPayoutId)}`
          : this.config.provider === 'celcoin'
            ? `${this.baseUrl}/pix/v1/payment/pi/status?transactionId=${encodeURIComponent(providerPayoutId)}`
            : `${this.baseUrl}/v1/pix/payouts/${encodeURIComponent(providerPayoutId)}`;

    try {
      const data = await providerJsonRequest<{
        id?: string;
        transactionId?: string | number;
        providerPayoutId?: string;
        endToEndId?: string;
        endToEndIdentifier?: string;
        status?: string;
      }>({
        providerName: `${this.config.provider}PayoutStatus`,
        url,
        method: 'GET',
        headers: this.authHeaders(),
        timeoutMs: this.config.timeoutMs,
      });

      const id = String(data.providerPayoutId ?? data.transactionId ?? data.id ?? providerPayoutId);
      const status =
        data.status === 'DONE' || data.status === 'SETTLED' || data.status === 'CONFIRMED'
          ? 'SETTLED'
          : 'PROCESSING';
      return {
        providerPayoutId: id,
        endToEndId: data.endToEndId ?? data.endToEndIdentifier ?? `E_PENDING_${id}`,
        status,
      };
    } catch {
      return null;
    }
  }
}
