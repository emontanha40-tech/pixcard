import {
  type LedgerAccountCode,
  type LedgerTransactionDraft,
  validateBalancedTransaction,
} from '@pixcard/core';
import type { DatabaseClient, DatabasePool } from '../pool.js';

export interface PostedLedgerTransaction {
  id: string;
  idempotencyKey: string;
  alreadyExisted: boolean;
}

export interface TrialBalanceReport {
  totalDebitsCents: number;
  totalCreditsCents: number;
  isBalanced: boolean;
  accounts: Record<string, { debitsCents: number; creditsCents: number; netCents: number }>;
}

export class LedgerRepository {
  constructor(private readonly pool: DatabasePool) {}

  async postTransaction(
    tx: LedgerTransactionDraft,
    externalClient?: DatabaseClient,
  ): Promise<PostedLedgerTransaction> {
    validateBalancedTransaction(tx);

    const client = externalClient ?? (await this.pool.connect());
    const managesTransaction = !externalClient;

    try {
      if (managesTransaction) {
        await client.query('BEGIN');
      }

      const insertTx = await client.query<{ id: string }>(
        `INSERT INTO ledger_transactions (idempotency_key, reference_type, reference_id, description)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (idempotency_key) DO NOTHING
         RETURNING id`,
        [tx.idempotencyKey, tx.referenceType, tx.referenceId, tx.description],
      );

      if (insertTx.rowCount === 0) {
        const existing = await client.query<{ id: string }>(
          'SELECT id FROM ledger_transactions WHERE idempotency_key = $1',
          [tx.idempotencyKey],
        );
        if (managesTransaction) {
          await client.query('COMMIT');
        }
        const existingRow = existing.rows[0];
        if (!existingRow) {
          throw new Error('Failed to load existing idempotent ledger transaction');
        }
        return {
          id: existingRow.id,
          idempotencyKey: tx.idempotencyKey,
          alreadyExisted: true,
        };
      }

      const transactionId = insertTx.rows[0]!.id;

      for (const entry of tx.entries) {
        await client.query(
          `INSERT INTO ledger_entries (transaction_id, account_code, direction, amount_cents, memo)
           VALUES ($1, $2, $3, $4, $5)`,
          [transactionId, entry.accountCode, entry.direction, entry.amountCents, entry.memo ?? null],
        );
      }

      if (managesTransaction) {
        await client.query('COMMIT');
      }
      return {
        id: transactionId,
        idempotencyKey: tx.idempotencyKey,
        alreadyExisted: false,
      };
    } catch (error) {
      if (managesTransaction) {
        await client.query('ROLLBACK');
      }
      throw error;
    } finally {
      if (managesTransaction) {
        client.release();
      }
    }
  }

  async getAccountBalanceCents(accountCode: LedgerAccountCode): Promise<number> {
    const res = await this.pool.query<{
      account_type: string;
      debits: string;
      credits: string;
    }>(
      `SELECT
         a.account_type,
         COALESCE(SUM(CASE WHEN e.direction = 'DEBIT' THEN e.amount_cents ELSE 0 END), 0)::text AS debits,
         COALESCE(SUM(CASE WHEN e.direction = 'CREDIT' THEN e.amount_cents ELSE 0 END), 0)::text AS credits
       FROM ledger_accounts a
       LEFT JOIN ledger_entries e ON e.account_code = a.code
       WHERE a.code = $1
       GROUP BY a.account_type`,
      [accountCode],
    );

    const row = res.rows[0];
    if (!row) {
      throw new Error(`Unknown ledger account: ${accountCode}`);
    }
    const debits = Number(row.debits);
    const credits = Number(row.credits);
    return row.account_type === 'ASSET' || row.account_type === 'EXPENSE'
      ? debits - credits
      : credits - debits;
  }

  async getTrialBalance(): Promise<TrialBalanceReport> {
    const res = await this.pool.query<{
      code: string;
      account_type: string;
      debits: string;
      credits: string;
    }>(
      `SELECT
         a.code,
         a.account_type,
         COALESCE(SUM(CASE WHEN e.direction = 'DEBIT' THEN e.amount_cents ELSE 0 END), 0)::text AS debits,
         COALESCE(SUM(CASE WHEN e.direction = 'CREDIT' THEN e.amount_cents ELSE 0 END), 0)::text AS credits
       FROM ledger_accounts a
       LEFT JOIN ledger_entries e ON e.account_code = a.code
       GROUP BY a.code, a.account_type
       ORDER BY a.code`,
    );

    let totalDebitsCents = 0;
    let totalCreditsCents = 0;
    const accounts: TrialBalanceReport['accounts'] = {};

    for (const row of res.rows) {
      const debitsCents = Number(row.debits);
      const creditsCents = Number(row.credits);
      totalDebitsCents += debitsCents;
      totalCreditsCents += creditsCents;
      const netCents =
        row.account_type === 'ASSET' || row.account_type === 'EXPENSE'
          ? debitsCents - creditsCents
          : creditsCents - debitsCents;
      accounts[row.code] = { debitsCents, creditsCents, netCents };
    }

    return {
      totalDebitsCents,
      totalCreditsCents,
      isBalanced: totalDebitsCents === totalCreditsCents,
      accounts,
    };
  }
}
