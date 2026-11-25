export type GiftCardStatus =
  | 'PENDING_PAYMENT'
  | 'PAID_SCHEDULED'
  | 'AVAILABLE'
  | 'REDEEMING'
  | 'REDEEMED'
  | 'EXPIRED'
  | 'REFUNDING'
  | 'REFUNDED'
  | 'CANCELLED';

export type OrderStatus =
  | 'PENDING_PAYMENT'
  | 'PAID'
  | 'EXPIRED'
  | 'CANCELLED'
  | 'PARTIALLY_REFUNDED'
  | 'REFUNDED';

export type PayoutStatus =
  | 'PENDING'
  | 'DICT_VALIDATED'
  | 'BLOCKED_CPF_MISMATCH'
  | 'PROCESSING'
  | 'SETTLED'
  | 'FAILED';

export type NfseStatus = 'PENDING' | 'ISSUING' | 'ISSUED' | 'FAILED';

export type BatchUploadStatus =
  | 'UPLOADED'
  | 'VALIDATED'
  | 'AWAITING_PAYMENT'
  | 'PROCESSING'
  | 'COMPLETED'
  | 'FAILED';

export class InvalidStateTransitionError extends Error {
  constructor(entity: string, from: string, to: string) {
    super(`Invalid ${entity} state transition: ${from} -> ${to}`);
    this.name = 'InvalidStateTransitionError';
  }
}

export const GIFT_CARD_TRANSITIONS: Record<GiftCardStatus, readonly GiftCardStatus[]> = {
  PENDING_PAYMENT: ['PAID_SCHEDULED', 'AVAILABLE', 'CANCELLED'],
  PAID_SCHEDULED: ['AVAILABLE', 'EXPIRED'],
  AVAILABLE: ['REDEEMING', 'EXPIRED'],
  REDEEMING: ['REDEEMED', 'AVAILABLE'],
  REDEEMED: [],
  EXPIRED: ['REFUNDING'],
  REFUNDING: ['REFUNDED', 'EXPIRED'],
  REFUNDED: [],
  CANCELLED: [],
};

export const ORDER_TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  PENDING_PAYMENT: ['PAID', 'EXPIRED', 'CANCELLED'],
  PAID: ['PARTIALLY_REFUNDED', 'REFUNDED'],
  PARTIALLY_REFUNDED: ['PARTIALLY_REFUNDED', 'REFUNDED'],
  REFUNDED: [],
  EXPIRED: [],
  CANCELLED: [],
};

export const PAYOUT_TRANSITIONS: Record<PayoutStatus, readonly PayoutStatus[]> = {
  PENDING: ['DICT_VALIDATED', 'BLOCKED_CPF_MISMATCH', 'FAILED'],
  DICT_VALIDATED: ['PROCESSING', 'FAILED'],
  BLOCKED_CPF_MISMATCH: [],
  PROCESSING: ['SETTLED', 'FAILED'],
  SETTLED: [],
  FAILED: ['PENDING'],
};

export const NFSE_TRANSITIONS: Record<NfseStatus, readonly NfseStatus[]> = {
  PENDING: ['ISSUING', 'FAILED'],
  ISSUING: ['ISSUED', 'FAILED'],
  ISSUED: [],
  FAILED: ['ISSUING'],
};

export const BATCH_UPLOAD_TRANSITIONS: Record<BatchUploadStatus, readonly BatchUploadStatus[]> = {
  UPLOADED: ['VALIDATED', 'FAILED'],
  VALIDATED: ['AWAITING_PAYMENT', 'FAILED'],
  AWAITING_PAYMENT: ['PROCESSING', 'FAILED'],
  PROCESSING: ['COMPLETED', 'FAILED'],
  COMPLETED: [],
  FAILED: [],
};

function assertTransition<T extends string>(
  entity: string,
  map: Record<T, readonly T[]>,
  from: T,
  to: T,
): void {
  const allowed = map[from];
  if (!allowed.includes(to)) {
    throw new InvalidStateTransitionError(entity, from, to);
  }
}

export const assertGiftCardTransition = (from: GiftCardStatus, to: GiftCardStatus): void =>
  assertTransition('GiftCard', GIFT_CARD_TRANSITIONS, from, to);

export const assertOrderTransition = (from: OrderStatus, to: OrderStatus): void =>
  assertTransition('Order', ORDER_TRANSITIONS, from, to);

export const assertPayoutTransition = (from: PayoutStatus, to: PayoutStatus): void =>
  assertTransition('Payout', PAYOUT_TRANSITIONS, from, to);

export const assertNfseTransition = (from: NfseStatus, to: NfseStatus): void =>
  assertTransition('Nfse', NFSE_TRANSITIONS, from, to);

export const assertBatchUploadTransition = (from: BatchUploadStatus, to: BatchUploadStatus): void =>
  assertTransition('BatchUpload', BATCH_UPLOAD_TRANSITIONS, from, to);
