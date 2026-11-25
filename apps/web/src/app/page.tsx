import { Suspense } from 'react';
import { BuyGiftCardFlow, type HomeWalletSummary } from '../components/BuyGiftCardFlow';

export const dynamic = 'force-dynamic';

interface InvariantsPayload {
  adapterMode?: string;
}

interface DashboardPayload {
  ledgerZeroSumVerified?: boolean;
  trialBalance?: {
    accounts?: Record<string, { netCents?: number }>;
  };
  counts?: {
    giftCardsByStatus?: Record<string, number>;
    nfseIssuedCount?: number;
  };
}

async function fetchHomeData(): Promise<{
  adapterMode: string;
  apiOnline: boolean;
  summary: HomeWalletSummary | null;
}> {
  const apiUrl = process.env.API_INTERNAL_URL ?? 'http://127.0.0.1:3100';
  try {
    const [invRes, dashRes] = await Promise.all([
      fetch(`${apiUrl}/api/v1/system/invariants`, { cache: 'no-store' }),
      fetch(`${apiUrl}/api/v1/ops/dashboard`, { cache: 'no-store' }),
    ]);
    const inv = invRes.ok ? ((await invRes.json()) as InvariantsPayload) : null;
    const dash = dashRes.ok ? ((await dashRes.json()) as DashboardPayload) : null;

    const summary: HomeWalletSummary | null = dash
      ? {
          custodyCents: dash.trialBalance?.accounts?.LIABILITY_GIFT_CUSTODY?.netCents ?? 0,
          feeRevenueCents: dash.trialBalance?.accounts?.REVENUE_PLATFORM_FEE?.netCents ?? 0,
          activeCardsCount:
            (dash.counts?.giftCardsByStatus?.AVAILABLE ?? 0) +
            (dash.counts?.giftCardsByStatus?.PAID_SCHEDULED ?? 0),
          redeemedCardsCount: dash.counts?.giftCardsByStatus?.REDEEMED ?? 0,
          nfseCount: dash.counts?.nfseIssuedCount ?? 0,
          ledgerBalanced: Boolean(dash.ledgerZeroSumVerified),
        }
      : null;

    return {
      adapterMode: inv?.adapterMode ?? 'mock',
      apiOnline: invRes.ok,
      summary,
    };
  } catch {
    return { adapterMode: 'mock', apiOnline: false, summary: null };
  }
}

export default async function HomePage() {
  const { adapterMode, apiOnline, summary } = await fetchHomeData();
  return (
    <Suspense fallback={null}>
      <BuyGiftCardFlow adapterMode={adapterMode} apiOnline={apiOnline} initialSummary={summary} />
    </Suspense>
  );
}
