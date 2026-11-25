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
      <form onSubmit={handleUnlock} className="wallet-card">
        <div className="wallet-card-header">
          <span>Acesso restrito</span>
          <span className="wallet-card-meta">Operação</span>
        </div>
        <div className="wallet-card-body" style={{ padding: 18, gap: 12 }}>
          <p style={{ margin: 0, fontSize: 14, color: '#4b5563' }}>
            Digite o token operacional para abrir o painel contábil.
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
            {loading ? 'Validando...' : 'Desbloquear painel'}
          </button>
        </div>
      </form>
    );
  }

  if (!data) {
    return <div className="error-box">Não foi possível carregar os dados da API agora.</div>;
  }

  return (
    <div style={{ display: 'grid', gap: 14 }}>
      <div className="section-header" style={{ marginTop: 14, marginBottom: 0 }}>
        <h2 className="section-title">Conciliação</h2>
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

      {/* Ledger Balance Card */}
      <section className="wallet-card">
        <div className="wallet-card-header">
          <span>Ledger Contábil</span>
          <span className="wallet-card-meta">
            {data.ledgerZeroSumVerified ? 'Balanceado ✓' : 'Divergência'}
          </span>
        </div>
        <div className="wallet-card-body">
          <div className="wallet-group">
            <div className="wallet-row">
              <div className="wallet-row-left">
                <span className="row-icon" style={{ background: '#ecfdf5', color: '#059669' }}>
                  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <rect x="2" y="5" width="20" height="14" rx="3" />
                    <path d="M2 10h20" />
                  </svg>
                </span>
                <span className="row-label">Custódia de vales</span>
              </div>
              <span className="row-value">{money(data.trialBalance.accounts.LIABILITY_GIFT_CUSTODY?.netCents ?? 0)}</span>
            </div>

            <div className="wallet-row">
              <div className="wallet-row-left">
                <span className="row-icon" style={{ background: '#111827', color: '#ffffff' }}>
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <circle cx="12" cy="12" r="9" />
                    <path d="M12 7v10" />
                  </svg>
                </span>
                <span className="row-label">Receita de taxas</span>
              </div>
              <span className="row-value" style={{ color: '#059669' }}>
                {money(data.trialBalance.accounts.REVENUE_PLATFORM_FEE?.netCents ?? 0)}
              </span>
            </div>

            <div className="wallet-row">
              <div className="wallet-row-left">
                <span className="row-icon" style={{ background: '#f0f9ff', color: '#0284c7' }}>
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                    <path d="M14 2v6h6" />
                  </svg>
                </span>
                <div>
                  <div className="row-label">NFS-e emitidas</div>
                  <div className="row-sublabel">Base exclusiva sobre a taxa</div>
                </div>
              </div>
              <span className="row-value">
                {data.counts.nfseIssuedCount} ({money(data.counts.nfseTotalFeeCents)})
              </span>
            </div>

            <div className="wallet-row">
              <div className="wallet-row-left">
                <span className="row-icon" style={{ background: '#fffbeb', color: '#d97706' }}>
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                  </svg>
                </span>
                <span className="row-label">Bloqueios DICT CPF</span>
              </div>
              <span className="row-value">{data.counts.payoutsByStatus.BLOCKED_CPF_MISMATCH ?? 0}</span>
            </div>
          </div>
        </div>
      </section>

      {/* Status Summary Card */}
      <section className="wallet-card">
        <div className="wallet-card-header">
          <span>Movimentação</span>
          <span className="wallet-card-meta">Lotes: {data.counts.batchUploadsCount}</span>
        </div>
        <div className="wallet-card-body">
          <div className="wallet-group">
            {Object.entries(data.counts.giftCardsByStatus).length === 0 ? (
              <div className="wallet-row">
                <span className="row-label" style={{ color: '#6b7280' }}>Nenhum cartão emitido ainda</span>
                <span className="row-value">0</span>
              </div>
            ) : (
              Object.entries(data.counts.giftCardsByStatus).map(([k, v]) => (
                <div key={k} className="wallet-row">
                  <span className="row-label">Cartões • {k}</span>
                  <span className="row-value">{v}</span>
                </div>
              ))
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
