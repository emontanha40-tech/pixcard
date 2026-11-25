import { Worker } from 'bullmq';
import type { FastifyBaseLogger } from 'fastify';
import { assertCents } from '@pixcard/core';
import type { FiscalExpirationRepository } from '@pixcard/database';
import type { ExternalAdapters } from '../adapters.js';
import { PIXCARD_QUEUES } from '../queue.js';

export interface ExpirationSweepResult {
  claimedCount: number;
  refundedCount: number;
  refundedGiftCardIds: string[];
}

export async function runExpirationRefundSweep(params: {
  fiscalRepo: FiscalExpirationRepository;
  adapters: ExternalAdapters;
  logger: FastifyBaseLogger;
  referenceNow?: Date;
}): Promise<ExpirationSweepResult> {
  const candidates = await params.fiscalRepo.claimExpiredGiftCardsForRefund(params.referenceNow ?? new Date());
  const refundedGiftCardIds: string[] = [];

  for (const item of candidates) {
    const netAmountCents = assertCents(item.netAmountCents, { fieldName: 'netAmountCents' });
    const refund = await params.adapters.pixCashIn.requestRefund({
      idempotencyKey: `refund:exp30:${item.giftCardId}`,
      originalProviderTxId: item.providerTxId,
      refundAmountCents: netAmountCents,
      reason: 'Expiracao automatica de 30 dias PixCard - estorno integral do valor do presente',
    });

    const completed = await params.fiscalRepo.completeExpirationRefund({
      giftCardId: item.giftCardId,
      orderId: item.orderId,
      netAmountCents,
      providerRefundId: refund.providerRefundId,
    });

    await params.adapters.whatsapp.sendStatusNotification({
      idempotencyKey: `wa:refunded:${item.giftCardId}`,
      recipientWhatsapp: item.buyerWhatsapp,
      template: 'EXPIRED_REFUNDED',
      variables: {
        giftCardId: item.giftCardId,
        amountCents: String(netAmountCents),
      },
    });

    params.logger.info(
      {
        giftCardId: item.giftCardId,
        orderId: item.orderId,
        providerRefundId: refund.providerRefundId,
        ledgerTransactionId: completed.ledgerTransactionId,
        orderStatus: completed.orderStatus,
      },
      'Expired gift card automatically refunded to buyer',
    );

    refundedGiftCardIds.push(item.giftCardId);
  }

  return {
    claimedCount: candidates.length,
    refundedCount: refundedGiftCardIds.length,
    refundedGiftCardIds,
  };
}

export function createExpirationRefundWorker(params: {
  redisUrl: string;
  prefix?: string;
  fiscalRepo: FiscalExpirationRepository;
  adapters: ExternalAdapters;
  logger: FastifyBaseLogger;
}): Worker {
  const worker = new Worker(
    PIXCARD_QUEUES.EXPIRATION_REFUND,
    async () => {
      return runExpirationRefundSweep({
        fiscalRepo: params.fiscalRepo,
        adapters: params.adapters,
        logger: params.logger,
      });
    },
    {
      connection: { url: params.redisUrl },
      prefix: params.prefix ?? 'pixcard',
      concurrency: 1,
    },
  );

  worker.on('failed', (job, err) => {
    params.logger.error({ jobId: job?.id, err: err.message }, 'Expiration refund worker failed');
  });

  return worker;
}
