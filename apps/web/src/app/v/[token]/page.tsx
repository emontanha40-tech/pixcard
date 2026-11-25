import { UnboxingRedeemFlow } from '../../../components/UnboxingRedeemFlow';

export const dynamic = 'force-dynamic';

export default async function UnboxingPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const apiUrl = process.env.API_INTERNAL_URL ?? 'http://127.0.0.1:3100';

  const res = await fetch(`${apiUrl}/api/v1/gift-cards/unboxing/${encodeURIComponent(token)}`, {
    cache: 'no-store',
  });

  if (!res.ok) {
    return (
      <main style={{ paddingTop: 48, textAlign: 'center' }}>
        <h1 className="brand-greeting">PixCard</h1>
        <p style={{ color: '#6b7280', marginTop: 18 }}>
          Cartão não encontrado. Verifique o link recebido no WhatsApp e tente novamente.
        </p>
      </main>
    );
  }

  const data = (await res.json()) as {
    giftCard: Parameters<typeof UnboxingRedeemFlow>[0]['initialCard'];
  };

  return (
    <main style={{ paddingTop: 12 }}>
      <UnboxingRedeemFlow token={token} initialCard={data.giftCard} />
    </main>
  );
}
