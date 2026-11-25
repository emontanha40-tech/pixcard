import type { DatabasePool } from '../pool.js';

export type IdempotencyClaimResult =
  | { acquired: true }
  | { acquired: false; status: 'IN_PROGRESS' | 'COMPLETED' | 'FAILED'; responsePayload: unknown };

export class IdempotencyRepository {
  constructor(private readonly pool: DatabasePool) {}

  async claim(scope: string, key: string, requestHash: string): Promise<IdempotencyClaimResult> {
    const inserted = await this.pool.query(
      `INSERT INTO idempotency_keys (scope, key, request_hash, status)
       VALUES ($1, $2, $3, 'IN_PROGRESS')
       ON CONFLICT (scope, key) DO NOTHING
       RETURNING scope`,
      [scope, key, requestHash],
    );

    if ((inserted.rowCount ?? 0) > 0) {
      return { acquired: true };
    }

    const existing = await this.pool.query<{
      status: 'IN_PROGRESS' | 'COMPLETED' | 'FAILED';
      request_hash: string;
      response_payload: unknown;
    }>(
      'SELECT status, request_hash, response_payload FROM idempotency_keys WHERE scope = $1 AND key = $2',
      [scope, key],
    );

    const row = existing.rows[0];
    if (!row) {
      throw new Error('Idempotency key conflict detected but row not found');
    }
    if (row.request_hash !== requestHash) {
      throw new Error(`Idempotency key reused with divergent payload hash in scope ${scope}`);
    }

    return {
      acquired: false,
      status: row.status,
      responsePayload: row.response_payload,
    };
  }

  async markCompleted(scope: string, key: string, responsePayload: unknown): Promise<void> {
    await this.pool.query(
      `UPDATE idempotency_keys
       SET status = 'COMPLETED', response_payload = $3::jsonb, updated_at = NOW()
       WHERE scope = $1 AND key = $2`,
      [scope, key, JSON.stringify(responsePayload)],
    );
  }

  async markFailed(scope: string, key: string, errorSummary: Record<string, unknown>): Promise<void> {
    await this.pool.query(
      `UPDATE idempotency_keys
       SET status = 'FAILED', response_payload = $3::jsonb, updated_at = NOW()
       WHERE scope = $1 AND key = $2`,
      [scope, key, JSON.stringify(errorSummary)],
    );
  }
}
