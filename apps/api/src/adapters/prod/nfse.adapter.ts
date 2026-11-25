import {
  assertCents,
  type IssueNfseInput,
  type NfsePort,
  type NfseResult,
} from '@pixcard/core';
import { centsToDecimalString, providerJsonRequest } from './http-client.js';

export type NfseProviderKind = 'focus_nfe' | 'plugnotas' | 'asaas' | 'generic_http';

export interface HttpNfseConfig {
  provider: NfseProviderKind;
  baseUrl: string;
  apiKey: string;
  issuerCnpj: string;
  municipalServiceCode: string;
  timeoutMs?: number;
}

export class HttpNfseAdapter implements NfsePort {
  private readonly baseUrl: string;

  constructor(private readonly config: HttpNfseConfig) {
    this.baseUrl = config.baseUrl.replace(/\/+$/, '');
  }

  async issueNfse(input: IssueNfseInput): Promise<NfseResult> {
    // Hard fintech fiscal invariant: NFS-e is strictly issued ONLY over the platform fee
    const serviceFeeCents = assertCents(input.serviceFeeCents, {
      fieldName: 'serviceFeeCents',
      allowZero: false,
    });
    const feeDecimal = centsToDecimalString(serviceFeeCents);

    if (this.config.provider === 'focus_nfe') {
      const auth = Buffer.from(`${this.config.apiKey}:`).toString('base64');
      const data = await providerJsonRequest<{
        ref?: string;
        numero?: string;
        status?: string;
      }>({
        providerName: 'FocusNfse',
        url: `${this.baseUrl}/v2/nfse?ref=${encodeURIComponent(input.idempotencyKey)}`,
        method: 'POST',
        headers: {
          Authorization: `Basic ${auth}`,
          'Idempotency-Key': input.idempotencyKey,
        },
        body: {
          data_emissao: new Date().toISOString(),
          prestador: { cnpj: this.config.issuerCnpj },
          tomador: { cpf: input.buyerDocument },
          servico: {
            valor_servicos: Number(feeDecimal),
            item_lista_servico: this.config.municipalServiceCode,
            discriminacao: input.serviceDescription,
          },
        },
        timeoutMs: this.config.timeoutMs,
      });

      return {
        providerInvoiceId: data.ref ?? input.idempotencyKey,
        nfseNumber: data.numero ?? `PENDING-${input.idempotencyKey.slice(-8)}`,
        serviceFeeCents,
        status: data.status === 'autorizado' ? 'ISSUED' : 'ISSUING',
      };
    }

    if (this.config.provider === 'plugnotas') {
      const data = await providerJsonRequest<{
        documents?: Array<{ id?: string; numero?: string; status?: string }>;
        protocol?: string;
      }>({
        providerName: 'PlugNotasNfse',
        url: `${this.baseUrl}/nfse`,
        method: 'POST',
        headers: {
          'x-api-key': this.config.apiKey,
          'Idempotency-Key': input.idempotencyKey,
        },
        body: [
          {
            idIntegracao: input.idempotencyKey,
            prestador: { cpfCnpj: this.config.issuerCnpj },
            tomador: { cpfCnpj: input.buyerDocument },
            servico: [
              {
                codigo: this.config.municipalServiceCode,
                discriminacao: input.serviceDescription,
                valor: { servico: Number(feeDecimal) },
              },
            ],
          },
        ],
        timeoutMs: this.config.timeoutMs,
      });

      const doc = data.documents?.[0];
      return {
        providerInvoiceId: doc?.id ?? data.protocol ?? input.idempotencyKey,
        nfseNumber: doc?.numero ?? `PENDING-${input.idempotencyKey.slice(-8)}`,
        serviceFeeCents,
        status: doc?.status === 'CONCLUIDO' ? 'ISSUED' : 'ISSUING',
      };
    }

    if (this.config.provider === 'asaas') {
      const data = await providerJsonRequest<{ id: string; number?: string; status?: string }>({
        providerName: 'AsaasNfse',
        url: `${this.baseUrl}/v3/invoices`,
        method: 'POST',
        headers: {
          access_token: this.config.apiKey,
          'Idempotency-Key': input.idempotencyKey,
        },
        body: {
          serviceDescription: input.serviceDescription,
          value: Number(feeDecimal),
          effectiveDate: new Date().toISOString().slice(0, 10),
          municipalServiceCode: this.config.municipalServiceCode,
          observations: `Pedido ${input.orderId} - Taxa de intermediacao PixCard`,
        },
        timeoutMs: this.config.timeoutMs,
      });

      return {
        providerInvoiceId: data.id,
        nfseNumber: data.number ?? `PENDING-${data.id.slice(-8)}`,
        serviceFeeCents,
        status: data.status === 'AUTHORIZED' ? 'ISSUED' : 'ISSUING',
      };
    }

    const data = await providerJsonRequest<{
      providerInvoiceId: string;
      nfseNumber: string;
      status?: 'ISSUED' | 'ISSUING';
    }>({
      providerName: 'GenericNfse',
      url: `${this.baseUrl}/v1/nfse/issue`,
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.config.apiKey}`,
        'Idempotency-Key': input.idempotencyKey,
      },
      body: {
        orderId: input.orderId,
        serviceFeeCents,
        serviceFeeBrl: feeDecimal,
        buyerDocument: input.buyerDocument,
        issuerCnpj: this.config.issuerCnpj,
        municipalServiceCode: this.config.municipalServiceCode,
        serviceDescription: input.serviceDescription,
      },
      timeoutMs: this.config.timeoutMs,
    });

    return {
      providerInvoiceId: data.providerInvoiceId,
      nfseNumber: data.nfseNumber,
      serviceFeeCents,
      status: data.status === 'ISSUED' ? 'ISSUED' : 'ISSUING',
    };
  }

  async getNfseStatus(providerInvoiceId: string): Promise<NfseResult | null> {
    try {
      const headers: Record<string, string> =
        this.config.provider === 'focus_nfe'
          ? { Authorization: `Basic ${Buffer.from(`${this.config.apiKey}:`).toString('base64')}` }
          : this.config.provider === 'plugnotas'
            ? { 'x-api-key': this.config.apiKey }
            : this.config.provider === 'asaas'
              ? { access_token: this.config.apiKey }
              : { Authorization: `Bearer ${this.config.apiKey}` };

      const url =
        this.config.provider === 'focus_nfe'
          ? `${this.baseUrl}/v2/nfse/${encodeURIComponent(providerInvoiceId)}`
          : this.config.provider === 'plugnotas'
            ? `${this.baseUrl}/nfse/${encodeURIComponent(providerInvoiceId)}`
            : this.config.provider === 'asaas'
              ? `${this.baseUrl}/v3/invoices/${encodeURIComponent(providerInvoiceId)}`
              : `${this.baseUrl}/v1/nfse/${encodeURIComponent(providerInvoiceId)}`;

      const data = await providerJsonRequest<{
        numero?: string;
        number?: string;
        nfseNumber?: string;
        serviceFeeCents?: number;
        status?: string;
      }>({
        providerName: `${this.config.provider}NfseStatus`,
        url,
        method: 'GET',
        headers,
        timeoutMs: this.config.timeoutMs,
      });

      return {
        providerInvoiceId,
        nfseNumber: data.nfseNumber ?? data.numero ?? data.number ?? providerInvoiceId,
        serviceFeeCents: assertCents(data.serviceFeeCents ?? 0, { fieldName: 'serviceFeeCents' }),
        status:
          data.status === 'ISSUED' || data.status === 'autorizado' || data.status === 'AUTHORIZED' || data.status === 'CONCLUIDO'
            ? 'ISSUED'
            : 'ISSUING',
      };
    } catch {
      return null;
    }
  }
}
