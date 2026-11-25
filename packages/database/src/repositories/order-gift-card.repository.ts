import { createHash, randomBytes } from 'node:crypto';
import {
  assertGiftCardTransition,
  assertOrderTransition,
  buildCashInSettledTransaction,
  type Cents,
  type GiftCardStatus,
  type GiftCardThemeId,
  type OrderStatus,
  redactPiiValue,
} from '@pixcard/core';
import type { DatabaseClient, DatabasePool } from '../pool.js';
import { LedgerRepository } from './ledger.repository.js';

const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

export interface GiftCardRecord {
  id: string;
  orderId: string;
  publicToken: string;
  themeId: string;
  artworkId: string | null;
  mediaDataUrl: string | null;
  mediaCaption: string | null;
  personalMessage: string | null;
  netAmountCents: number;
  feeCents: number;
  recipientName: string;
  recipientCpf: string;
  recipientWhatsapp: string;
  scheduledAt: Date | null;
  dispatchedAt: Date | null;
  expiresAt: Date;
  status: GiftCardStatus;
  createdAt: Date;
}

export interface OrderWithGiftCards {
  id: string;
  idempotencyKey: string;
  channel: 'B2C' | 'B2B_BATCH' | 'CHURCH_BATCH';
  buyerName: string;
  buyerDocument: string;
  buyerWhatsapp: string;
  totalNetCents: number;
  totalFeeCents: number;
  totalGrossCents: number;
  status: OrderStatus;
  providerTxId: string | null;
  pixQrPayload: string | null;
  paidAt: Date | null;
  createdAt: Date;
  giftCards: GiftCardRecord[];
}

export interface CreateB2COrderInput {
  idempotencyKey: string;
  buyerName: string;
  buyerDocument: string;
  buyerWhatsapp: string;
  netAmountCents: Cents;
  feeCents: Cents;
  grossAmountCents: Cents;
  themeId: GiftCardThemeId;
  artworkId?: string | null;
  mediaDataUrl?: string | null;
  mediaCaption?: string | null;
  personalMessage: string | null;
  recipientName: string;
  recipientCpf: string;
  recipientWhatsapp: string;
  scheduledAt: Date | null;
  providerTxId: string;
  pixQrPayload: string;
}

export interface SettleOrderCashInInput {
  webhookEventId: string;
  providerTxId: string;
  paidAmountCents: Cents;
  paidAt: Date;
  endToEndId: string;
}

export interface SettleOrderCashInResult {
  alreadyProcessed: boolean;
  order: OrderWithGiftCards;
  ledgerTransactionId: string | null;
}

function mapGiftCardRow(row: Record<string, unknown>): GiftCardRecord {
  return {
    id: String(row.id),
    orderId: String(row.order_id),
    publicToken: String(row.public_token),
    themeId: String(row.theme_id),
    artworkId: row.artwork_id ? String(row.artwork_id) : null,
    mediaDataUrl: row.media_data_url ? String(row.media_data_url) : null,
    mediaCaption: row.media_caption ? String(row.media_caption) : null,
    personalMessage: row.personal_message === null ? null : String(row.personal_message),
    netAmountCents: Number(row.net_amount_cents),
    feeCents: Number(row.fee_cents),
    recipientName: String(row.recipient_name),
    recipientCpf: String(row.recipient_cpf),
    recipientWhatsapp: String(row.recipient_whatsapp),
    scheduledAt: row.scheduled_at ? new Date(String(row.scheduled_at)) : null,
    dispatchedAt: row.dispatched_at ? new Date(String(row.dispatched_at)) : null,
    expiresAt: new Date(String(row.expires_at)),
    status: String(row.status) as GiftCardStatus,
    createdAt: new Date(String(row.created_at)),
  };
}

function mapOrderRow(row: Record<string, unknown>, giftCards: GiftCardRecord[]): OrderWithGiftCards {
  return {
    id: String(row.id),
    idempotencyKey: String(row.idempotency_key),
    channel: String(row.channel) as OrderWithGiftCards['channel'],
    buyerName: String(row.buyer_name),
    buyerDocument: String(row.buyer_document),
    buyerWhatsapp: String(row.buyer_whatsapp),
    totalNetCents: Number(row.total_net_cents),
    totalFeeCents: Number(row.total_fee_cents),
    totalGrossCents: Number(row.total_gross_cents),
    status: String(row.status) as OrderStatus,
    providerTxId: row.provider_tx_id === null ? null : String(row.provider_tx_id),
    pixQrPayload: row.pix_qr_payload === null ? null : String(row.pix_qr_payload),
    paidAt: row.paid_at ? new Date(String(row.paid_at)) : null,
    createdAt: new Date(String(row.created_at)),
    giftCards,
  };
}

export class OrderGiftCardRepository {
  private readonly ledgerRepo: LedgerRepository;

  constructor(private readonly pool: DatabasePool) {
    this.ledgerRepo = new LedgerRepository(pool);
  }

  private async loadGiftCards(client: DatabaseClient | DatabasePool, orderId: string): Promise<GiftCardRecord[]> {
    const res = await client.query(
      'SELECT * FROM gift_cards WHERE order_id = $1 ORDER BY created_at ASC',
      [orderId],
    );
    return res.rows.map((r) => mapGiftCardRow(r as Record<string, unknown>));
  }

  async findOrderById(orderId: string): Promise<OrderWithGiftCards | null> {
    const res = await this.pool.query('SELECT * FROM orders WHERE id = $1', [orderId]);
    const row = res.rows[0] as Record<string, unknown> | undefined;
    if (!row) return null;
    const giftCards = await this.loadGiftCards(this.pool, orderId);
    return mapOrderRow(row, giftCards);
  }

  async findOrderByIdempotencyKey(idempotencyKey: string): Promise<OrderWithGiftCards | null> {
    const res = await this.pool.query('SELECT * FROM orders WHERE idempotency_key = $1', [idempotencyKey]);
    const row = res.rows[0] as Record<string, unknown> | undefined;
    if (!row) return null;
    const giftCards = await this.loadGiftCards(this.pool, String(row.id));
    return mapOrderRow(row, giftCards);
  }

  async findOrderByProviderTxId(providerTxId: string): Promise<OrderWithGiftCards | null> {
    const res = await this.pool.query('SELECT * FROM orders WHERE provider_tx_id = $1', [providerTxId]);
    const row = res.rows[0] as Record<string, unknown> | undefined;
    if (!row) return null;
    const giftCards = await this.loadGiftCards(this.pool, String(row.id));
    return mapOrderRow(row, giftCards);
  }

  async findGiftCardById(giftCardId: string): Promise<GiftCardRecord | null> {
    const res = await this.pool.query('SELECT * FROM gift_cards WHERE id = $1', [giftCardId]);
    const row = res.rows[0] as Record<string, unknown> | undefined;
    return row ? mapGiftCardRow(row) : null;
  }

  async createB2COrderWithGiftCard(input: CreateB2COrderInput): Promise<{
    order: OrderWithGiftCards;
    alreadyExisted: boolean;
  }> {
    const existing = await this.findOrderByIdempotencyKey(input.idempotencyKey);
    if (existing) {
      return { order: existing, alreadyExisted: true };
    }

    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');

      const orderRes = await client.query(
        `INSERT INTO orders (
           idempotency_key, channel, buyer_name, buyer_document, buyer_whatsapp,
           total_net_cents, total_fee_cents, total_gross_cents, status,
           provider_tx_id, pix_qr_payload
         ) VALUES ($1, 'B2C', $2, $3, $4, $5, $6, $7, 'PENDING_PAYMENT', $8, $9)
         ON CONFLICT (idempotency_key) DO NOTHING
         RETURNING *`,
        [
          input.idempotencyKey,
          input.buyerName,
          input.buyerDocument,
          input.buyerWhatsapp,
          input.netAmountCents,
          input.feeCents,
          input.grossAmountCents,
          input.providerTxId,
          input.pixQrPayload,
        ],
      );

      if (orderRes.rowCount === 0) {
        await client.query('COMMIT');
        const raceExisting = await this.findOrderByIdempotencyKey(input.idempotencyKey);
        if (!raceExisting) {
          throw new Error('Failed to retrieve existing idempotent order');
        }
        return { order: raceExisting, alreadyExisted: true };
      }

      const orderRow = orderRes.rows[0] as Record<string, unknown>;
      const orderId = String(orderRow.id);
      const publicToken = randomBytes(24).toString('base64url');
      const baseExpiryOrigin = input.scheduledAt && input.scheduledAt.getTime() > Date.now()
        ? input.scheduledAt
        : new Date();
      const expiresAt = new Date(baseExpiryOrigin.getTime() + THIRTY_DAYS_MS);

      const giftRes = await client.query(
        `INSERT INTO gift_cards (
           order_id, public_token, theme_id, artwork_id, media_data_url, media_caption,
           personal_message, net_amount_cents, fee_cents, recipient_name, recipient_cpf,
           recipient_whatsapp, scheduled_at, expires_at, status
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, 'PENDING_PAYMENT')
         RETURNING *`,
        [
          orderId,
          publicToken,
          input.themeId,
          input.artworkId ?? null,
          input.mediaDataUrl ?? null,
          input.mediaCaption ?? null,
          input.personalMessage,
          input.netAmountCents,
          input.feeCents,
          input.recipientName,
          input.recipientCpf,
          input.recipientWhatsapp,
          input.scheduledAt,
          expiresAt,
        ],
      );

      const giftCard = mapGiftCardRow(giftRes.rows[0] as Record<string, unknown>);

      const safeAuditMeta = redactPiiValue({
        orderId,
        giftCardId: giftCard.id,
        channel: 'B2C',
        themeId: input.themeId,
        netAmountCents: input.netAmountCents,
        feeCents: input.feeCents,
        grossAmountCents: input.grossAmountCents,
        scheduledAt: input.scheduledAt?.toISOString() ?? null,
        recipientCpf: input.recipientCpf,
        recipientWhatsapp: input.recipientWhatsapp,
      });

      await client.query(
        `INSERT INTO audit_logs (event_type, entity_type, entity_id, redacted_metadata)
         VALUES ('ORDER_CREATED', 'ORDER', $1, $2::jsonb)`,
        [orderId, JSON.stringify(safeAuditMeta)],
      );

      await client.query('COMMIT');
      return {
        order: mapOrderRow(orderRow, [giftCard]),
        alreadyExisted: false,
      };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async settleOrderCashIn(input: SettleOrderCashInInput): Promise<SettleOrderCashInResult> {
    const requestHash = createHash('sha256')
      .update(`${input.providerTxId}:${input.paidAmountCents}:${input.endToEndId}`)
      .digest('hex');

    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');

      const claimRes = await client.query(
        `INSERT INTO idempotency_keys (scope, key, request_hash, status)
         VALUES ('pix_cashin_webhook', $1, $2, 'IN_PROGRESS')
         ON CONFLICT (scope, key) DO NOTHING
         RETURNING key`,
        [input.webhookEventId, requestHash],
      );

      const orderRes = await client.query(
        'SELECT * FROM orders WHERE provider_tx_id = $1 FOR UPDATE',
        [input.providerTxId],
      );
      const orderRow = orderRes.rows[0] as Record<string, unknown> | undefined;
      if (!orderRow) {
        throw new Error(`Order not found for providerTxId=${input.providerTxId}`);
      }

      const orderId = String(orderRow.id);
      const currentOrderStatus = String(orderRow.status) as OrderStatus;

      // Idempotent duplicate webhook handling
      if (claimRes.rowCount === 0 || currentOrderStatus === 'PAID') {
        const giftCards = await this.loadGiftCards(client, orderId);
        await client.query('COMMIT');
        return {
          alreadyProcessed: true,
          order: mapOrderRow(orderRow, giftCards),
          ledgerTransactionId: null,
        };
      }

      assertOrderTransition(currentOrderStatus, 'PAID');

      const expectedGross = Number(orderRow.total_gross_cents);
      if (input.paidAmountCents !== expectedGross) {
        throw new Error(
          `Pix paidAmountCents (${input.paidAmountCents}) diverges from order totalGrossCents (${expectedGross})`,
        );
      }

      const updatedOrderRes = await client.query(
        `UPDATE orders
         SET status = 'PAID', paid_at = $2, version = version + 1, updated_at = NOW()
         WHERE id = $1
         RETURNING *`,
        [orderId, input.paidAt],
      );
      const updatedOrderRow = updatedOrderRes.rows[0] as Record<string, unknown>;

      const giftRowsRes = await client.query(
        'SELECT * FROM gift_cards WHERE order_id = $1 FOR UPDATE',
        [orderId],
      );

      const updatedGiftCards: GiftCardRecord[] = [];
      const nowMs = Date.now();

      for (const rawGift of giftRowsRes.rows as Record<string, unknown>[]) {
        const gift = mapGiftCardRow(rawGift);
        const isFutureScheduled = gift.scheduledAt !== null && gift.scheduledAt.getTime() > nowMs + 1000;
        const nextStatus: GiftCardStatus = isFutureScheduled ? 'PAID_SCHEDULED' : 'AVAILABLE';
        assertGiftCardTransition(gift.status, nextStatus);

        const expiryOrigin = isFutureScheduled && gift.scheduledAt ? gift.scheduledAt : input.paidAt;
        const expiresAt = new Date(expiryOrigin.getTime() + THIRTY_DAYS_MS);

        const updatedGiftRes = await client.query(
          `UPDATE gift_cards
           SET status = $2, expires_at = $3, version = version + 1, updated_at = NOW()
           WHERE id = $1
           RETURNING *`,
          [gift.id, nextStatus, expiresAt],
        );
        updatedGiftCards.push(mapGiftCardRow(updatedGiftRes.rows[0] as Record<string, unknown>));
      }

      await client.query(
        `UPDATE batch_uploads
         SET status = 'COMPLETED', updated_at = NOW()
         WHERE order_id = $1 AND status = 'AWAITING_PAYMENT'`,
        [orderId],
      );

      const ledgerTx = buildCashInSettledTransaction({
        idempotencyKey: `ledger:cashin:${orderId}`,
        orderId,
        netAmountCents: Number(updatedOrderRow.total_net_cents),
        feeCents: Number(updatedOrderRow.total_fee_cents),
      });

      const postedLedger = await this.ledgerRepo.postTransaction(ledgerTx, client);

      await client.query(
        `UPDATE idempotency_keys
         SET status = 'COMPLETED',
             response_payload = $2::jsonb,
             updated_at = NOW()
         WHERE scope = 'pix_cashin_webhook' AND key = $1`,
        [
          input.webhookEventId,
          JSON.stringify({ orderId, ledgerTransactionId: postedLedger.id }),
        ],
      );

      await client.query(
        `INSERT INTO audit_logs (event_type, entity_type, entity_id, redacted_metadata)
         VALUES ('ORDER_CASH_IN_SETTLED', 'ORDER', $1, $2::jsonb)`,
        [
          orderId,
          JSON.stringify(
            redactPiiValue({
              orderId,
              webhookEventId: input.webhookEventId,
              paidAmountCents: input.paidAmountCents,
              ledgerTransactionId: postedLedger.id,
              giftCardCount: updatedGiftCards.length,
            }),
          ),
        ],
      );

      await client.query('COMMIT');
      return {
        alreadyProcessed: false,
        order: mapOrderRow(updatedOrderRow, updatedGiftCards),
        ledgerTransactionId: postedLedger.id,
      };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async markGiftCardDispatched(giftCardId: string, providerMessageId: string): Promise<GiftCardRecord> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');

      const res = await client.query('SELECT * FROM gift_cards WHERE id = $1 FOR UPDATE', [giftCardId]);
      const row = res.rows[0] as Record<string, unknown> | undefined;
      if (!row) {
        throw new Error(`GiftCard not found: ${giftCardId}`);
      }
      const gift = mapGiftCardRow(row);
      if (gift.dispatchedAt !== null) {
        await client.query('COMMIT');
        return gift;
      }

      let nextStatus: GiftCardStatus = gift.status;
      if (gift.status === 'PAID_SCHEDULED') {
        assertGiftCardTransition('PAID_SCHEDULED', 'AVAILABLE');
        nextStatus = 'AVAILABLE';
      }

      const updated = await client.query(
        `UPDATE gift_cards
         SET status = $2, dispatched_at = NOW(), version = version + 1, updated_at = NOW()
         WHERE id = $1
         RETURNING *`,
        [giftCardId, nextStatus],
      );

      await client.query(
        `INSERT INTO audit_logs (event_type, entity_type, entity_id, redacted_metadata)
         VALUES ('GIFT_CARD_DISPATCHED_WHATSAPP', 'GIFT_CARD', $1, $2::jsonb)`,
        [
          giftCardId,
          JSON.stringify({
            giftCardId,
            providerMessageId,
            status: nextStatus,
          }),
        ],
      );

      await client.query('COMMIT');
      return mapGiftCardRow(updated.rows[0] as Record<string, unknown>);
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }
}
