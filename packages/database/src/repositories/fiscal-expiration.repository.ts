import {
  assertGiftCardTransition,
  buildExpirationRefundTransaction,
  type Cents,
  type GiftCardStatus,
  type NfseStatus,
} from '@pixcard/core';
import type { DatabasePool } from '../pool.js';
import { LedgerRepository } from './ledger.repository.js';

export interface NfseInvoiceRecord {
  id: string;
  orderId: string;
  idempotencyKey: string;
  serviceFeeCents: number;
  status: NfseStatus;
  providerInvoiceId: string | null;
  nfseNumber: string | null;
  createdAt: Date;
}

export interface ExpiredGiftCardCandidate {
  giftCardId: string;
  orderId: string;
  netAmountCents: number;
  providerTxId: string;
  buyerWhatsapp: string;
  buyerName: string;
}

export class FiscalExpirationRepository {
  private readonly ledgerRepo: LedgerRepository;

  constructor(private readonly pool: DatabasePool) {
    this.ledgerRepo = new LedgerRepository(pool);
  }

  async recordIssuedNfse(params: {
    orderId: string;
    idempotencyKey: string;
    serviceFeeCents: Cents;
    providerInvoiceId: string;
    nfseNumber: string;
  }): Promise<{ invoice: NfseInvoiceRecord; alreadyExisted: boolean }> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');

      const orderRes = await client.query<{ total_fee_cents: string }>(
        'SELECT total_fee_cents::text FROM orders WHERE id = $1',
        [params.orderId],
      );
      const orderRow = orderRes.rows[0];
      if (!orderRow) {
        throw new Error(`Order not found for NFS-e issuance: ${params.orderId}`);
      }
      const orderFeeCents = Number(orderRow.total_fee_cents);
      if (params.serviceFeeCents !== orderFeeCents) {
        throw new Error(
          `Fiscal invariant violation: NFS-e serviceFeeCents (${params.serviceFeeCents}) must equal order totalFeeCents (${orderFeeCents})`,
        );
      }

      const inserted = await client.query(
        `INSERT INTO nfse_invoices (
           order_id, idempotency_key, service_fee_cents, status, provider_invoice_id, nfse_number
         ) VALUES ($1, $2, $3, 'ISSUED', $4, $5)
         ON CONFLICT (idempotency_key) DO NOTHING
         RETURNING *`,
        [
          params.orderId,
          params.idempotencyKey,
          params.serviceFeeCents,
          params.providerInvoiceId,
          params.nfseNumber,
        ],
      );

      let row: Record<string, unknown>;
      let alreadyExisted = false;

      if (inserted.rowCount === 0) {
        const existing = await client.query('SELECT * FROM nfse_invoices WHERE idempotency_key = $1', [
          params.idempotencyKey,
        ]);
        row = existing.rows[0] as Record<string, unknown>;
        alreadyExisted = true;
      } else {
        row = inserted.rows[0] as Record<string, unknown>;
        await client.query(
          `INSERT INTO audit_logs (event_type, entity_type, entity_id, redacted_metadata)
           VALUES ('NFSE_ISSUED_ON_FEE', 'ORDER', $1, $2::jsonb)`,
          [
            params.orderId,
            JSON.stringify({
              orderId: params.orderId,
              nfseNumber: params.nfseNumber,
              serviceFeeCents: params.serviceFeeCents,
            }),
          ],
        );
      }

      await client.query('COMMIT');
      return {
        alreadyExisted,
        invoice: {
          id: String(row.id),
          orderId: String(row.order_id),
          idempotencyKey: String(row.idempotency_key),
          serviceFeeCents: Number(row.service_fee_cents),
          status: String(row.status) as NfseStatus,
          providerInvoiceId: row.provider_invoice_id ? String(row.provider_invoice_id) : null,
          nfseNumber: row.nfse_number ? String(row.nfse_number) : null,
          createdAt: new Date(String(row.created_at)),
        },
      };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async findNfseByOrderId(orderId: string): Promise<NfseInvoiceRecord | null> {
    const res = await this.pool.query('SELECT * FROM nfse_invoices WHERE order_id = $1 LIMIT 1', [orderId]);
    const row = res.rows[0] as Record<string, unknown> | undefined;
    if (!row) return null;
    return {
      id: String(row.id),
      orderId: String(row.order_id),
      idempotencyKey: String(row.idempotency_key),
      serviceFeeCents: Number(row.service_fee_cents),
      status: String(row.status) as NfseStatus,
      providerInvoiceId: row.provider_invoice_id ? String(row.provider_invoice_id) : null,
      nfseNumber: row.nfse_number ? String(row.nfse_number) : null,
      createdAt: new Date(String(row.created_at)),
    };
  }

  async listNfseInvoices(limit = 50): Promise<NfseInvoiceRecord[]> {
    const res = await this.pool.query('SELECT * FROM nfse_invoices ORDER BY created_at DESC LIMIT $1', [limit]);
    return (res.rows as Record<string, unknown>[]).map((row) => ({
      id: String(row.id),
      orderId: String(row.order_id),
      idempotencyKey: String(row.idempotency_key),
      serviceFeeCents: Number(row.service_fee_cents),
      status: String(row.status) as NfseStatus,
      providerInvoiceId: row.provider_invoice_id ? String(row.provider_invoice_id) : null,
      nfseNumber: row.nfse_number ? String(row.nfse_number) : null,
      createdAt: new Date(String(row.created_at)),
    }));
  }

  async claimExpiredGiftCardsForRefund(referenceNow = new Date(), limit = 50): Promise<ExpiredGiftCardCandidate[]> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');

      const candidatesRes = await client.query(
        `SELECT g.id AS gift_card_id, g.order_id, g.net_amount_cents, g.status,
                o.provider_tx_id, o.buyer_whatsapp, o.buyer_name
         FROM gift_cards g
         JOIN orders o ON o.id = g.order_id
         WHERE g.status IN ('AVAILABLE', 'PAID_SCHEDULED')
           AND g.expires_at <= $1
           AND o.status IN ('PAID', 'PARTIALLY_REFUNDED')
           AND o.provider_tx_id IS NOT NULL
         ORDER BY g.expires_at ASC
         LIMIT $2
         FOR UPDATE OF g SKIP LOCKED`,
        [referenceNow, limit],
      );

      const claimed: ExpiredGiftCardCandidate[] = [];
      for (const row of candidatesRes.rows as Record<string, unknown>[]) {
        const currentStatus = String(row.status) as GiftCardStatus;
        assertGiftCardTransition(currentStatus, 'EXPIRED');
        assertGiftCardTransition('EXPIRED', 'REFUNDING');

        await client.query(
          `UPDATE gift_cards
           SET status = 'REFUNDING', version = version + 1, updated_at = NOW()
           WHERE id = $1`,
          [row.gift_card_id],
        );

        claimed.push({
          giftCardId: String(row.gift_card_id),
          orderId: String(row.order_id),
          netAmountCents: Number(row.net_amount_cents),
          providerTxId: String(row.provider_tx_id),
          buyerWhatsapp: String(row.buyer_whatsapp),
          buyerName: String(row.buyer_name),
        });
      }

      await client.query('COMMIT');
      return claimed;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async completeExpirationRefund(params: {
    giftCardId: string;
    orderId: string;
    netAmountCents: Cents;
    providerRefundId: string;
  }): Promise<{ ledgerTransactionId: string; orderStatus: string }> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');

      const giftRes = await client.query<{ status: string }>(
        'SELECT status FROM gift_cards WHERE id = $1 FOR UPDATE',
        [params.giftCardId],
      );
      const giftStatus = giftRes.rows[0]?.status as GiftCardStatus | undefined;
      if (!giftStatus) {
        throw new Error(`GiftCard not found for refund completion: ${params.giftCardId}`);
      }
      assertGiftCardTransition(giftStatus, 'REFUNDED');

      await client.query(
        `UPDATE gift_cards
         SET status = 'REFUNDED', refunded_at = NOW(), version = version + 1, updated_at = NOW()
         WHERE id = $1`,
        [params.giftCardId],
      );

      const ledgerTx = buildExpirationRefundTransaction({
        idempotencyKey: `ledger:exp_refund:${params.giftCardId}`,
        giftCardId: params.giftCardId,
        netAmountCents: params.netAmountCents,
      });
      const postedLedger = await this.ledgerRepo.postTransaction(ledgerTx, client);

      // Update order status (REFUNDED if all cards in order are refunded, else PARTIALLY_REFUNDED)
      const countRes = await client.query<{ total: string; refunded: string }>(
        `SELECT COUNT(*)::text AS total,
                COUNT(*) FILTER (WHERE status = 'REFUNDED')::text AS refunded
         FROM gift_cards
         WHERE order_id = $1`,
        [params.orderId],
      );
      const total = Number(countRes.rows[0]?.total ?? 0);
      const refunded = Number(countRes.rows[0]?.refunded ?? 0);
      const nextOrderStatus = total > 0 && total === refunded ? 'REFUNDED' : 'PARTIALLY_REFUNDED';

      await client.query(
        `UPDATE orders
         SET status = $2, version = version + 1, updated_at = NOW()
         WHERE id = $1`,
        [params.orderId, nextOrderStatus],
      );

      await client.query(
        `INSERT INTO audit_logs (event_type, entity_type, entity_id, redacted_metadata)
         VALUES ('GIFT_CARD_EXPIRED_REFUNDED', 'GIFT_CARD', $1, $2::jsonb)`,
        [
          params.giftCardId,
          JSON.stringify({
            giftCardId: params.giftCardId,
            orderId: params.orderId,
            netAmountCents: params.netAmountCents,
            providerRefundId: params.providerRefundId,
            ledgerTransactionId: postedLedger.id,
          }),
        ],
      );

      await client.query('COMMIT');
      return {
        ledgerTransactionId: postedLedger.id,
        orderStatus: nextOrderStatus,
      };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async claimGiftCardForManualCancelRefund(giftCardId: string): Promise<ExpiredGiftCardCandidate | null> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const res = await client.query(
        `SELECT g.id AS gift_card_id, g.order_id, g.net_amount_cents, g.status,
                o.provider_tx_id, o.buyer_whatsapp, o.buyer_name
         FROM gift_cards g
         JOIN orders o ON o.id = g.order_id
         WHERE g.id = $1
           AND g.status IN ('AVAILABLE', 'PAID_SCHEDULED')
           AND o.status IN ('PAID', 'PARTIALLY_REFUNDED')
           AND o.provider_tx_id IS NOT NULL
         FOR UPDATE OF g`,
        [giftCardId],
      );
      const row = res.rows[0] as Record<string, unknown> | undefined;
      if (!row) {
        await client.query('ROLLBACK');
        return null;
      }

      const currentStatus = String(row.status) as GiftCardStatus;
      assertGiftCardTransition(currentStatus, 'EXPIRED');
      assertGiftCardTransition('EXPIRED', 'REFUNDING');

      await client.query(
        `UPDATE gift_cards
         SET status = 'REFUNDING', version = version + 1, updated_at = NOW()
         WHERE id = $1`,
        [giftCardId],
      );

      await client.query('COMMIT');
      return {
        giftCardId: String(row.gift_card_id),
        orderId: String(row.order_id),
        netAmountCents: Number(row.net_amount_cents),
        providerTxId: String(row.provider_tx_id),
        buyerWhatsapp: String(row.buyer_whatsapp),
        buyerName: String(row.buyer_name),
      };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  /**
   * Used strictly in deterministic tests/mock simulations to simulate 30 days elapsed.
   */
  async backdateExpirationForTest(giftCardId: string, expiredAt = new Date(Date.now() - 60_000)): Promise<void> {
    await this.pool.query(
      'UPDATE gift_cards SET expires_at = $2, updated_at = NOW() WHERE id = $1',
      [giftCardId, expiredAt],
    );
  }
}
