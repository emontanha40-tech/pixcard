import { randomBytes } from 'node:crypto';
import {
  type Cents,
  maskCpf,
  maskName,
  redactPiiValue,
  type ValidatedBatchCsvRow,
} from '@pixcard/core';
import type { DatabasePool } from '../pool.js';
import { LedgerRepository, type TrialBalanceReport } from './ledger.repository.js';
import type { GiftCardRecord, OrderWithGiftCards } from './order-gift-card.repository.js';

const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

export interface CreateBatchConsolidatedOrderInput {
  idempotencyKey: string;
  organizationType: 'COMPANY' | 'CHURCH';
  fileName: string;
  buyerName: string;
  buyerDocument: string;
  buyerWhatsapp: string;
  artworkId?: string | null;
  mediaDataUrl?: string | null;
  mediaCaption?: string | null;
  rows: ValidatedBatchCsvRow[];
  invalidRowCount: number;
  totalNetCents: Cents;
  totalFeeCents: Cents;
  totalGrossCents: Cents;
  providerTxId: string;
  pixQrPayload: string;
}

export interface OperationalDashboardReport {
  trialBalance: TrialBalanceReport;
  ledgerZeroSumVerified: boolean;
  businessMetrics: {
    totalTransactedCents: number;
    serviceRevenueCents: number;
    custodyActiveCents: number;
    scheduledCount: number;
    completedCount: number;
    availableCount: number;
  };
  weeklyVolume: Array<{
    dateIso: string;
    dayLabel: string;
    netCents: number;
    ordersCount: number;
  }>;
  recentOperations: Array<{
    id: string;
    shortCode: string;
    orderId: string;
    themeId: string;
    netAmountCents: number;
    status: string;
    recipientNameMasked: string;
    recipientCpfMasked: string;
    scheduledAt: string | null;
    createdAt: string;
  }>;
  counts: {
    ordersByStatus: Record<string, number>;
    giftCardsByStatus: Record<string, number>;
    payoutsByStatus: Record<string, number>;
    nfseIssuedCount: number;
    nfseTotalFeeCents: number;
    batchUploadsCount: number;
  };
  recentAuditLogs: Array<{
    id: string;
    eventType: string;
    entityType: string;
    entityId: string;
    redactedMetadata: unknown;
    createdAt: string;
  }>;
}

export class BatchOperationsRepository {
  private readonly ledgerRepo: LedgerRepository;

  constructor(private readonly pool: DatabasePool) {
    this.ledgerRepo = new LedgerRepository(pool);
  }

  async createBatchWithConsolidatedOrder(input: CreateBatchConsolidatedOrderInput): Promise<{
    batchId: string;
    order: OrderWithGiftCards;
    alreadyExisted: boolean;
  }> {
    if (input.rows.length === 0) {
      throw new Error('Batch requires at least 1 valid row');
    }

    const existingOrder = await this.pool.query('SELECT * FROM orders WHERE idempotency_key = $1', [
      input.idempotencyKey,
    ]);
    if (existingOrder.rows[0]) {
      const orderRow = existingOrder.rows[0] as Record<string, unknown>;
      const orderId = String(orderRow.id);
      const batchRes = await this.pool.query<{ id: string }>('SELECT id FROM batch_uploads WHERE order_id = $1 LIMIT 1', [
        orderId,
      ]);
      const giftsRes = await this.pool.query('SELECT * FROM gift_cards WHERE order_id = $1 ORDER BY created_at ASC', [
        orderId,
      ]);
      const giftCards: GiftCardRecord[] = (giftsRes.rows as Record<string, unknown>[]).map((r) => ({
        id: String(r.id),
        orderId: String(r.order_id),
        publicToken: String(r.public_token),
        themeId: String(r.theme_id),
        artworkId: r.artwork_id ? String(r.artwork_id) : null,
        mediaDataUrl: r.media_data_url ? String(r.media_data_url) : null,
        mediaCaption: r.media_caption ? String(r.media_caption) : null,
        personalMessage: r.personal_message === null ? null : String(r.personal_message),
        netAmountCents: Number(r.net_amount_cents),
        feeCents: Number(r.fee_cents),
        recipientName: String(r.recipient_name),
        recipientCpf: String(r.recipient_cpf),
        recipientWhatsapp: String(r.recipient_whatsapp),
        scheduledAt: r.scheduled_at ? new Date(String(r.scheduled_at)) : null,
        dispatchedAt: r.dispatched_at ? new Date(String(r.dispatched_at)) : null,
        expiresAt: new Date(String(r.expires_at)),
        status: String(r.status) as GiftCardRecord['status'],
        createdAt: new Date(String(r.created_at)),
      }));

      return {
        batchId: batchRes.rows[0]?.id ?? '',
        alreadyExisted: true,
        order: {
          id: orderId,
          idempotencyKey: String(orderRow.idempotency_key),
          channel: String(orderRow.channel) as OrderWithGiftCards['channel'],
          buyerName: String(orderRow.buyer_name),
          buyerDocument: String(orderRow.buyer_document),
          buyerWhatsapp: String(orderRow.buyer_whatsapp),
          totalNetCents: Number(orderRow.total_net_cents),
          totalFeeCents: Number(orderRow.total_fee_cents),
          totalGrossCents: Number(orderRow.total_gross_cents),
          status: String(orderRow.status) as OrderWithGiftCards['status'],
          providerTxId: orderRow.provider_tx_id ? String(orderRow.provider_tx_id) : null,
          pixQrPayload: orderRow.pix_qr_payload ? String(orderRow.pix_qr_payload) : null,
          paidAt: orderRow.paid_at ? new Date(String(orderRow.paid_at)) : null,
          createdAt: new Date(String(orderRow.created_at)),
          giftCards,
        },
      };
    }

    const channel = input.organizationType === 'CHURCH' ? 'CHURCH_BATCH' : 'B2B_BATCH';
    const client = await this.pool.connect();

    try {
      await client.query('BEGIN');

      const orderRes = await client.query(
        `INSERT INTO orders (
           idempotency_key, channel, buyer_name, buyer_document, buyer_whatsapp,
           total_net_cents, total_fee_cents, total_gross_cents, status,
           provider_tx_id, pix_qr_payload
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'PENDING_PAYMENT', $9, $10)
         RETURNING *`,
        [
          input.idempotencyKey,
          channel,
          input.buyerName,
          input.buyerDocument,
          input.buyerWhatsapp,
          input.totalNetCents,
          input.totalFeeCents,
          input.totalGrossCents,
          input.providerTxId,
          input.pixQrPayload,
        ],
      );
      const orderRow = orderRes.rows[0] as Record<string, unknown>;
      const orderId = String(orderRow.id);

      const batchRes = await client.query<{ id: string }>(
        `INSERT INTO batch_uploads (
           order_id, organization_type, file_name, total_rows, valid_rows, invalid_rows, status
         ) VALUES ($1, $2, $3, $4, $5, $6, 'AWAITING_PAYMENT')
         RETURNING id`,
        [
          orderId,
          input.organizationType,
          input.fileName,
          input.rows.length + input.invalidRowCount,
          input.rows.length,
          input.invalidRowCount,
        ],
      );
      const batchId = batchRes.rows[0]!.id;

      const giftCards: GiftCardRecord[] = [];
      for (const row of input.rows) {
        const publicToken = randomBytes(24).toString('base64url');
        const origin = row.scheduledAt && row.scheduledAt.getTime() > Date.now() ? row.scheduledAt : new Date();
        const expiresAt = new Date(origin.getTime() + THIRTY_DAYS_MS);

        const giftRes = await client.query(
          `INSERT INTO gift_cards (
             order_id, batch_upload_id, public_token, theme_id, artwork_id,
             media_data_url, media_caption, personal_message,
             net_amount_cents, fee_cents, recipient_name, recipient_cpf,
             recipient_whatsapp, scheduled_at, expires_at, status
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, 'PENDING_PAYMENT')
           RETURNING *`,
          [
            orderId,
            batchId,
            publicToken,
            row.themeId,
            input.artworkId ?? null,
            input.mediaDataUrl ?? null,
            input.mediaCaption ?? null,
            row.personalMessage,
            row.netAmountCents,
            row.feeCents,
            row.recipientName,
            row.recipientCpf,
            row.recipientWhatsapp,
            row.scheduledAt,
            expiresAt,
          ],
        );
        const r = giftRes.rows[0] as Record<string, unknown>;
        giftCards.push({
          id: String(r.id),
          orderId: String(r.order_id),
          publicToken: String(r.public_token),
          themeId: String(r.theme_id),
          artworkId: r.artwork_id ? String(r.artwork_id) : null,
          mediaDataUrl: r.media_data_url ? String(r.media_data_url) : null,
          mediaCaption: r.media_caption ? String(r.media_caption) : null,
          personalMessage: r.personal_message === null ? null : String(r.personal_message),
          netAmountCents: Number(r.net_amount_cents),
          feeCents: Number(r.fee_cents),
          recipientName: String(r.recipient_name),
          recipientCpf: String(r.recipient_cpf),
          recipientWhatsapp: String(r.recipient_whatsapp),
          scheduledAt: r.scheduled_at ? new Date(String(r.scheduled_at)) : null,
          dispatchedAt: r.dispatched_at ? new Date(String(r.dispatched_at)) : null,
          expiresAt: new Date(String(r.expires_at)),
          status: String(r.status) as GiftCardRecord['status'],
          createdAt: new Date(String(r.created_at)),
        });
      }

      await client.query(
        `INSERT INTO audit_logs (event_type, entity_type, entity_id, redacted_metadata)
         VALUES ('BATCH_CONSOLIDATED_ORDER_CREATED', 'BATCH', $1, $2::jsonb)`,
        [
          batchId,
          JSON.stringify(
            redactPiiValue({
              batchId,
              orderId,
              organizationType: input.organizationType,
              validRows: input.rows.length,
              invalidRows: input.invalidRowCount,
              totalNetCents: input.totalNetCents,
              totalFeeCents: input.totalFeeCents,
              totalGrossCents: input.totalGrossCents,
            }),
          ),
        ],
      );

      await client.query('COMMIT');
      return {
        batchId,
        alreadyExisted: false,
        order: {
          id: orderId,
          idempotencyKey: String(orderRow.idempotency_key),
          channel: String(orderRow.channel) as OrderWithGiftCards['channel'],
          buyerName: String(orderRow.buyer_name),
          buyerDocument: String(orderRow.buyer_document),
          buyerWhatsapp: String(orderRow.buyer_whatsapp),
          totalNetCents: Number(orderRow.total_net_cents),
          totalFeeCents: Number(orderRow.total_fee_cents),
          totalGrossCents: Number(orderRow.total_gross_cents),
          status: String(orderRow.status) as OrderWithGiftCards['status'],
          providerTxId: orderRow.provider_tx_id ? String(orderRow.provider_tx_id) : null,
          pixQrPayload: orderRow.pix_qr_payload ? String(orderRow.pix_qr_payload) : null,
          paidAt: orderRow.paid_at ? new Date(String(orderRow.paid_at)) : null,
          createdAt: new Date(String(orderRow.created_at)),
          giftCards,
        },
      };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async getOperationalDashboard(): Promise<OperationalDashboardReport> {
    const [
      trialBalance,
      ordersRes,
      giftsRes,
      payoutsRes,
      nfseRes,
      batchRes,
      auditsRes,
      volumeRes,
      weeklyRes,
      recentOpsRes,
    ] = await Promise.all([
      this.ledgerRepo.getTrialBalance(),
      this.pool.query<{ status: string; count: string }>('SELECT status, COUNT(*)::text AS count FROM orders GROUP BY status'),
      this.pool.query<{ status: string; count: string }>('SELECT status, COUNT(*)::text AS count FROM gift_cards GROUP BY status'),
      this.pool.query<{ status: string; count: string }>('SELECT status, COUNT(*)::text AS count FROM payouts GROUP BY status'),
      this.pool.query<{ count: string; total_fee: string }>(
        `SELECT COUNT(*)::text AS count, COALESCE(SUM(service_fee_cents), 0)::text AS total_fee
         FROM nfse_invoices WHERE status = 'ISSUED'`,
      ),
      this.pool.query<{ count: string }>('SELECT COUNT(*)::text AS count FROM batch_uploads'),
      this.pool.query(
        'SELECT id, event_type, entity_type, entity_id, redacted_metadata, created_at FROM audit_logs ORDER BY created_at DESC LIMIT 25',
      ),
      this.pool.query<{ total_net: string }>(
        `SELECT COALESCE(SUM(total_net_cents), 0)::text AS total_net
         FROM orders WHERE status IN ('PAID', 'PARTIALLY_REFUNDED', 'REFUNDED')`,
      ),
      this.pool.query<{ day_iso: string; net_cents: string; orders_count: string }>(
        `SELECT TO_CHAR(DATE_TRUNC('day', created_at), 'YYYY-MM-DD') AS day_iso,
                COALESCE(SUM(total_net_cents), 0)::text AS net_cents,
                COUNT(*)::text AS orders_count
         FROM orders
         WHERE created_at >= NOW() - INTERVAL '6 days'
           AND status IN ('PAID', 'PARTIALLY_REFUNDED', 'REFUNDED')
         GROUP BY 1
         ORDER BY 1 ASC`,
      ),
      this.pool.query(
        `SELECT id, order_id, theme_id, net_amount_cents, status, recipient_name, recipient_cpf, scheduled_at, created_at
         FROM gift_cards
         ORDER BY created_at DESC
         LIMIT 15`,
      ),
    ]);

    const toMap = (rows: Array<{ status: string; count: string }>): Record<string, number> => {
      const out: Record<string, number> = {};
      for (const r of rows) out[r.status] = Number(r.count);
      return out;
    };

    const giftMap = toMap(giftsRes.rows);
    const weeklyMap = new Map(
      weeklyRes.rows.map((r) => [r.day_iso, { netCents: Number(r.net_cents), ordersCount: Number(r.orders_count) }]),
    );
    const dayNames = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
    const weeklyVolume: OperationalDashboardReport['weeklyVolume'] = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date(Date.now() - i * 24 * 60 * 60 * 1000);
      const dateIso = d.toISOString().slice(0, 10);
      const bucket = weeklyMap.get(dateIso);
      weeklyVolume.push({
        dateIso,
        dayLabel: dayNames[d.getUTCDay()] ?? '',
        netCents: bucket?.netCents ?? 0,
        ordersCount: bucket?.ordersCount ?? 0,
      });
    }

    return {
      trialBalance,
      ledgerZeroSumVerified: trialBalance.totalDebitsCents === trialBalance.totalCreditsCents,
      businessMetrics: {
        totalTransactedCents: Number(volumeRes.rows[0]?.total_net ?? 0),
        serviceRevenueCents: trialBalance.accounts.REVENUE_PLATFORM_FEE?.netCents ?? 0,
        custodyActiveCents: trialBalance.accounts.LIABILITY_GIFT_CUSTODY?.netCents ?? 0,
        scheduledCount: giftMap.PAID_SCHEDULED ?? 0,
        completedCount: giftMap.REDEEMED ?? 0,
        availableCount: giftMap.AVAILABLE ?? 0,
      },
      weeklyVolume,
      recentOperations: (recentOpsRes.rows as Record<string, unknown>[]).map((r) => {
        const idStr = String(r.id);
        return {
          id: idStr,
          shortCode: `PXC-${idStr.replace(/-/g, '').slice(0, 6).toUpperCase()}`,
          orderId: String(r.order_id),
          themeId: String(r.theme_id),
          netAmountCents: Number(r.net_amount_cents),
          status: String(r.status),
          recipientNameMasked: maskName(String(r.recipient_name)),
          recipientCpfMasked: maskCpf(String(r.recipient_cpf)),
          scheduledAt: r.scheduled_at ? new Date(String(r.scheduled_at)).toISOString() : null,
          createdAt: new Date(String(r.created_at)).toISOString(),
        };
      }),
      counts: {
        ordersByStatus: toMap(ordersRes.rows),
        giftCardsByStatus: giftMap,
        payoutsByStatus: toMap(payoutsRes.rows),
        nfseIssuedCount: Number(nfseRes.rows[0]?.count ?? 0),
        nfseTotalFeeCents: Number(nfseRes.rows[0]?.total_fee ?? 0),
        batchUploadsCount: Number(batchRes.rows[0]?.count ?? 0),
      },
      recentAuditLogs: (auditsRes.rows as Record<string, unknown>[]).map((r) => ({
        id: String(r.id),
        eventType: String(r.event_type),
        entityType: String(r.entity_type),
        entityId: String(r.entity_id),
        redactedMetadata: r.redacted_metadata,
        createdAt: new Date(String(r.created_at)).toISOString(),
      })),
    };
  }
}
