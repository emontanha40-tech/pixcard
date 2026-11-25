import { assertCents, type WhatsAppDeliveryResult, type WhatsAppPort } from '@pixcard/core';
import { centsToDecimalString, providerJsonRequest } from './http-client.js';

export type WhatsAppProviderKind = 'meta_cloud' | 'evolution';

export interface HttpWhatsAppConfig {
  provider: WhatsAppProviderKind;
  baseUrl: string;
  apiKey: string;
  /** Meta Cloud Phone Number ID or Evolution instance name */
  senderId: string;
  timeoutMs?: number;
}

function formatCentsPtBr(rawCents: string | undefined): string {
  const num = Number(rawCents ?? '0');
  if (!Number.isInteger(num) || num < 0) return 'R$ 0,00';
  return `R$ ${centsToDecimalString(assertCents(num, { allowZero: true })).replace('.', ',')}`;
}

export class HttpWhatsAppAdapter implements WhatsAppPort {
  private readonly baseUrl: string;

  constructor(private readonly config: HttpWhatsAppConfig) {
    this.baseUrl = config.baseUrl.replace(/\/+$/, '');
  }

  private async sendText(toE164: string, text: string, idempotencyKey?: string): Promise<WhatsAppDeliveryResult> {
    const digits = toE164.replace(/\D/g, '');

    if (this.config.provider === 'meta_cloud') {
      const data = await providerJsonRequest<{ messages?: Array<{ id?: string }> }>({
        providerName: 'MetaWhatsAppCloud',
        url: `${this.baseUrl}/${encodeURIComponent(this.config.senderId)}/messages`,
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.config.apiKey}`,
          ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
        },
        body: {
          messaging_product: 'whatsapp',
          to: digits,
          type: 'text',
          text: {
            preview_url: true,
            body: text,
          },
        },
        timeoutMs: this.config.timeoutMs,
      });

      return {
        providerMessageId: data.messages?.[0]?.id ?? `meta_${Date.now()}`,
        acceptedAt: new Date(),
      };
    }

    // Evolution API (self-hosted WhatsApp gateway)
    const data = await providerJsonRequest<{ key?: { id?: string } }>({
      providerName: 'EvolutionWhatsApp',
      url: `${this.baseUrl}/message/sendText/${encodeURIComponent(this.config.senderId)}`,
      method: 'POST',
      headers: {
        apikey: this.config.apiKey,
        ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
      },
      body: {
        number: digits,
        text,
      },
      timeoutMs: this.config.timeoutMs,
    });

    return {
      providerMessageId: data.key?.id ?? `evo_${Date.now()}`,
      acceptedAt: new Date(),
    };
  }

  async sendGiftCardLink(input: {
    idempotencyKey: string;
    recipientWhatsapp: string;
    recipientFirstName: string;
    unboxingUrl: string;
    themeId: string;
  }): Promise<WhatsAppDeliveryResult> {
    const text =
      `Olá, ${input.recipientFirstName}! Você recebeu um PixCard especial.\n` +
      `Abra seu cartão digital e resgate via Pix com segurança:\n${input.unboxingUrl}`;
    return this.sendText(input.recipientWhatsapp, text, input.idempotencyKey);
  }

  async sendOtpCode(input: {
    recipientWhatsapp: string;
    otpCode: string;
    expiresInMinutes: number;
  }): Promise<WhatsAppDeliveryResult> {
    const text =
      `Seu código de verificação PixCard é: ${input.otpCode}\n` +
      `Válido por ${input.expiresInMinutes} minutos. Não compartilhe este código com ninguém.`;
    return this.sendText(input.recipientWhatsapp, text);
  }

  async sendStatusNotification(input: {
    idempotencyKey: string;
    recipientWhatsapp: string;
    template: 'REDEEMED' | 'EXPIRING_SOON' | 'EXPIRED_REFUNDED';
    variables: Record<string, string>;
  }): Promise<WhatsAppDeliveryResult> {
    const amountLabel = formatCentsPtBr(input.variables.amountCents);
    let text: string;
    if (input.template === 'REDEEMED') {
      text = `Resgate concluído! Seu PixCard de ${amountLabel} foi enviado via Pix (comprovante ${input.variables.endToEndId ?? ''}).`;
    } else if (input.template === 'EXPIRING_SOON') {
      text = `Lembrete PixCard: seu vale-presente de ${amountLabel} vence em breve. Resgate antes do prazo de 30 dias.`;
    } else {
      text = `PixCard expirado após 30 dias sem resgate: o valor integral de ${amountLabel} foi estornado automaticamente via Pix para o comprador.`;
    }
    return this.sendText(input.recipientWhatsapp, text, input.idempotencyKey);
  }
}
