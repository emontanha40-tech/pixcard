import { Worker } from 'bullmq';
import type { FastifyBaseLogger } from 'fastify';
import { extractFirstName } from '@pixcard/core';
import type { OrderGiftCardRepository } from '@pixcard/database';
import type { ExternalAdapters } from '../adapters.js';
import { PIXCARD_QUEUES, type WhatsAppDispatchJobData } from '../queue.js';

export function createWhatsAppDispatchWorker(params: {
  redisUrl: string;
  prefix?: string;
  orderRepo: OrderGiftCardRepository;
  adapters: ExternalAdapters;
  logger: FastifyBaseLogger;
  publicWebBaseUrl?: string;
}): Worker<WhatsAppDispatchJobData> {
  const publicBase = params.publicWebBaseUrl ?? process.env.PUBLIC_WEB_URL ?? 'http://localhost:3101';

  const worker = new Worker<WhatsAppDispatchJobData>(
    PIXCARD_QUEUES.WHATSAPP_DISPATCH,
    async (job) => {
      const { giftCardId, orderId } = job.data;
      const gift = await params.orderRepo.findGiftCardById(giftCardId);
      if (!gift) {
        params.logger.warn({ giftCardId, orderId }, 'Skipping WhatsApp dispatch: gift card not found');
        return { skipped: true, reason: 'not_found' };
      }

      if (gift.dispatchedAt !== null) {
        params.logger.info({ giftCardId, orderId }, 'Gift card already dispatched (idempotent skip)');
        return { skipped: true, reason: 'already_dispatched' };
      }

      if (gift.status !== 'AVAILABLE' && gift.status !== 'PAID_SCHEDULED') {
        params.logger.warn(
          { giftCardId, orderId, status: gift.status },
          'Skipping WhatsApp dispatch due to non-dispatchable gift card status',
        );
        return { skipped: true, reason: 'invalid_status' };
      }

      const unboxingUrl = `${publicBase.replace(/\/$/, '')}/v/${gift.publicToken}`;
      const delivery = await params.adapters.whatsapp.sendGiftCardLink({
        idempotencyKey: `wa:dispatch:${gift.id}`,
        recipientWhatsapp: gift.recipientWhatsapp,
        recipientFirstName: extractFirstName(gift.recipientName),
        unboxingUrl,
        themeId: gift.themeId,
      });

      const updated = await params.orderRepo.markGiftCardDispatched(gift.id, delivery.providerMessageId);
      params.logger.info(
        {
          giftCardId: gift.id,
          orderId,
          providerMessageId: delivery.providerMessageId,
          status: updated.status,
        },
        'Gift card link dispatched via WhatsApp',
      );

      return {
        dispatched: true,
        providerMessageId: delivery.providerMessageId,
      };
    },
    {
      connection: { url: params.redisUrl },
      prefix: params.prefix ?? 'pixcard',
      concurrency: 5,
    },
  );

  worker.on('failed', (job, err) => {
    params.logger.error(
      { jobId: job?.id, giftCardId: job?.data?.giftCardId, err: err.message },
      'WhatsApp dispatch job failed',
    );
  });

  return worker;
}
