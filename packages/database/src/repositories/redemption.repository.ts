import {
  assertGiftCardTransition,
  buildPayoutSettledTransaction,
  type Cents,
  type GiftCardStatus,
  maskCpf,
  maskPixKey,
  redactPiiValue,
} from '@pixcard/core';
import type { DatabasePool } from '../pool.js';
import { LedgerRepository } from './ledger.repository.js';
import type { GiftCardRecord } from './order-gift-card.repository.js';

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

export interface SettledRedemptionResult {
  giftCard: GiftCardRecord;
  payoutId: string;
  ledgerTransactionId: string;
  providerPayoutId: string;
  endToEndId: string;
}

export class RedemptionRepository {
  private readonly ledgerRepo: LedgerRepository;

  constructor(private readonly pool: DatabasePool) {
    this.ledgerRepo = new LedgerRepository(pool);
  }

  async findGiftCardByPublicToken(publicToken: string): Promise<GiftCardRecord | null> {
    const res = await this.pool.query('SELECT * FROM gift_cards WHERE public_token = $1', [publicToken]);
    const row = res.rows[0] as Record<string, unknown> | undefined;
    return row ? mapGiftCardRow(row) : null;
  }

  /**
   * Atomically transitions AVAILABLE -> REDEEMING using SELECT ... FOR UPDATE.
   * Guarantees only ONE concurrent redemption or expiration worker can own this gift card.
   */
  async acquireRedemptionLock(giftCardId: string): Promise<
    | { acquired: true; giftCard: GiftCardRecord }
    | { acquired: false; reason: 'NOT_FOUND' | 'ALREADY_REDEEMED' | 'IN_PROGRESS' | 'EXPIRED' | 'NOT_AVAILABLE' }
  > {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const res = await client.query('SELECT * FROM gift_cards WHERE id = $1 FOR UPDATE', [giftCardId]);
      const row = res.rows[0] as Record<string, unknown> | undefined;
      if (!row) {
        await client.query('ROLLBACK');
        return { acquired: false, reason: 'NOT_FOUND' };
      }

      const gift = mapGiftCardRow(row);
      if (gift.status === 'REDEEMED') {
        await client.query('ROLLBACK');
        return { acquired: false, reason: 'ALREADY_REDEEMED' };
      }
      if (gift.status === 'REDEEMING') {
        await client.query('ROLLBACK');
        return { acquired: false, reason: 'IN_PROGRESS' };
      }
      if (gift.status === 'EXPIRED' || gift.status === 'REFUNDING' || gift.status === 'REFUNDED') {
        await client.query('ROLLBACK');
        return { acquired: false, reason: 'EXPIRED' };
      }
      if (gift.status !== 'AVAILABLE') {
        await client.query('ROLLBACK');
        return { acquired: false, reason: 'NOT_AVAILABLE' };
      }
      if (gift.expiresAt.getTime() <= Date.now()) {
        await client.query('ROLLBACK');
        return { acquired: false, reason: 'EXPIRED' };
      }

      assertGiftCardTransition('AVAILABLE', 'REDEEMING');
      const updated = await client.query(
        `UPDATE gift_cards
         SET status = 'REDEEMING', version = version + 1, updated_at = NOW()
         WHERE id = $1
         RETURNING *`,
        [giftCardId],
      );

      await client.query('COMMIT');
      return {
        acquired: true,
        giftCard: mapGiftCardRow(updated.rows[0] as Record<string, unknown>),
      };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async recordBlockedCpfMismatch(params: {
    giftCardId: string;
    idempotencyKey: string;
    pixKey: string;
    dictHolderCpf: string | null;
    netAmountCents: Cents;
  }): Promise<void> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');

      const pixKeyMasked = maskPixKey(params.pixKey);
      const dictCpfMasked = params.dictHolderCpf ? maskCpf(params.dictHolderCpf) : null;

      await client.query(
        `INSERT INTO payouts (
           gift_card_id, idempotency_key, pix_key_masked, dict_holder_cpf_masked,
           cpf_matched, net_amount_cents, status, failure_reason
         ) VALUES ($1, $2, $3, $4, FALSE, $5, 'BLOCKED_CPF_MISMATCH', 'DICT holder CPF diverges from registered recipient CPF')
         ON CONFLICT (idempotency_key) DO NOTHING`,
        [params.giftCardId, params.idempotencyKey, pixKeyMasked, dictCpfMasked, params.netAmountCents],
      );

      // Release REDEEMING -> AVAILABLE so the rightful owner can retry with their own Pix key
      await client.query(
        `UPDATE gift_cards
         SET status = 'AVAILABLE', version = version + 1, updated_at = NOW()
         WHERE id = $1 AND status = 'REDEEMING'`,
        [params.giftCardId],
      );

      await client.query(
        `INSERT INTO audit_logs (event_type, entity_type, entity_id, redacted_metadata)
         VALUES ('PAYOUT_BLOCKED_CPF_MISMATCH', 'GIFT_CARD', $1, $2::jsonb)`,
        [
          params.giftCardId,
          JSON.stringify(
            redactPiiValue({
              giftCardId: params.giftCardId,
              pixKeyMasked,
              dictCpfMasked,
              reason: 'CPF_OWNERSHIP_MISMATCH',
            }),
          ),
        ],
      );

      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async releaseRedemptionLockOnError(params: {
    giftCardId: string;
    reason: string;
  }): Promise<void> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `UPDATE gift_cards
         SET status = 'AVAILABLE', version = version + 1, updated_at = NOW()
         WHERE id = $1 AND status = 'REDEEMING'`,
        [params.giftCardId],
      );
      await client.query(
        `INSERT INTO audit_logs (event_type, entity_type, entity_id, redacted_metadata)
         VALUES ('PAYOUT_ATTEMPT_FAILED', 'GIFT_CARD', $1, $2::jsonb)`,
        [params.giftCardId, JSON.stringify({ giftCardId: params.giftCardId, reason: params.reason })],
      );
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async completeRedemptionSettlement(params: {
    giftCardId: string;
    payoutIdempotencyKey: string;
    pixKey: string;
    dictHolderCpf: string;
    netAmountCents: Cents;
    providerPayoutId: string;
    endToEndId: string;
  }): Promise<SettledRedemptionResult> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');

      const giftRes = await client.query('SELECT * FROM gift_cards WHERE id = $1 FOR UPDATE', [params.giftCardId]);
      const giftRow = giftRes.rows[0] as Record<string, unknown> | undefined;
      if (!giftRow) {
        throw new Error(`GiftCard not found: ${params.giftCardId}`);
      }
      const gift = mapGiftCardRow(giftRow);
      assertGiftCardTransition(gift.status, 'REDEEMED');

      const payoutRes = await client.query<{ id: string }>(
        `INSERT INTO payouts (
           gift_card_id, idempotency_key, pix_key_masked, dict_holder_cpf_masked,
           cpf_matched, net_amount_cents, status, provider_payout_id, end_to_end_id
         ) VALUES ($1, $2, $3, $4, TRUE, $5, 'SETTLED', $6, $7)
         RETURNING id`,
        [
          params.giftCardId,
          params.payoutIdempotencyKey,
          maskPixKey(params.pixKey),
          maskCpf(params.dictHolderCpf),
          params.netAmountCents,
          params.providerPayoutId,
          params.endToEndId,
        ],
      );
      const payoutId = payoutRes.rows[0]!.id;

      const updatedGiftRes = await client.query(
        `UPDATE gift_cards
         SET status = 'REDEEMED', redeemed_at = NOW(), version = version + 1, updated_at = NOW()
         WHERE id = $1
         RETURNING *`,
        [params.giftCardId],
      );

      const ledgerTx = buildPayoutSettledTransaction({
        idempotencyKey: `ledger:payout:${params.giftCardId}`,
        payoutId,
        netAmountCents: params.netAmountCents,
      });
      const postedLedger = await this.ledgerRepo.postTransaction(ledgerTx, client);

      await client.query(
        `INSERT INTO audit_logs (event_type, entity_type, entity_id, redacted_metadata)
         VALUES ('GIFT_CARD_REDEEMED', 'GIFT_CARD', $1, $2::jsonb)`,
        [
          params.giftCardId,
          JSON.stringify({
            giftCardId: params.giftCardId,
            payoutId,
            ledgerTransactionId: postedLedger.id,
            netAmountCents: params.netAmountCents,
            providerPayoutId: params.providerPayoutId,
          }),
        ],
      );

      await client.query('COMMIT');
      return {
        giftCard: mapGiftCardRow(updatedGiftRes.rows[0] as Record<string, unknown>),
        payoutId,
        ledgerTransactionId: postedLedger.id,
        providerPayoutId: params.providerPayoutId,
        endToEndId: params.endToEndId,
      };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }
}
