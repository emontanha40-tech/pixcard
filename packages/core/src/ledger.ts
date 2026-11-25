import { addCents, assertCents, type Cents } from './money.js';

export type LedgerAccountCode =
  | 'ASSET_PIX_CLEARING'
  | 'LIABILITY_GIFT_CUSTODY'
  | 'REVENUE_PLATFORM_FEE'
  | 'LIABILITY_REFUND_PAYABLE';

export type LedgerDirection = 'DEBIT' | 'CREDIT';

export interface LedgerEntryDraft {
  accountCode: LedgerAccountCode;
  direction: LedgerDirection;
  amountCents: Cents;
  memo?: string;
}

export interface LedgerTransactionDraft {
  idempotencyKey: string;
  referenceType: 'ORDER_CASH_IN' | 'GIFT_PAYOUT' | 'GIFT_EXPIRATION_REFUND' | 'ADJUSTMENT';
  referenceId: string;
  description: string;
  entries: LedgerEntryDraft[];
}

export class LedgerInvariantError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'LedgerInvariantError';
  }
}

export function validateBalancedTransaction(tx: LedgerTransactionDraft): void {
  if (!tx.idempotencyKey.trim()) {
    throw new LedgerInvariantError('Ledger transaction requires a non-empty idempotencyKey');
  }
  if (!tx.referenceId.trim()) {
    throw new LedgerInvariantError('Ledger transaction requires a non-empty referenceId');
  }
  if (tx.entries.length < 2) {
    throw new LedgerInvariantError('Double-entry transaction requires at least 2 entries');
  }

  let debitTotal = 0 as Cents;
  let creditTotal = 0 as Cents;

  for (const entry of tx.entries) {
    const amount = assertCents(entry.amountCents, { fieldName: 'entry.amountCents' });
    if (entry.direction === 'DEBIT') {
      debitTotal = addCents(debitTotal, amount);
    } else if (entry.direction === 'CREDIT') {
      creditTotal = addCents(creditTotal, amount);
    } else {
      throw new LedgerInvariantError(`Invalid ledger direction: ${String(entry.direction)}`);
    }
  }

  if (debitTotal !== creditTotal) {
    throw new LedgerInvariantError(
      `Unbalanced ledger transaction: debits (${debitTotal}) !== credits (${creditTotal})`,
    );
  }
}

export function buildCashInSettledTransaction(params: {
  idempotencyKey: string;
  orderId: string;
  netAmountCents: number;
  feeCents: number;
}): LedgerTransactionDraft {
  const net = assertCents(params.netAmountCents, { fieldName: 'netAmountCents' });
  const fee = assertCents(params.feeCents, { allowZero: true, fieldName: 'feeCents' });
  const gross = addCents(net, fee);

  const entries: LedgerEntryDraft[] = [
    {
      accountCode: 'ASSET_PIX_CLEARING',
      direction: 'DEBIT',
      amountCents: gross,
      memo: 'Pix cash-in settled (gross = net + fee)',
    },
    {
      accountCode: 'LIABILITY_GIFT_CUSTODY',
      direction: 'CREDIT',
      amountCents: net,
      memo: 'Principal gift value held in custody',
    },
  ];

  if (fee > 0) {
    entries.push({
      accountCode: 'REVENUE_PLATFORM_FEE',
      direction: 'CREDIT',
      amountCents: fee,
      memo: 'Platform service fee revenue (NFS-e base)',
    });
  }

  const tx: LedgerTransactionDraft = {
    idempotencyKey: params.idempotencyKey,
    referenceType: 'ORDER_CASH_IN',
    referenceId: params.orderId,
    description: `Pix cash-in settlement for order ${params.orderId}`,
    entries,
  };

  validateBalancedTransaction(tx);
  return tx;
}

export function buildPayoutSettledTransaction(params: {
  idempotencyKey: string;
  payoutId: string;
  netAmountCents: number;
}): LedgerTransactionDraft {
  const net = assertCents(params.netAmountCents, { fieldName: 'netAmountCents' });

  const tx: LedgerTransactionDraft = {
    idempotencyKey: params.idempotencyKey,
    referenceType: 'GIFT_PAYOUT',
    referenceId: params.payoutId,
    description: `Gift card Pix payout settled ${params.payoutId}`,
    entries: [
      {
        accountCode: 'LIABILITY_GIFT_CUSTODY',
        direction: 'DEBIT',
        amountCents: net,
        memo: 'Release gift custody upon recipient redemption',
      },
      {
        accountCode: 'ASSET_PIX_CLEARING',
        direction: 'CREDIT',
        amountCents: net,
        memo: 'Pix cash-out settled to recipient',
      },
    ],
  };

  validateBalancedTransaction(tx);
  return tx;
}

export function buildExpirationRefundTransaction(params: {
  idempotencyKey: string;
  giftCardId: string;
  netAmountCents: number;
}): LedgerTransactionDraft {
  const net = assertCents(params.netAmountCents, { fieldName: 'netAmountCents' });

  const tx: LedgerTransactionDraft = {
    idempotencyKey: params.idempotencyKey,
    referenceType: 'GIFT_EXPIRATION_REFUND',
    referenceId: params.giftCardId,
    description: `30-day expiration automatic refund for gift card ${params.giftCardId}`,
    entries: [
      {
        accountCode: 'LIABILITY_GIFT_CUSTODY',
        direction: 'DEBIT',
        amountCents: net,
        memo: 'Reverse custody for expired gift card',
      },
      {
        accountCode: 'ASSET_PIX_CLEARING',
        direction: 'CREDIT',
        amountCents: net,
        memo: 'Automatic Pix refund returned to buyer',
      },
    ],
  };

  validateBalancedTransaction(tx);
  return tx;
}
