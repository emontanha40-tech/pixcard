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
      <main style={{ maxWidth: 640, margin: '64px auto', padding: '0 20px', textAlign: 'center' }}>
        <h1>PixCard não encontrado</h1>
        <p style={{ color: '#cbd5e1' }}>Verifique o link recebido no WhatsApp e tente novamente.</p>
      </main>
    );
  }

  const data = (await res.json()) as {
    giftCard: Parameters<typeof UnboxingRedeemFlow>[0]['initialCard'];
  };

  return (
    <main style={{ maxWidth: 840, margin: '0 auto', padding: '44px 20px 64px' }}>
      <UnboxingRedeemFlow token={token} initialCard={data.giftCard} />
    </main>
  );
}
