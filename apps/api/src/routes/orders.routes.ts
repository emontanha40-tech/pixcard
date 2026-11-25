import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import {
  assertThemeId,
  calculateTaxaPorFora,
  GIFT_CARD_THEMES,
  GIFT_NET_PRESETS_CENTS,
  DEFAULT_PLATFORM_FEE_CENTS,
  InvalidCnpjError,
  InvalidCpfError,
  InvalidThemeError,
  InvalidWhatsappError,
  maskCpf,
  maskName,
  maskPhone,
  MockPixCashInAdapter,
  MockWhatsAppAdapter,
  MoneyInvariantError,
  normalizeBrazilianWhatsapp,
  normalizeCpf,
  normalizeCpfOrCnpj,
} from '@pixcard/core';
import type { OrderGiftCardRepository, OrderWithGiftCards } from '@pixcard/database';
import type { ExternalAdapters } from '../adapters.js';
import type { QueueRuntime } from '../queue.js';
import type { DictValidationService } from '../services/dict-validation.service.js';
import type { RedisRateLimiter } from '../services/rate-limit.service.js';
import type { RiskControlService } from '../services/risk-control.service.js';

interface DictLookupRequestBody {
  pixKey: string;
}

interface CreateB2COrderBody {
  idempotencyKey?: string;
  netAmountCents: number;
  themeId: string;
  artworkId?: string | null;
  mediaDataUrl?: string | null;
  mediaCaption?: string | null;
  personalMessage?: string;
  scheduledAt?: string | null;
  buyer: {
    name: string;
    cpf?: string;
    cnpj?: string;
    document?: string;
    whatsapp: string;
  };
  invoice?: {
    useBuyerData?: boolean;
    name?: string;
    document?: string;
    email?: string;
  };
  recipient: {
    name?: string;
    cpf?: string;
    dictValidationToken?: string;
    whatsapp: string;
  };
}

function serializeOrderResponse(order: OrderWithGiftCards, adapterMode: string) {
  return {
    id: order.id,
    channel: order.channel,
    status: order.status,
    pricing: {
      netAmountCents: order.totalNetCents,
      feeCents: order.totalFeeCents,
      grossAmountCents: order.totalGrossCents,
    },
    pix: {
      providerTxId: order.providerTxId,
      qrCodePayload: order.pixQrPayload,
    },
    paidAt: order.paidAt?.toISOString() ?? null,
    createdAt: order.createdAt.toISOString(),
    giftCards: order.giftCards.map((gc) => ({
      id: gc.id,
      status: gc.status,
      themeId: gc.themeId,
      personalMessage: gc.personalMessage,
      netAmountCents: gc.netAmountCents,
      feeCents: gc.feeCents,
      ...(adapterMode === 'mock' ? { mockUnboxingPath: `/v/${gc.publicToken}` } : {}),
      recipientMasked: {
        name: maskName(gc.recipientName),
        cpf: maskCpf(gc.recipientCpf),
        whatsapp: maskPhone(gc.recipientWhatsapp),
      },
      scheduledAt: gc.scheduledAt?.toISOString() ?? null,
      dispatchedAt: gc.dispatchedAt?.toISOString() ?? null,
      expiresAt: gc.expiresAt.toISOString(),
    })),
  };
}

export async function registerOrderRoutes(
  app: FastifyInstance,
  deps: {
    orderRepo: OrderGiftCardRepository;
    adapters: ExternalAdapters;
    queueRuntime: QueueRuntime;
    rateLimiter: RedisRateLimiter;
    dictValidationService: DictValidationService;
    riskControl: RiskControlService;
  },
): Promise<void> {
  app.get('/api/v1/themes', async () => {
    return {
      themes: GIFT_CARD_THEMES,
      netPresetsCents: GIFT_NET_PRESETS_CENTS,
      defaultPlatformFeeCents: DEFAULT_PLATFORM_FEE_CENTS,
      adapterMode: deps.adapters.mode,
    };
  });

  // Pre-validate recipient Pix key via DICT (rate-limited, LGPD-masked CPF, opaque server token)
  app.post<{ Body: DictLookupRequestBody }>('/api/v1/dict/lookup', async (request, reply) => {
    const rawKey = String(request.body?.pixKey ?? '').trim();
    if (rawKey.length < 5 || rawKey.length > 140) {
      return reply.code(400).send({
        error: 'INVALID_PIX_KEY',
        message: 'Informe uma chave Pix válida (CPF, celular, e-mail ou chave aleatória).',
      });
    }

    const clientIp =
      (typeof request.headers['x-forwarded-for'] === 'string'
        ? request.headers['x-forwarded-for'].split(',')[0]?.trim()
        : '') || request.ip || 'unknown';
    const rl = await deps.rateLimiter.check({
      scope: 'dict-lookup',
      key: clientIp,
      limit: 25,
      windowSeconds: 5 * 60,
    });
    if (!rl.allowed) {
      return reply.code(429).send({
        error: 'RATE_LIMITED',
        message: `Muitas consultas de chave Pix. Tente novamente em ${rl.retryAfterSeconds}s.`,
      });
    }

    const lookup = await deps.adapters.pixPayoutDict.lookupDictKey(rawKey);
    if (!lookup.found || !lookup.holderCpf) {
      return reply.code(404).send({
        error: 'PIX_KEY_NOT_FOUND',
        message: 'Chave Pix não encontrada no DICT. Confira a chave digitada ou informe nome e CPF manualmente.',
      });
    }

    const keyType = lookup.keyType ?? 'UNKNOWN';
    const dictValidationToken = await deps.dictValidationService.issueToken({
      pixKey: lookup.pixKey,
      holderCpf: lookup.holderCpf,
      holderName: lookup.holderName ?? null,
      bankName: lookup.bankName ?? null,
      keyType,
    });

    let detectedWhatsapp: string | null = null;
    if (keyType === 'PHONE') {
      const digits = rawKey.replace(/\D/g, '');
      const localDigits = digits.length === 13 && digits.startsWith('55') ? digits.slice(2) : digits;
      if (localDigits.length === 10 || localDigits.length === 11) {
        detectedWhatsapp = localDigits;
      }
    }

    return {
      found: true,
      dictValidationToken,
      holderName: lookup.holderName ?? 'Titular validado via Pix',
      cpfMasked: maskCpf(lookup.holderCpf),
      bankName: lookup.bankName ?? 'Instituição Pix',
      keyType,
      detectedWhatsapp,
      adapterMode: deps.adapters.mode,
    };
  });

  app.post<{ Body: CreateB2COrderBody }>('/api/v1/orders/b2c', async (request, reply) => {
    const body = request.body;
    if (!body || typeof body !== 'object' || !body.buyer || !body.recipient) {
      return reply.code(400).send({ error: 'INVALID_PAYLOAD', message: 'Buyer and recipient details are required' });
    }

    const headerKey = request.headers['idempotency-key'];
    const idempotencyKey =
      (typeof headerKey === 'string' && headerKey.trim()) ||
      (typeof body.idempotencyKey === 'string' && body.idempotencyKey.trim()) ||
      `b2c:${randomUUID()}`;

    try {
      const pricing = calculateTaxaPorFora(body.netAmountCents);
      const themeId = assertThemeId(body.themeId);
      const buyerName = String(body.buyer.name ?? '').trim();

      let resolvedRecipientName = String(body.recipient.name ?? '').trim();
      let resolvedRecipientCpfRaw = String(body.recipient.cpf ?? '').trim();

      if (body.recipient.dictValidationToken) {
        const verified = await deps.dictValidationService.resolveToken(body.recipient.dictValidationToken);
        if (!verified) {
          return reply.code(400).send({
            error: 'DICT_TOKEN_EXPIRED',
            message: 'A validação da chave Pix expirou. Toque em Validar chave Pix novamente.',
          });
        }
        resolvedRecipientCpfRaw = verified.holderCpf;
        if (!resolvedRecipientName && verified.holderName) {
          resolvedRecipientName = verified.holderName;
        }
      }

      const recipientName = resolvedRecipientName;
      if (buyerName.length < 3 || recipientName.length < 3) {
        return reply.code(400).send({
          error: 'INVALID_NAME',
          message: 'Buyer and recipient full names must have at least 3 characters',
        });
      }

      const rawBuyerDoc = String(body.buyer.document ?? body.buyer.cnpj ?? body.buyer.cpf ?? '');
      const buyerDocNormalized = normalizeCpfOrCnpj(rawBuyerDoc);
      const useSeparateInvoice = body.invoice && body.invoice.useBuyerData === false;
      const buyerDocument =
        useSeparateInvoice && body.invoice?.document?.trim()
          ? normalizeCpfOrCnpj(body.invoice.document)
          : buyerDocNormalized;
      const finalBuyerName =
        useSeparateInvoice && body.invoice?.name?.trim() && body.invoice.name.trim().length >= 3
          ? body.invoice.name.trim()
          : buyerName;
      const buyerWhatsapp = normalizeBrazilianWhatsapp(String(body.buyer.whatsapp ?? ''));
      const recipientCpf = normalizeCpf(resolvedRecipientCpfRaw);
      const recipientWhatsapp = normalizeBrazilianWhatsapp(String(body.recipient.whatsapp ?? ''));

      const personalMessage = body.personalMessage ? String(body.personalMessage).trim().slice(0, 240) : null;
      const artworkId = body.artworkId ? String(body.artworkId).trim().slice(0, 160) : null;
      const mediaCaption = body.mediaCaption ? String(body.mediaCaption).trim().slice(0, 120) : null;

      let mediaDataUrl: string | null = null;
      if (body.mediaDataUrl && typeof body.mediaDataUrl === 'string' && body.mediaDataUrl.trim()) {
        const rawMedia = body.mediaDataUrl.trim();
        if (!/^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(rawMedia)) {
          return reply.code(400).send({
            error: 'INVALID_MEDIA_FORMAT',
            message: 'Formato de imagem inválido. Use JPG, PNG ou WebP.',
          });
        }
        if (rawMedia.length > 750_000) {
          return reply.code(400).send({
            error: 'MEDIA_TOO_LARGE',
            message: 'Imagem muito grande. Tente novamente com uma foto menor.',
          });
        }
        mediaDataUrl = rawMedia;
      }

      let scheduledAt: Date | null = null;
      if (body.scheduledAt) {
        const parsedDate = new Date(body.scheduledAt);
        if (Number.isNaN(parsedDate.getTime())) {
          return reply.code(400).send({ error: 'INVALID_SCHEDULED_AT', message: 'Invalid scheduledAt ISO date' });
        }
        scheduledAt = parsedDate;
      }

      const existing = await deps.orderRepo.findOrderByIdempotencyKey(idempotencyKey);
      if (existing) {
        return reply.code(200).send({
          idempotentReplay: true,
          order: serializeOrderResponse(existing, deps.adapters.mode),
        });
      }

      // Risk & Emergency Kill Switch Gate
      const riskCheck = await deps.riskControl.checkOrderAllowed({
        netAmountCents: pricing.netAmountCents,
        buyerDocument,
      });
      if (!riskCheck.allowed) {
        return reply.code(riskCheck.code === 'EMERGENCY_ORDERS_PAUSED' ? 503 : 422).send({
          error: riskCheck.code,
          message: riskCheck.message,
        });
      }

      const charge = await deps.adapters.pixCashIn.createCharge({
        idempotencyKey: `charge:${idempotencyKey}`,
        orderId: idempotencyKey,
        grossAmountCents: pricing.grossAmountCents,
        expiresInSeconds: 3600,
        description: `PixCard presente + taxa (${themeId})`,
      });

      const created = await deps.orderRepo.createB2COrderWithGiftCard({
        idempotencyKey,
        buyerName: finalBuyerName,
        buyerDocument,
        buyerWhatsapp,
        netAmountCents: pricing.netAmountCents,
        feeCents: pricing.feeCents,
        grossAmountCents: pricing.grossAmountCents,
        themeId,
        artworkId,
        mediaDataUrl,
        mediaCaption,
        personalMessage,
        recipientName,
        recipientCpf,
        recipientWhatsapp,
        scheduledAt,
        providerTxId: charge.providerTxId,
        pixQrPayload: charge.qrCodePayload,
      });

      if (!created.alreadyExisted) {
        await deps.riskControl.recordOrderVolume({
          netAmountCents: pricing.netAmountCents,
          buyerDocument,
        });
      }

      app.log.info(
        {
          orderId: created.order.id,
          themeId,
          netAmountCents: pricing.netAmountCents,
          feeCents: pricing.feeCents,
          grossAmountCents: pricing.grossAmountCents,
          scheduledAt: scheduledAt?.toISOString() ?? null,
        },
        'B2C PixCard order created',
      );

      return reply.code(created.alreadyExisted ? 200 : 201).send({
        idempotentReplay: created.alreadyExisted,
        order: serializeOrderResponse(created.order, deps.adapters.mode),
      });
    } catch (error) {
      if (
        error instanceof MoneyInvariantError ||
        error instanceof InvalidCpfError ||
        error instanceof InvalidCnpjError ||
        error instanceof InvalidWhatsappError ||
        error instanceof InvalidThemeError
      ) {
        return reply.code(400).send({ error: error.name, message: error.message });
      }
      throw error;
    }
  });

  app.get<{ Params: { orderId: string } }>('/api/v1/orders/:orderId', async (request, reply) => {
    const order = await deps.orderRepo.findOrderById(request.params.orderId);
    if (!order) {
      return reply.code(404).send({ error: 'ORDER_NOT_FOUND' });
    }
    return { order: serializeOrderResponse(order, deps.adapters.mode) };
  });

  // Scoped webhook plugin preserving exact raw JSON string for signature verification
  await app.register(async (webhookScope) => {
    webhookScope.addContentTypeParser('application/json', { parseAs: 'string' }, (_req, body, done) => {
      done(null, body);
    });

    webhookScope.post('/api/v1/webhooks/pix/cash-in', async (request, reply) => {
      const rawBody = typeof request.body === 'string' ? request.body : JSON.stringify(request.body ?? {});
      const signature = String(
        request.headers['x-pix-signature'] ??
          request.headers['asaas-access-token'] ??
          request.headers['x-webhook-signature'] ??
          '',
      );

      let event;
      try {
        event = await deps.adapters.pixCashIn.verifyAndParseWebhook(rawBody, signature);
      } catch {
        app.log.warn({ hasSignature: Boolean(signature) }, 'Rejected Pix cash-in webhook with invalid signature');
        return reply.code(401).send({ error: 'INVALID_WEBHOOK_SIGNATURE' });
      }

      const settled = await deps.orderRepo.settleOrderCashIn({
        webhookEventId: event.eventId,
        providerTxId: event.providerTxId,
        paidAmountCents: event.paidAmountCents,
        paidAt: event.paidAt,
        endToEndId: event.endToEndId,
      });

      if (settled.alreadyProcessed) {
        app.log.info(
          { orderId: settled.order.id, eventId: event.eventId },
          'Duplicate Pix cash-in webhook ignored idempotently',
        );
        return reply.code(200).send({
          status: 'duplicate_ignored',
          alreadyProcessed: true,
          orderId: settled.order.id,
        });
      }

      const enqueuedJobs: Array<{ giftCardId: string; delayMs: number }> = [];
      const nowMs = Date.now();

      for (const gift of settled.order.giftCards) {
        const delayMs =
          gift.scheduledAt && gift.scheduledAt.getTime() > nowMs + 1000
            ? gift.scheduledAt.getTime() - nowMs
            : 0;

        await deps.queueRuntime.queues.WHATSAPP_DISPATCH.add(
          'dispatch-gift-card',
          { giftCardId: gift.id, orderId: settled.order.id },
          {
            jobId: `dispatch_${gift.id}`,
            delay: delayMs,
          },
        );
        enqueuedJobs.push({ giftCardId: gift.id, delayMs });
      }

      // Enqueue NFS-e issuance strictly over the platform service fee
      if (settled.order.totalFeeCents > 0) {
        await deps.queueRuntime.queues.NFSE_ISSUE.add(
          'issue-nfse',
          { orderId: settled.order.id },
          { jobId: `nfse_${settled.order.id}` },
        );
      }

      app.log.info(
        {
          orderId: settled.order.id,
          ledgerTransactionId: settled.ledgerTransactionId,
          enqueuedCount: enqueuedJobs.length,
        },
        'Pix cash-in settled and WhatsApp dispatch enqueued',
      );

      return reply.code(200).send({
        status: 'settled',
        alreadyProcessed: false,
        orderId: settled.order.id,
        ledgerTransactionId: settled.ledgerTransactionId,
        dispatches: enqueuedJobs,
      });
    });
  });

  // Mock-only helper routes (strictly active only when ADAPTER_MODE=mock)
  if (deps.adapters.mode === 'mock' && deps.adapters.pixCashIn instanceof MockPixCashInAdapter) {
    const mockCashIn = deps.adapters.pixCashIn;

    app.post<{ Body: { orderId: string } }>('/api/v1/mock/pix/simulate-payment', async (request, reply) => {
      const orderId = request.body?.orderId;
      if (!orderId) {
        return reply.code(400).send({ error: 'ORDER_ID_REQUIRED' });
      }
      const order = await deps.orderRepo.findOrderById(orderId);
      if (!order || !order.providerTxId) {
        return reply.code(404).send({ error: 'ORDER_NOT_FOUND' });
      }

      const payload = JSON.stringify({
        eventId: `mock_evt_${order.providerTxId}`,
        providerTxId: order.providerTxId,
        paidAmountCents: order.totalGrossCents,
        paidAt: new Date().toISOString(),
        endToEndId: `E0000000020261125${order.id.replace(/-/g, '').slice(0, 15).toUpperCase()}`,
      });
      const signature = mockCashIn.signWebhookPayload(payload);

      const injected = await app.inject({
        method: 'POST',
        url: '/api/v1/webhooks/pix/cash-in',
        headers: {
          'content-type': 'application/json',
          'x-pix-signature': signature,
        },
        payload,
      });

      return reply.code(injected.statusCode).send(injected.json());
    });

    app.get('/api/v1/mock/whatsapp/outbox', async () => {
      if (!(deps.adapters.whatsapp instanceof MockWhatsAppAdapter)) {
        return { messages: [] };
      }
      return {
        messages: deps.adapters.whatsapp.outbox.map((msg) => ({
          providerMessageId: msg.providerMessageId,
          kind: msg.kind,
          recipientWhatsappMasked: maskPhone(msg.recipientWhatsapp),
          acceptedAt: msg.acceptedAt.toISOString(),
          themeId: msg.payload.themeId ?? null,
        })),
      };
    });
  }
}
