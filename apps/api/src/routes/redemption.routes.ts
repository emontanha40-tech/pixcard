import type { FastifyInstance } from 'fastify';
import {
  assertCents,
  cpfsMatch,
  extractFirstName,
  GIFT_CARD_THEMES,
  InvalidCpfError,
  InvalidWhatsappError,
  maskPhone,
  MockWhatsAppAdapter,
  namesMatch,
  normalizeBrazilianWhatsapp,
  normalizeCpf,
} from '@pixcard/core';
import type { RedemptionRepository } from '@pixcard/database';
import type { ExternalAdapters } from '../adapters.js';
import type { QueueRuntime } from '../queue.js';
import type { OtpService } from '../services/otp.service.js';
import type { RedisRateLimiter } from '../services/rate-limit.service.js';
import type { RiskControlService } from '../services/risk-control.service.js';

interface RequestOtpBody {
  recipientName: string;
  recipientCpf: string;
  recipientWhatsapp?: string;
}

interface RedeemBody {
  recipientName: string;
  recipientCpf: string;
  otpCode: string;
  pixKey: string;
  idempotencyKey?: string;
}

export async function registerRedemptionRoutes(
  app: FastifyInstance,
  deps: {
    redemptionRepo: RedemptionRepository;
    otpService: OtpService;
    rateLimiter: RedisRateLimiter;
    adapters: ExternalAdapters;
    queueRuntime: QueueRuntime;
    riskControl: RiskControlService;
  },
): Promise<void> {
  // Public unboxing card view — zero raw CPF or WhatsApp exposed
  app.get<{ Params: { token: string } }>('/api/v1/gift-cards/unboxing/:token', async (request, reply) => {
    const gift = await deps.redemptionRepo.findGiftCardByPublicToken(request.params.token);
    if (!gift) {
      return reply.code(404).send({ error: 'GIFT_CARD_NOT_FOUND' });
    }

    const theme = GIFT_CARD_THEMES.find((t) => t.id === gift.themeId) ?? GIFT_CARD_THEMES[0]!;
    const isExpired = gift.expiresAt.getTime() <= Date.now() || gift.status === 'EXPIRED' || gift.status === 'REFUNDED';

    return {
      giftCard: {
        id: gift.id,
        status: gift.status,
        isRedeemable: gift.status === 'AVAILABLE' && !isExpired,
        netAmountCents: gift.netAmountCents,
        theme,
        artworkId: gift.artworkId,
        mediaDataUrl: gift.mediaDataUrl,
        mediaCaption: gift.mediaCaption,
        personalMessage: gift.personalMessage,
        recipientFirstName: extractFirstName(gift.recipientName),
        whatsappMasked: maskPhone(gift.recipientWhatsapp),
        expiresAt: gift.expiresAt.toISOString(),
        adapterMode: deps.adapters.mode,
      },
    };
  });

  // Step 1 of redemption: Validate Name + CPF -> issue 6-digit OTP to registered WhatsApp
  app.post<{ Params: { token: string }; Body: RequestOtpBody }>(
    '/api/v1/gift-cards/unboxing/:token/request-otp',
    async (request, reply) => {
      const otpLimit = Number(process.env.OTP_RATE_LIMIT_PER_10M ?? 10);
      const rl = await deps.rateLimiter.check({
        scope: 'otp',
        key: `${request.params.token}:${request.ip}`,
        limit: Number.isFinite(otpLimit) && otpLimit > 0 ? otpLimit : 10,
        windowSeconds: 600,
      });
      if (!rl.allowed) {
        reply.header('Retry-After', String(rl.retryAfterSeconds));
        return reply.code(429).send({
          error: 'RATE_LIMITED',
          message: 'Muitas solicitações de código OTP. Aguarde alguns minutos e tente novamente.',
        });
      }

      const gift = await deps.redemptionRepo.findGiftCardByPublicToken(request.params.token);
      if (!gift) {
        return reply.code(404).send({ error: 'GIFT_CARD_NOT_FOUND' });
      }
      if (gift.status !== 'AVAILABLE' || gift.expiresAt.getTime() <= Date.now()) {
        return reply.code(409).send({
          error: 'GIFT_CARD_NOT_REDEEMABLE',
          status: gift.status,
        });
      }

      const body = request.body;
      let normalizedCpf: string;
      try {
        normalizedCpf = normalizeCpf(String(body?.recipientCpf ?? ''));
      } catch (err) {
        if (err instanceof InvalidCpfError) {
          return reply.code(400).send({ error: 'INVALID_CPF', message: 'CPF inválido' });
        }
        throw err;
      }

      const nameOk = namesMatch(gift.recipientName, String(body?.recipientName ?? ''));
      const cpfOk = cpfsMatch(gift.recipientCpf, normalizedCpf);
      let phoneOk = true;
      if (body?.recipientWhatsapp && String(body.recipientWhatsapp).trim()) {
        try {
          const normalizedPhone = normalizeBrazilianWhatsapp(String(body.recipientWhatsapp));
          phoneOk = normalizedPhone === gift.recipientWhatsapp;
        } catch (err) {
          if (err instanceof InvalidWhatsappError) {
            return reply.code(400).send({ error: 'INVALID_WHATSAPP', message: 'Telefone/WhatsApp inválido.' });
          }
          throw err;
        }
      }
      if (!nameOk || !cpfOk || !phoneOk) {
        app.log.warn({ giftCardId: gift.id }, 'OTP request rejected: recipient identity mismatch');
        return reply.code(403).send({
          error: 'IDENTITY_MISMATCH',
          message: 'Nome, CPF ou telefone não confere com os dados cadastrados para este PixCard.',
        });
      }

      const issued = await deps.otpService.issueOtp(gift.id, gift.recipientWhatsapp);
      app.log.info({ giftCardId: gift.id }, '6-digit OTP sent to recipient WhatsApp');

      return {
        sent: true,
        whatsappMasked: maskPhone(gift.recipientWhatsapp),
        expiresInMinutes: issued.expiresInMinutes,
      };
    },
  );

  // Step 2 of redemption: Verify Name + CPF + OTP -> Lock -> DICT CPF Ownership Check -> Idempotent Pix Payout
  app.post<{ Params: { token: string }; Body: RedeemBody }>(
    '/api/v1/gift-cards/unboxing/:token/redeem',
    async (request, reply) => {
      const gift = await deps.redemptionRepo.findGiftCardByPublicToken(request.params.token);
      if (!gift) {
        return reply.code(404).send({ error: 'GIFT_CARD_NOT_FOUND' });
      }

      const body = request.body;
      const pixKey = String(body?.pixKey ?? '').trim();
      const otpCode = String(body?.otpCode ?? '').trim();

      if (!pixKey) {
        return reply.code(400).send({ error: 'PIX_KEY_REQUIRED', message: 'Informe sua chave Pix.' });
      }

      let normalizedCpf: string;
      try {
        normalizedCpf = normalizeCpf(String(body?.recipientCpf ?? ''));
      } catch {
        return reply.code(400).send({ error: 'INVALID_CPF', message: 'CPF inválido.' });
      }

      if (!namesMatch(gift.recipientName, String(body?.recipientName ?? '')) || !cpfsMatch(gift.recipientCpf, normalizedCpf)) {
        return reply.code(403).send({
          error: 'IDENTITY_MISMATCH',
          message: 'Nome ou CPF não confere com os dados cadastrados para este PixCard.',
        });
      }

      // 1) Distributed Redis lock + PostgreSQL SELECT FOR UPDATE preventing simultaneous redemption/expiration race
      const lockKey = `${deps.queueRuntime.prefix}:lock:redeem:${gift.id}`;
      const redisLock = await deps.queueRuntime.redis.set(lockKey, '1', 'PX', 30_000, 'NX');
      if (redisLock !== 'OK') {
        return reply.code(409).send({
          error: 'REDEMPTION_IN_PROGRESS',
          message: 'Este PixCard já está em processo de resgate.',
        });
      }

      try {
        const dbLock = await deps.redemptionRepo.acquireRedemptionLock(gift.id);
        if (!dbLock.acquired) {
          const statusCode = dbLock.reason === 'ALREADY_REDEEMED' || dbLock.reason === 'IN_PROGRESS' ? 409 : 410;
          return reply.code(statusCode).send({
            error: `GIFT_CARD_${dbLock.reason}`,
            message:
              dbLock.reason === 'ALREADY_REDEEMED'
                ? 'Este PixCard já foi resgatado.'
                : dbLock.reason === 'EXPIRED'
                  ? 'Este PixCard expirou e está sujeito a estorno automático ao comprador.'
                  : 'Este PixCard não está disponível para resgate.',
          });
        }

        // 2) Verify 6-digit OTP stored as hash in Redis
        const otpCheck = await deps.otpService.verifyAndConsumeOtp(gift.id, otpCode);
        if (!otpCheck.valid) {
          await deps.redemptionRepo.releaseRedemptionLockOnError({
            giftCardId: gift.id,
            reason: `OTP_${otpCheck.reason}`,
          });
          return reply.code(401).send({
            error: `OTP_${otpCheck.reason}`,
            message: 'Código OTP inválido ou expirado. Solicite um novo código no WhatsApp.',
          });
        }

        // 3) Mandatory DICT Lookup & Strict CPF Ownership Lock
        const dict = await deps.adapters.pixPayoutDict.lookupDictKey(pixKey);
        if (!dict.found || !dict.holderCpf) {
          await deps.redemptionRepo.releaseRedemptionLockOnError({
            giftCardId: gift.id,
            reason: 'DICT_KEY_NOT_FOUND',
          });
          return reply.code(422).send({
            error: 'DICT_KEY_NOT_FOUND',
            message: 'Chave Pix não encontrada no DICT. Verifique a chave informada.',
          });
        }

        const netAmountCents = assertCents(gift.netAmountCents, { fieldName: 'netAmountCents' });

        // Risk / Kill Switch / High-Value Manual Review Gate before executing Pix payout
        const payoutRisk = await deps.riskControl.checkPayoutAllowed({
          giftCardId: gift.id,
          netAmountCents,
        });
        if (!payoutRisk.allowed) {
          await deps.redemptionRepo.releaseRedemptionLockOnError({
            giftCardId: gift.id,
            reason: payoutRisk.code,
          });
          return reply.code(payoutRisk.statusCode).send({
            error: payoutRisk.code,
            message: payoutRisk.message,
          });
        }

        if (!cpfsMatch(gift.recipientCpf, dict.holderCpf)) {
          await deps.redemptionRepo.recordBlockedCpfMismatch({
            giftCardId: gift.id,
            idempotencyKey: `blocked:${gift.id}:${Date.now()}`,
            pixKey,
            dictHolderCpf: dict.holderCpf,
            netAmountCents,
          });
          app.log.warn({ giftCardId: gift.id }, 'SECURITY BLOCK: DICT holder CPF diverges from registered recipient CPF');
          return reply.code(403).send({
            error: 'CPF_OWNERSHIP_MISMATCH',
            message:
              'Resgate bloqueado por segurança: a chave Pix informada pertence a um CPF diferente do presenteado cadastrado.',
          });
        }

        // 4) Execute Idempotent Pix Payout (strictly netAmountCents)
        const payoutIdempotencyKey = `payout:gift:${gift.id}`;
        let payoutResult;
        try {
          payoutResult = await deps.adapters.pixPayoutDict.executePayout({
            idempotencyKey: payoutIdempotencyKey,
            giftCardId: gift.id,
            pixKey,
            expectedHolderCpf: gift.recipientCpf,
            netAmountCents,
            description: `Resgate PixCard ${gift.id}`,
          });
        } catch (err) {
          await deps.redemptionRepo.releaseRedemptionLockOnError({
            giftCardId: gift.id,
            reason: 'PAYOUT_PROVIDER_ERROR',
          });
          app.log.error({ giftCardId: gift.id, err: (err as Error).message }, 'Pix payout execution failed');
          return reply.code(502).send({
            error: 'PAYOUT_PROVIDER_ERROR',
            message: 'Falha temporária no envio do Pix. Tente novamente em instantes.',
          });
        }

        // 5) Atomic DB + Ledger Settlement
        const settled = await deps.redemptionRepo.completeRedemptionSettlement({
          giftCardId: gift.id,
          payoutIdempotencyKey,
          pixKey,
          dictHolderCpf: dict.holderCpf,
          netAmountCents,
          providerPayoutId: payoutResult.providerPayoutId,
          endToEndId: payoutResult.endToEndId,
        });

        await deps.adapters.whatsapp.sendStatusNotification({
          idempotencyKey: `wa:redeemed:${gift.id}`,
          recipientWhatsapp: gift.recipientWhatsapp,
          template: 'REDEEMED',
          variables: {
            amountCents: String(netAmountCents),
            endToEndId: settled.endToEndId,
          },
        });

        app.log.info(
          {
            giftCardId: gift.id,
            payoutId: settled.payoutId,
            ledgerTransactionId: settled.ledgerTransactionId,
            netAmountCents,
          },
          'Gift card redeemed and Pix payout settled',
        );

        return reply.code(200).send({
          status: 'REDEEMED',
          payout: {
            id: settled.payoutId,
            providerPayoutId: settled.providerPayoutId,
            endToEndId: settled.endToEndId,
            netAmountCents,
            ledgerTransactionId: settled.ledgerTransactionId,
          },
        });
      } finally {
        await deps.queueRuntime.redis.del(lockKey).catch(() => undefined);
      }
    },
  );

  // Mock-only helper to let local Docker UI preview the last OTP sent to the card's WhatsApp
  if (deps.adapters.mode === 'mock' && deps.adapters.whatsapp instanceof MockWhatsAppAdapter) {
    const mockWa = deps.adapters.whatsapp;
    app.get<{ Params: { token: string } }>('/api/v1/mock/unboxing/:token/latest-otp', async (request, reply) => {
      const gift = await deps.redemptionRepo.findGiftCardByPublicToken(request.params.token);
      if (!gift) {
        return reply.code(404).send({ error: 'GIFT_CARD_NOT_FOUND' });
      }
      const otpMessages = mockWa.outbox.filter(
        (m) => m.kind === 'OTP' && m.recipientWhatsapp === gift.recipientWhatsapp,
      );
      const latest = otpMessages[otpMessages.length - 1];
      return {
        otpCode: latest ? String(latest.payload.otpCode ?? '') : null,
      };
    });
  }
}
