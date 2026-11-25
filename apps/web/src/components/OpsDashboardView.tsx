'use client';

import { useState } from 'react';

export interface DashboardData {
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

function formatBrl(cents: number): string {
  return (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

export function OpsDashboardView({
  initialData,
  requiresAuth,
}: {
  initialData: DashboardData | null;
  requiresAuth: boolean;
}) {
  const [data, setData] = useState<DashboardData | null>(initialData);
  const [token, setToken] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleUnlock(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setAuthError(null);
    try {
      const res = await fetch('/api/ops/dashboard', {
        cache: 'no-store',
        headers: { 'x-ops-token': token.trim() },
      });
      if (!res.ok) {
        setAuthError('Token operacional inválido.');
        return;
      }
      setData((await res.json()) as DashboardData);
    } catch {
      setAuthError('Falha ao consultar a API.');
    } finally {
      setLoading(false);
    }
  }

  if (!data && requiresAuth) {
    return (
      <form
        onSubmit={handleUnlock}
        style={{
          maxWidth: 460,
          padding: 24,
          borderRadius: 16,
          background: 'rgba(15, 23, 42, 0.78)',
          border: '1px solid rgba(148, 163, 184, 0.25)',
          display: 'grid',
          gap: 14,
        }}
      >
        <strong style={{ fontSize: 16 }}>Acesso restrito ao Painel Operacional</strong>
        <p style={{ margin: 0, fontSize: 14, color: '#cbd5e1' }}>
          Informe o token operacional configurado no servidor para visualizar o balancete contábil.
        </p>
        <input
          type="password"
          value={token}
          onChange={(e) => setToken(e.target.value)}
          placeholder="Token operacional"
          required
          style={{
            padding: '10px 12px',
            borderRadius: 10,
            border: '1px solid rgba(148, 163, 184, 0.35)',
            background: '#0f172a',
            color: '#f8fafc',
            fontSize: 14,
          }}
        />
        {authError && <div style={{ color: '#fda4af', fontSize: 13 }}>{authError}</div>}
        <button
          type="submit"
          disabled={loading}
          style={{
            padding: '10px 16px',
            borderRadius: 10,
            border: 'none',
            background: '#10b981',
            color: '#042f2e',
            fontWeight: 700,
            cursor: 'pointer',
          }}
        >
          {loading ? 'Validando...' : 'Desbloquear painel'}
        </button>
      </form>
    );
  }

  if (!data) {
    return <p style={{ color: '#fda4af' }}>Não foi possível carregar os dados da API.</p>;
  }

  return (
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
  );
}
