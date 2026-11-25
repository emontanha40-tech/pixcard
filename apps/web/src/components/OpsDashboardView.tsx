'use client';

import { useRouter } from 'next/navigation';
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
  const router = useRouter();
  const [data, setData] = useState<DashboardData | null>(initialData);
  const [hideValues, setHideValues] = useState(false);
  const [token, setToken] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const money = (cents: number) => (hideValues ? 'R$ ••••' : formatBrl(cents));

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
      <form onSubmit={handleUnlock} className="surface-card" style={{ display: 'grid', gap: 12 }}>
        <strong style={{ fontSize: 16 }}>Acesso operacional protegido</strong>
        <p style={{ margin: 0, fontSize: 13.5, color: '#425955' }}>
          Informe o token operacional configurado no servidor para abrir a conciliação.
        </p>
        <input
          type="password"
          value={token}
          onChange={(e) => setToken(e.target.value)}
          placeholder="Token operacional"
          required
          className="clean-input"
        />
        {authError && <div className="error-box">{authError}</div>}
        <button type="submit" disabled={loading} className="btn-primary">
          {loading ? 'Validando...' : 'Desbloquear gestão'}
        </button>
      </form>
    );
  }

  if (!data) {
    return <div className="error-box">Não foi possível carregar os dados da API agora.</div>;
  }

  return (
    <div style={{ display: 'grid', gap: 14 }}>
      <div className="section-header" style={{ marginTop: 10, marginBottom: 0 }}>
        <span
          className="badge-soft"
          style={{
            background: data.ledgerZeroSumVerified ? '#e6f7f1' : '#fff1f2',
            color: data.ledgerZeroSumVerified ? '#065f46' : '#be123c',
          }}
        >
          {data.ledgerZeroSumVerified ? 'Ledger balanceado ✓' : 'Atenção: divergência'}
        </span>
        <div style={{ display: 'flex', gap: 8 }}>
          <button type="button" className="icon-circle-btn" aria-label="Atualizar" onClick={() => router.refresh()}>
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M21 12a9 9 0 1 1-2.64-6.36" />
              <path d="M21 3v6h-6" />
            </svg>
          </button>
          <button
            type="button"
            className="icon-circle-btn"
            aria-label={hideValues ? 'Mostrar valores' : 'Ocultar valores'}
            onClick={() => setHideValues((v) => !v)}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
              <circle cx="12" cy="12" r="3" />
            </svg>
          </button>
        </div>
      </div>

      <div className="kpi-grid">
        <div className="kpi-tile">
          <div className="kpi-label">Custódia de vales</div>
          <div className="kpi-value">{money(data.trialBalance.accounts.LIABILITY_GIFT_CUSTODY?.netCents ?? 0)}</div>
        </div>
        <div className="kpi-tile">
          <div className="kpi-label">Receita de taxas</div>
          <div className="kpi-value" style={{ color: '#059669' }}>
            {money(data.trialBalance.accounts.REVENUE_PLATFORM_FEE?.netCents ?? 0)}
          </div>
        </div>
        <div className="kpi-tile">
          <div className="kpi-label">NFS-e emitidas</div>
          <div className="kpi-value">{data.counts.nfseIssuedCount}</div>
        </div>
        <div className="kpi-tile">
          <div className="kpi-label">Bloqueios DICT CPF</div>
          <div className="kpi-value" style={{ color: '#b45309' }}>
            {data.counts.payoutsByStatus.BLOCKED_CPF_MISMATCH ?? 0}
          </div>
        </div>
      </div>

      <div className="surface-card" style={{ display: 'grid', gap: 10 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <strong style={{ fontSize: 15.5 }}>Status dos cartões</strong>
          <span style={{ fontSize: 12.5, color: '#6c827d' }}>Lotes CSV: {data.counts.batchUploadsCount}</span>
        </div>
        <div className="summary-list">
          {Object.entries(data.counts.giftCardsByStatus).length === 0 ? (
            <div className="summary-row">
              <span style={{ color: '#6c827d', fontSize: 14 }}>Nenhum cartão emitido ainda</span>
              <strong>0</strong>
            </div>
          ) : (
            Object.entries(data.counts.giftCardsByStatus).map(([k, v]) => (
              <div key={k} className="summary-row">
                <span style={{ fontSize: 14, color: '#425955' }}>{k}</span>
                <strong>{v}</strong>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
