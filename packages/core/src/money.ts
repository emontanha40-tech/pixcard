declare const centsBrand: unique symbol;

export type Cents = number & { readonly [centsBrand]: true };

export const GIFT_NET_PRESETS_CENTS = [5000, 10000, 15000, 20000, 30000] as const;
export const MIN_GIFT_NET_CENTS = 2000;
export const MAX_GIFT_NET_CENTS = 1000000;
export const DEFAULT_PLATFORM_FEE_CENTS = 990;

export class MoneyInvariantError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MoneyInvariantError';
  }
}

export function assertCents(value: unknown, options?: { allowZero?: boolean; fieldName?: string }): Cents {
  const field = options?.fieldName ?? 'amountCents';
  if (typeof value !== 'number' || !Number.isFinite(value) || !Number.isSafeInteger(value)) {
    throw new MoneyInvariantError(
      `${field} must be a safe integer in cents (floats and NaN are strictly forbidden)`,
    );
  }
  const minAllowed = options?.allowZero ? 0 : 1;
  if (value < minAllowed) {
    throw new MoneyInvariantError(`${field} must be >= ${minAllowed} cents`);
  }
  return value as Cents;
}

export function addCents(a: Cents, b: Cents): Cents {
  const sum = a + b;
  if (!Number.isSafeInteger(sum)) {
    throw new MoneyInvariantError('Integer overflow while adding cents');
  }
  return sum as Cents;
}

export function subtractCents(a: Cents, b: Cents): Cents {
  const diff = a - b;
  if (!Number.isSafeInteger(diff) || diff < 0) {
    throw new MoneyInvariantError('Invalid subtraction resulting in negative or unsafe cents');
  }
  return diff as Cents;
}

export interface FeePolicy {
  fixedFeeCents: Cents;
}

export interface OrderPricing {
  netAmountCents: Cents;
  feeCents: Cents;
  grossAmountCents: Cents;
}

export function calculateTaxaPorFora(
  netAmountInput: number,
  policy: FeePolicy = { fixedFeeCents: assertCents(DEFAULT_PLATFORM_FEE_CENTS, { allowZero: true }) },
): OrderPricing {
  const netAmountCents = assertCents(netAmountInput, { fieldName: 'netAmountCents' });
  if (netAmountCents < MIN_GIFT_NET_CENTS || netAmountCents > MAX_GIFT_NET_CENTS) {
    throw new MoneyInvariantError(
      `netAmountCents must be between ${MIN_GIFT_NET_CENTS} and ${MAX_GIFT_NET_CENTS}`,
    );
  }
  const feeCents = assertCents(policy.fixedFeeCents, { allowZero: true, fieldName: 'feeCents' });
  const grossAmountCents = addCents(netAmountCents, feeCents);

  return {
    netAmountCents,
    feeCents,
    grossAmountCents,
  };
}
