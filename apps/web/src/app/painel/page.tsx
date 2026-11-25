export const dynamic = 'force-dynamic';

function formatBrl(cents: number): string {
  return (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

interface DashboardData {
  ledgerZeroSumVerified: boolean;
  trialBalance: {
    totalDebitsCents: number;
    totalCreditsCents: number;
    accounts: Record<string, { debitsCents: number; creditsCents: number; netCents: number }>;
  };
  counts: {
    ordersByStatus: Record<string, number>;
    giftCardsByStatus: Record<string, number>;
    payoutsByStatus: Record<string, number>;
    nfseIssuedCount: number;
    nfseTotalFeeCents: number;
    batchUploadsCount: number;
  };
}

export default async function OpsDashboardPage() {
  const apiUrl = process.env.API_INTERNAL_URL ?? 'http://127.0.0.1:3100';
  let data: DashboardData | null = null;
  try {
    const res = await fetch(`${apiUrl}/api/v1/ops/dashboard`, { cache: 'no-store' });
    if (res.ok) data = (await res.json()) as DashboardData;
  } catch {
    data = null;
  }

  return (
    <main style={{ maxWidth: 1040, margin: '0 auto', padding: '40px 20px 64px' }}>
      <h1 style={{ fontSize: 34, margin: '0 0 8px' }}>Painel Operacional &amp; Conciliação do Ledger</h1>
      <p style={{ color: '#cbd5e1', margin: '0 0 28px' }}>
        Prova contábil em tempo real (partidas dobradas em centavos inteiros), NFS-e sobre taxas e auditoria LGPD.
      </p>

      {!data ? (
        <p style={{ color: '#fda4af' }}>Não foi possível carregar os dados da API.</p>
      ) : (
        <div style={{ display: 'grid', gap: 20 }}>
          <div
            style={{
              padding: 20,
              borderRadius: 16,
              background: data.ledgerZeroSumVerified ? 'rgba(16, 185, 129, 0.16)' : 'rgba(244, 63, 94, 0.2)',
              border: '1px solid rgba(16, 185, 129, 0.35)',
              display: 'flex',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: 12,
            }}
          >
            <strong>
              Conciliação Contábil Global:{' '}
              {data.ledgerZeroSumVerified ? 'FECHANDO EM ZERO (BALANCEADO)' : 'DIVERGÊNCIA DETECTADA'}
            </strong>
            <span>
              Débitos: {formatBrl(data.trialBalance.totalDebitsCents)} • Créditos:{' '}
              {formatBrl(data.trialBalance.totalCreditsCents)}
            </span>
          </div>

          <section style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 16 }}>
            <div style={{ padding: 20, borderRadius: 16, background: 'rgba(15,23,42,0.75)', border: '1px solid rgba(148,163,184,0.2)' }}>
              <div style={{ fontSize: 12, color: '#94a3b8' }}>CUSTÓDIA DE VALES (PASSIVO)</div>
              <div style={{ fontSize: 26, fontWeight: 800, marginTop: 6 }}>
                {formatBrl(data.trialBalance.accounts.LIABILITY_GIFT_CUSTODY?.netCents ?? 0)}
              </div>
            </div>
            <div style={{ padding: 20, borderRadius: 16, background: 'rgba(15,23,42,0.75)', border: '1px solid rgba(148,163,184,0.2)' }}>
              <div style={{ fontSize: 12, color: '#94a3b8' }}>RECEITA DE TAXAS (BASE NFS-e)</div>
              <div style={{ fontSize: 26, fontWeight: 800, marginTop: 6, color: '#6ee7b7' }}>
                {formatBrl(data.trialBalance.accounts.REVENUE_PLATFORM_FEE?.netCents ?? 0)}
              </div>
            </div>
            <div style={{ padding: 20, borderRadius: 16, background: 'rgba(15,23,42,0.75)', border: '1px solid rgba(148,163,184,0.2)' }}>
              <div style={{ fontSize: 12, color: '#94a3b8' }}>NFS-e EMITIDAS (SÓ SOBRE TAXA)</div>
              <div style={{ fontSize: 26, fontWeight: 800, marginTop: 6 }}>
                {data.counts.nfseIssuedCount} ({formatBrl(data.counts.nfseTotalFeeCents)})
              </div>
            </div>
            <div style={{ padding: 20, borderRadius: 16, background: 'rgba(15,23,42,0.75)', border: '1px solid rgba(148,163,184,0.2)' }}>
              <div style={{ fontSize: 12, color: '#94a3b8' }}>BLOQUEIOS DICT CPF (SEGURANÇA)</div>
              <div style={{ fontSize: 26, fontWeight: 800, marginTop: 6, color: '#fcd34d' }}>
                {data.counts.payoutsByStatus.BLOCKED_CPF_MISMATCH ?? 0}
              </div>
            </div>
          </section>

          <section style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 16 }}>
            <div style={{ padding: 20, borderRadius: 16, background: 'rgba(15,23,42,0.75)', border: '1px solid rgba(148,163,184,0.2)' }}>
              <h2 style={{ margin: '0 0 12px', fontSize: 16 }}>Cartões por Status</h2>
              {Object.entries(data.counts.giftCardsByStatus).map(([k, v]) => (
                <div key={k} style={{ display: 'flex', justifyContent: 'space-between', padding: '4px 0', fontSize: 14 }}>
                  <span>{k}</span>
                  <strong>{v}</strong>
                </div>
              ))}
            </div>
            <div style={{ padding: 20, borderRadius: 16, background: 'rgba(15,23,42,0.75)', border: '1px solid rgba(148,163,184,0.2)' }}>
              <h2 style={{ margin: '0 0 12px', fontSize: 16 }}>Pedidos &amp; Lotes CSV</h2>
              <div style={{ display: 'flex', justifyContent: 'space-between', padding: '4px 0', fontSize: 14 }}>
                <span>Lotes CSV (Empresas/Igrejas)</span>
                <strong>{data.counts.batchUploadsCount}</strong>
              </div>
              {Object.entries(data.counts.ordersByStatus).map(([k, v]) => (
                <div key={k} style={{ display: 'flex', justifyContent: 'space-between', padding: '4px 0', fontSize: 14 }}>
                  <span>Pedido {k}</span>
                  <strong>{v}</strong>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}
    </main>
  );
}
