import { Worker } from 'bullmq';
import type { FastifyBaseLogger } from 'fastify';
import { assertCents } from '@pixcard/core';
import type { FiscalExpirationRepository, OrderGiftCardRepository } from '@pixcard/database';
import type { ExternalAdapters } from '../adapters.js';
import { PIXCARD_QUEUES } from '../queue.js';

export interface NfseIssueJobData {
  orderId: string;
}

export function createNfseIssueWorker(params: {
  redisUrl: string;
  prefix?: string;
  orderRepo: OrderGiftCardRepository;
  fiscalRepo: FiscalExpirationRepository;
  adapters: ExternalAdapters;
  logger: FastifyBaseLogger;
}): Worker<NfseIssueJobData> {
  const worker = new Worker<NfseIssueJobData>(
    PIXCARD_QUEUES.NFSE_ISSUE,
    async (job) => {
      const { orderId } = job.data;
      const order = await params.orderRepo.findOrderById(orderId);
      if (!order) {
        params.logger.warn({ orderId }, 'Skipping NFS-e issuance: order not found');
        return { skipped: true, reason: 'not_found' };
      }
      if (order.status === 'PENDING_PAYMENT' || order.status === 'CANCELLED' || order.status === 'EXPIRED') {
        params.logger.warn({ orderId, status: order.status }, 'Skipping NFS-e issuance: order not paid');
        return { skipped: true, reason: 'not_paid' };
      }
      if (order.totalFeeCents <= 0) {
        return { skipped: true, reason: 'zero_fee' };
      }

      const idempotencyKey = `nfse:order:${order.id}`;
      // CRITICAL FISCAL INVARIANT: NFS-e is strictly over platform service fee ONLY (never principal!)
      const serviceFeeCents = assertCents(order.totalFeeCents, { fieldName: 'totalFeeCents' });

      const issued = await params.adapters.nfse.issueNfse({
        idempotencyKey,
        orderId: order.id,
        serviceFeeCents,
        buyerDocument: order.buyerDocument,
        serviceDescription: `Intermediacao tecnologica PixCard (${order.giftCards.length} cartao/cartoes)`,
      });

      const saved = await params.fiscalRepo.recordIssuedNfse({
        orderId: order.id,
        idempotencyKey,
        serviceFeeCents,
        providerInvoiceId: issued.providerInvoiceId,
        nfseNumber: issued.nfseNumber,
      });

      params.logger.info(
        {
          orderId: order.id,
          nfseNumber: saved.invoice.nfseNumber,
          serviceFeeCents: saved.invoice.serviceFeeCents,
          alreadyExisted: saved.alreadyExisted,
        },
        'NFS-e issued strictly over platform fee',
      );

      return {
        issued: true,
        nfseNumber: saved.invoice.nfseNumber,
        serviceFeeCents: saved.invoice.serviceFeeCents,
      };
    },
    {
      connection: { url: params.redisUrl },
      prefix: params.prefix ?? 'pixcard',
      concurrency: 5,
    },
  );

  worker.on('failed', (job, err) => {
    params.logger.error({ jobId: job?.id, orderId: job?.data?.orderId, err: err.message }, 'NFS-e worker failed');
  });

  return worker;
}
