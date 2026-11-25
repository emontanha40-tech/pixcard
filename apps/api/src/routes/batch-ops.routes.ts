import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import {
  assertCents,
  InvalidCnpjError,
  InvalidCpfError,
  InvalidWhatsappError,
  maskCpf,
  maskName,
  maskPhone,
  normalizeBrazilianWhatsapp,
  normalizeCpfOrCnpj,
  parseAndValidateBatchCsv,
} from '@pixcard/core';
import type { BatchOperationsRepository, FiscalExpirationRepository } from '@pixcard/database';
import type { ExternalAdapters } from '../adapters.js';
import { timingSafeEqualsString } from '../adapters/prod/http-client.js';
import type { DictValidationService } from '../services/dict-validation.service.js';
import type { RiskControlService } from '../services/risk-control.service.js';
import { runExpirationRefundSweep } from '../workers/expiration-refund.worker.js';

interface BatchDryRunBody {
  csvContent: string;
}

interface CreateBatchBody {
  idempotencyKey?: string;
  organizationType: 'COMPANY' | 'CHURCH' | 'INDIVIDUAL';
  fileName?: string;
  csvContent: string;
  artworkId?: string | null;
  mediaDataUrl?: string | null;
  mediaCaption?: string | null;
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
}

export async function registerBatchOpsRoutes(
  app: FastifyInstance,
  deps: {
    batchOpsRepo: BatchOperationsRepository;
    fiscalRepo: FiscalExpirationRepository;
    adapters: ExternalAdapters;
    dictValidationService: DictValidationService;
    riskControl: RiskControlService;
  },
): Promise<void> {
  async function resolveDictTokensInCsv(rawCsv: string): Promise<string> {
    const lines = rawCsv.split(/\r?\n/);
    const out: string[] = [];
    for (const line of lines) {
      if (!line.includes('dict:')) {
        out.push(line);
        continue;
      }
      const sep = line.includes(';') ? ';' : ',';
      const cols = line.split(sep);
      if (cols.length >= 2 && cols[1]?.trim().startsWith('dict:')) {
        const token = cols[1].trim().slice('dict:'.length);
        const verified = await deps.dictValidationService.resolveToken(token);
        if (verified) {
          cols[1] = verified.holderCpf;
          if ((!cols[0] || !cols[0].trim()) && verified.holderName) {
            cols[0] = verified.holderName;
          }
        }
      }
      out.push(cols.join(sep));
    }
    return out.join('\n');
  }

  // Dry-run CSV validation for Companies & Churches
  app.post<{ Body: BatchDryRunBody }>('/api/v1/batches/dry-run', async (request, reply) => {
    const rawCsvContent = String(request.body?.csvContent ?? '');
    if (!rawCsvContent.trim()) {
      return reply.code(400).send({ error: 'CSV_REQUIRED', message: 'Envie o conteúdo CSV para validação.' });
    }
    const csvContent = await resolveDictTokensInCsv(rawCsvContent);
    const report = parseAndValidateBatchCsv(csvContent);
    return {
      totalRows: report.totalRows,
      validCount: report.validRows.length,
      invalidCount: report.invalidRows.length,
      invalidRows: report.invalidRows,
      validPreviewMasked: report.validRows.map((r) => ({
        lineNumber: r.lineNumber,
        nameMasked: maskName(r.recipientName),
        cpfMasked: maskCpf(r.recipientCpf),
        whatsappMasked: maskPhone(r.recipientWhatsapp),
        netAmountCents: r.netAmountCents,
        feeCents: r.feeCents,
        themeId: r.themeId,
      })),
      consolidatedPricing: {
        totalNetCents: report.totalNetCents,
        totalFeeCents: report.totalFeeCents,
        totalGrossCents: report.totalGrossCents,
      },
    };
  });

  // Create Batch with a SINGLE Consolidated Pix Payment
  app.post<{ Body: CreateBatchBody }>('/api/v1/batches', async (request, reply) => {
    const body = request.body;
    if (!body?.csvContent || !body?.buyer) {
      return reply.code(400).send({ error: 'INVALID_BATCH_PAYLOAD' });
    }

    const organizationType = body.organizationType === 'CHURCH' ? 'CHURCH' : 'COMPANY';
    const resolvedCsv = await resolveDictTokensInCsv(body.csvContent);
    const report = parseAndValidateBatchCsv(resolvedCsv);
    if (report.validRows.length === 0) {
      return reply.code(400).send({
        error: 'NO_VALID_ROWS',
        message: 'Nenhuma linha válida encontrada no CSV.',
        invalidRows: report.invalidRows,
      });
    }

    try {
      const buyerName = String(body.buyer.name ?? '').trim();
      if (buyerName.length < 3) {
        return reply.code(400).send({ error: 'INVALID_BUYER_NAME', message: 'Informe o nome ou razão social.' });
      }
      const rawBuyerDoc = String(body.buyer.document ?? body.buyer.cnpj ?? body.buyer.cpf ?? '');
      const buyerDocNormalized = normalizeCpfOrCnpj(rawBuyerDoc);
      const useSeparateInvoice = body.invoice && body.invoice.useBuyerData === false;
      const invoiceDocument =
        useSeparateInvoice && body.invoice?.document?.trim()
          ? normalizeCpfOrCnpj(body.invoice.document)
          : buyerDocNormalized;
      const invoiceName =
        useSeparateInvoice && body.invoice?.name?.trim() && body.invoice.name.trim().length >= 3
          ? body.invoice.name.trim()
          : buyerName;
      const buyerWhatsapp = normalizeBrazilianWhatsapp(String(body.buyer.whatsapp ?? ''));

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

      const headerKey = request.headers['idempotency-key'];
      const idempotencyKey =
        (typeof headerKey === 'string' && headerKey.trim()) ||
        (typeof body.idempotencyKey === 'string' && body.idempotencyKey.trim()) ||
        `batch:${randomUUID()}`;

      // Risk & Emergency Kill Switch Gate
      const riskCheck = await deps.riskControl.checkOrderAllowed({
        netAmountCents: report.totalNetCents,
        buyerDocument: invoiceDocument,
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
        grossAmountCents: report.totalGrossCents,
        expiresInSeconds: 7200,
        description: `PixCard Lote ${organizationType} (${report.validRows.length} cartoes)`,
      });

      const created = await deps.batchOpsRepo.createBatchWithConsolidatedOrder({
        idempotencyKey,
        organizationType,
        fileName: String(body.fileName ?? 'lote.csv').slice(0, 120),
        buyerName: invoiceName,
        buyerDocument: invoiceDocument,
        buyerWhatsapp,
        artworkId,
        mediaDataUrl,
        mediaCaption,
        rows: report.validRows,
        invalidRowCount: report.invalidRows.length,
        totalNetCents: report.totalNetCents,
        totalFeeCents: report.totalFeeCents,
        totalGrossCents: report.totalGrossCents,
        providerTxId: charge.providerTxId,
        pixQrPayload: charge.qrCodePayload,
      });

      if (!created.alreadyExisted) {
        await deps.riskControl.recordOrderVolume({
          netAmountCents: report.totalNetCents,
          buyerDocument: invoiceDocument,
        });
      }

      app.log.info(
        {
          batchId: created.batchId,
          orderId: created.order.id,
          organizationType,
          validRows: report.validRows.length,
          invalidRows: report.invalidRows.length,
          totalGrossCents: report.totalGrossCents,
        },
        'Consolidated batch order created',
      );

      return reply.code(created.alreadyExisted ? 200 : 201).send({
        batchId: created.batchId,
        alreadyExisted: created.alreadyExisted,
        invalidRows: report.invalidRows,
        order: {
          id: created.order.id,
          channel: created.order.channel,
          status: created.order.status,
          paidAt: created.order.paidAt?.toISOString() ?? null,
          pricing: {
            netAmountCents: created.order.totalNetCents,
            feeCents: created.order.totalFeeCents,
            grossAmountCents: created.order.totalGrossCents,
            totalNetCents: created.order.totalNetCents,
            totalFeeCents: created.order.totalFeeCents,
            totalGrossCents: created.order.totalGrossCents,
          },
          pix: {
            providerTxId: created.order.providerTxId,
            qrCodePayload: created.order.pixQrPayload,
          },
          giftCardCount: created.order.giftCards.length,
          giftCards: created.order.giftCards.map((gc) => ({
            id: gc.id,
            status: gc.status,
            themeId: gc.themeId,
            personalMessage: gc.personalMessage,
            netAmountCents: gc.netAmountCents,
            feeCents: gc.feeCents,
            ...(deps.adapters.mode === 'mock' ? { mockUnboxingPath: `/v/${gc.publicToken}` } : {}),
            recipientMasked: {
              name: maskName(gc.recipientName),
              cpf: maskCpf(gc.recipientCpf),
              whatsapp: maskPhone(gc.recipientWhatsapp),
            },
            scheduledAt: gc.scheduledAt?.toISOString() ?? null,
            dispatchedAt: gc.dispatchedAt?.toISOString() ?? null,
            expiresAt: gc.expiresAt.toISOString(),
          })),
        },
      });
    } catch (error) {
      if (
        error instanceof InvalidCpfError ||
        error instanceof InvalidCnpjError ||
        error instanceof InvalidWhatsappError
      ) {
        return reply.code(400).send({ error: error.name, message: error.message });
      }
      throw error;
    }
  });

  const verifyOpsAuth = (headers: Record<string, string | string[] | undefined>): boolean => {
    const configuredToken = process.env.OPS_ADMIN_TOKEN?.trim();
    if (!configuredToken) {
      return deps.adapters.mode !== 'production';
    }
    const rawHeader =
      (typeof headers['x-ops-token'] === 'string' ? headers['x-ops-token'] : '') ||
      (typeof headers.authorization === 'string' && headers.authorization.startsWith('Bearer ')
        ? headers.authorization.slice('Bearer '.length)
        : '');
    if (!rawHeader.trim()) return false;
    return timingSafeEqualsString(configuredToken, rawHeader.trim());
  };

  // Operational & Ledger Reconciliation Dashboard (PixCard Business Central)
  app.get('/api/v1/ops/dashboard', async (request, reply) => {
    if (!verifyOpsAuth(request.headers)) {
      return reply.code(401).send({ error: 'OPS_UNAUTHORIZED', message: 'Token operacional obrigatório.' });
    }
    const [dashboard, riskControls, reviewQueue] = await Promise.all([
      deps.batchOpsRepo.getOperationalDashboard(),
      deps.riskControl.getConfig(),
      deps.riskControl.listReviewItems(),
    ]);
    return {
      ...dashboard,
      riskControls,
      reviewQueue,
    };
  });

  // Read / Update Risk Limits & Emergency Kill Switches
  app.get('/api/v1/ops/risk-controls', async (request, reply) => {
    if (!verifyOpsAuth(request.headers)) {
      return reply.code(401).send({ error: 'OPS_UNAUTHORIZED', message: 'Token operacional obrigatório.' });
    }
    return { riskControls: await deps.riskControl.getConfig() };
  });

  app.put<{
    Body: {
      killSwitchOrders?: boolean;
      killSwitchPayouts?: boolean;
      maxOrderNetCents?: number;
      maxDailyPayerNetCents?: number;
      maxDailyGlobalNetCents?: number;
      manualReviewThresholdCents?: number;
    };
  }>('/api/v1/ops/risk-controls', async (request, reply) => {
    if (!verifyOpsAuth(request.headers)) {
      return reply.code(401).send({ error: 'OPS_UNAUTHORIZED', message: 'Token operacional obrigatório.' });
    }
    const updated = await deps.riskControl.updateConfig(request.body ?? {});
    app.log.warn({ riskControls: updated }, 'Operational risk controls / kill switch updated');
    return { riskControls: updated };
  });

  // Admin Antifraud Review Decision (Approve / Block high-value payout)
  app.post<{
    Params: { giftCardId: string };
    Body: { decision: 'APPROVED' | 'BLOCKED'; reason?: string };
  }>('/api/v1/ops/gift-cards/:giftCardId/review-decision', async (request, reply) => {
    if (!verifyOpsAuth(request.headers)) {
      return reply.code(401).send({ error: 'OPS_UNAUTHORIZED', message: 'Token operacional obrigatório.' });
    }
    const decision = request.body?.decision === 'APPROVED' ? 'APPROVED' : 'BLOCKED';
    const item = await deps.riskControl.setManualReviewDecision({
      giftCardId: request.params.giftCardId,
      decision,
      reason: request.body?.reason,
    });
    return { review: item };
  });

  // Admin Manual Cancellation & Double-Entry Refund (only for unredeemed AVAILABLE / PAID_SCHEDULED cards)
  app.post<{
    Params: { giftCardId: string };
    Body: { reason?: string };
  }>('/api/v1/ops/gift-cards/:giftCardId/cancel-refund', async (request, reply) => {
    if (!verifyOpsAuth(request.headers)) {
      return reply.code(401).send({ error: 'OPS_UNAUTHORIZED', message: 'Token operacional obrigatório.' });
    }
    const claimed = await deps.fiscalRepo.claimGiftCardForManualCancelRefund(request.params.giftCardId);
    if (!claimed) {
      return reply.code(409).send({
        error: 'NOT_REFUNDABLE',
        message: 'Este cartão não pode ser cancelado (já foi resgatado, estornado ou ainda não está pago).',
      });
    }
    const netAmountCents = assertCents(claimed.netAmountCents, { fieldName: 'netAmountCents' });
    const refund = await deps.adapters.pixCashIn.requestRefund({
      idempotencyKey: `manual-refund:${claimed.giftCardId}`,
      originalProviderTxId: claimed.providerTxId,
      refundAmountCents: netAmountCents,
      reason: request.body?.reason?.trim() || 'Cancelamento administrativo antes do resgate',
    });
    const completed = await deps.fiscalRepo.completeExpirationRefund({
      giftCardId: claimed.giftCardId,
      orderId: claimed.orderId,
      netAmountCents,
      providerRefundId: refund.providerRefundId,
    });
    return {
      refunded: true,
      giftCardId: claimed.giftCardId,
      providerRefundId: refund.providerRefundId,
      ledgerTransactionId: completed.ledgerTransactionId,
      orderStatus: completed.orderStatus,
    };
  });

  // Issued NFS-e list
  app.get('/api/v1/nfse', async (request, reply) => {
    if (!verifyOpsAuth(request.headers)) {
      return reply.code(401).send({ error: 'OPS_UNAUTHORIZED', message: 'Token operacional obrigatório.' });
    }
    const invoices = await deps.fiscalRepo.listNfseInvoices(50);
    return { invoices };
  });

  // Trigger 30-day expiration sweep deterministically
  app.post('/api/v1/admin/jobs/run-expiration-sweep', async (request, reply) => {
    if (!verifyOpsAuth(request.headers)) {
      return reply.code(401).send({ error: 'OPS_UNAUTHORIZED', message: 'Token operacional obrigatório.' });
    }
    const result = await runExpirationRefundSweep({
      fiscalRepo: deps.fiscalRepo,
      adapters: deps.adapters,
      logger: app.log,
    });
    return { status: 'completed', ...result };
  });

  // Mock-only helper to simulate a gift card reaching 30 days expiration
  if (deps.adapters.mode === 'mock') {
    app.post<{ Params: { giftCardId: string } }>(
      '/api/v1/mock/gift-cards/:giftCardId/expire-now',
      async (request) => {
        await deps.fiscalRepo.backdateExpirationForTest(request.params.giftCardId);
        return { expiredSimulated: true, giftCardId: request.params.giftCardId };
      },
    );
  }
}
