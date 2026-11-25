'use client';

import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';

export interface RiskControlsState {
  killSwitchOrders: boolean;
  killSwitchPayouts: boolean;
  maxOrderNetCents: number;
  maxDailyPayerNetCents: number;
  maxDailyGlobalNetCents: number;
  manualReviewThresholdCents: number;
  updatedAt: string;
}

export interface ReviewQueueItem {
  giftCardId: string;
  netAmountCents: number;
  status: 'PENDING_REVIEW' | 'APPROVED' | 'BLOCKED';
  reason: string;
  updatedAt: string;
}

export interface DashboardData {
  ledgerZeroSumVerified: boolean;
  businessMetrics?: {
    totalTransactedCents: number;
    serviceRevenueCents: number;
    custodyActiveCents: number;
    scheduledCount: number;
    completedCount: number;
    availableCount: number;
  };
  weeklyVolume?: Array<{
    dateIso: string;
    dayLabel: string;
    netCents: number;
    ordersCount: number;
  }>;
  recentOperations?: Array<{
    id: string;
    shortCode: string;
    orderId: string;
    themeId: string;
    netAmountCents: number;
    status: string;
    recipientNameMasked: string;
    recipientCpfMasked: string;
    scheduledAt: string | null;
    createdAt: string;
  }>;
  recentAuditLogs?: Array<{
    id: string;
    eventType: string;
    entityType: string;
    entityId: string;
    redactedMetadata: unknown;
    createdAt: string;
  }>;
  riskControls?: RiskControlsState;
  reviewQueue?: ReviewQueueItem[];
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

function formatReais(val: number): string {
  return val.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function statusPill(status: string): { label: string; bg: string; fg: string } {
  switch (status) {
    case 'REDEEMED':
      return { label: 'Entregue', bg: '#e6f7f1', fg: '#065f46' };
    case 'PAID_SCHEDULED':
      return { label: 'Agendado', bg: '#eff6ff', fg: '#1d4ed8' };
    case 'AVAILABLE':
      return { label: 'Disponível', bg: '#ecfdf5', fg: '#047857' };
    case 'PENDING_PAYMENT':
      return { label: 'Aguard. Pix', bg: '#fffbeb', fg: '#b45309' };
    case 'REFUNDED':
    case 'REFUNDING':
      return { label: 'Estornado', bg: '#fff1f2', fg: '#be123c' };
    default:
      return { label: status, bg: '#f1f5f9', fg: '#475569' };
  }
}

function auditLabel(eventType: string): string {
  const map: Record<string, string> = {
    ORDER_CASHIN_SETTLED: 'Pagamento Pix confirmado e conciliado',
    GIFT_CARD_DISPATCHED: 'PixCard enviado pelo WhatsApp',
    PAYOUT_SETTLED: 'Transferência Pix concluída ao destinatário',
    PAYOUT_BLOCKED_CPF_MISMATCH: 'Resgate bloqueado (CPF divergente no DICT)',
    NFSE_ISSUED_ON_FEE: 'NFS-e emitida sobre a tarifa de serviço',
    GIFT_CARD_EXPIRED_REFUNDED: 'Cartão estornado ao comprador',
    BATCH_CONSOLIDATED_ORDER_CREATED: 'Lote consolidado criado',
  };
  return map[eventType] ?? eventType.replace(/_/g, ' ');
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
  const [activeTab, setActiveTab] = useState<'central' | 'seguranca' | 'simulador'>('central');
  const [hideValues, setHideValues] = useState(false);
  const [token, setToken] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Editable risk limits form state
  const [maxOrderReais, setMaxOrderReais] = useState(
    String(Math.round((initialData?.riskControls?.maxOrderNetCents ?? 500_000) / 100)),
  );
  const [maxDailyPayerReais, setMaxDailyPayerReais] = useState(
    String(Math.round((initialData?.riskControls?.maxDailyPayerNetCents ?? 1_000_000) / 100)),
  );
  const [manualReviewReais, setManualReviewReais] = useState(
    String(Math.round((initialData?.riskControls?.manualReviewThresholdCents ?? 100_000) / 100)),
  );

  // Interactive Profitability Simulator (Connect financial model)
  const [simGiftReais, setSimGiftReais] = useState(200);
  const [simFeeReais, setSimFeeReais] = useState(9.9);
  const [simOrdersMonth, setSimOrdersMonth] = useState(1000);
  const [simCashInCost, setSimCashInCost] = useState(1.0);
  const [simPixOutCost, setSimPixOutCost] = useState(2.0);
  const [simCommsCost, setSimCommsCost] = useState(0.35);
  const [simTaxPct, setSimTaxPct] = useState(6);
  const [simFixedMonthly, setSimFixedMonthly] = useState(300);

  const sim = useMemo(() => {
    const clientPays = simGiftReais + simFeeReais;
    const taxPerOrder = simFeeReais * (simTaxPct / 100);
    const variableCost = simCashInCost + simPixOutCost + simCommsCost + taxPerOrder;
    const marginPerOrder = simFeeReais - variableCost;
    const monthlyVolume = simGiftReais * simOrdersMonth;
    const grossRevenue = simFeeReais * simOrdersMonth;
    const monthlyNet = marginPerOrder * simOrdersMonth - simFixedMonthly;
    return {
      clientPays,
      taxPerOrder,
      marginPerOrder,
      monthlyVolume,
      grossRevenue,
      monthlyNet,
    };
  }, [simGiftReais, simFeeReais, simOrdersMonth, simCashInCost, simPixOutCost, simCommsCost, simTaxPct, simFixedMonthly]);

  const money = (cents: number) => (hideValues ? 'R$ ••••' : formatBrl(cents));

  async function refreshDashboard(customToken?: string) {
    const usedToken = (customToken ?? token).trim();
    const res = await fetch('/api/ops/dashboard', {
      cache: 'no-store',
      headers: usedToken ? { 'x-ops-token': usedToken } : undefined,
    });
    if (res.ok) {
      const fresh = (await res.json()) as DashboardData;
      setData(fresh);
      if (fresh.riskControls) {
        setMaxOrderReais(String(Math.round(fresh.riskControls.maxOrderNetCents / 100)));
        setMaxDailyPayerReais(String(Math.round(fresh.riskControls.maxDailyPayerNetCents / 100)));
        setManualReviewReais(String(Math.round(fresh.riskControls.manualReviewThresholdCents / 100)));
      }
      return true;
    }
    return false;
  }

  async function handleUnlock(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setAuthError(null);
    try {
      const ok = await refreshDashboard(token);
      if (!ok) {
        setAuthError('Token operacional inválido.');
      }
    } catch {
      setAuthError('Falha ao consultar a API.');
    } finally {
      setLoading(false);
    }
  }

  async function updateRiskControls(patch: Partial<RiskControlsState>) {
    setLoading(true);
    setActionMsg(null);
    try {
      const res = await fetch('/api/ops/risk-controls', {
        method: 'PUT',
        headers: {
          'content-type': 'application/json',
          ...(token.trim() ? { 'x-ops-token': token.trim() } : {}),
        },
        body: JSON.stringify(patch),
      });
      if (!res.ok) {
        setActionMsg('Não foi possível atualizar os controles de segurança.');
        return;
      }
      await refreshDashboard();
      setActionMsg('Controles de segurança atualizados em tempo real.');
    } finally {
      setLoading(false);
    }
  }

  async function handleCancelRefund(giftCardId: string, shortCode: string) {
    setBusyId(giftCardId);
    setActionMsg(null);
    try {
      const res = await fetch(`/api/ops/gift-cards/${encodeURIComponent(giftCardId)}/cancel-refund`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(token.trim() ? { 'x-ops-token': token.trim() } : {}),
        },
        body: JSON.stringify({ reason: `Estorno administrativo ${shortCode}` }),
      });
      const json = (await res.json()) as { message?: string; refunded?: boolean };
      if (!res.ok || !json.refunded) {
        setActionMsg(json.message ?? 'Não foi possível cancelar/estornar este cartão.');
        return;
      }
      await refreshDashboard();
      setActionMsg(`Cartão ${shortCode} cancelado e estornado com sucesso no Ledger.`);
    } finally {
      setBusyId(null);
    }
  }

  async function handleReviewDecision(giftCardId: string, decision: 'APPROVED' | 'BLOCKED') {
    setBusyId(giftCardId);
    setActionMsg(null);
    try {
      const res = await fetch(`/api/ops/gift-cards/${encodeURIComponent(giftCardId)}/review-decision`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(token.trim() ? { 'x-ops-token': token.trim() } : {}),
        },
        body: JSON.stringify({ decision }),
      });
      if (!res.ok) {
        setActionMsg('Falha ao registrar decisão de análise.');
        return;
      }
      await refreshDashboard();
      setActionMsg(decision === 'APPROVED' ? 'Exceção liberada pelo administrador.' : 'Operação bloqueada com sucesso.');
    } finally {
      setBusyId(null);
    }
  }

  if (!data && requiresAuth) {
    return (
      <form onSubmit={handleUnlock} className="surface-card" style={{ display: 'grid', gap: 12 }}>
        <strong style={{ fontSize: 16 }}>Acesso operacional protegido</strong>
        <p style={{ margin: 0, fontSize: 13.5, color: '#425955' }}>
          Informe o token operacional configurado no servidor para abrir a Central PixCard Business.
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
          {loading ? 'Validando...' : 'Desbloquear central'}
        </button>
      </form>
    );
  }

  if (!data) {
    return <div className="error-box">Não foi possível carregar os dados da API agora.</div>;
  }

  const metrics = data.businessMetrics ?? {
    totalTransactedCents: 0,
    serviceRevenueCents: data.trialBalance.accounts.REVENUE_PLATFORM_FEE?.netCents ?? 0,
    custodyActiveCents: data.trialBalance.accounts.LIABILITY_GIFT_CUSTODY?.netCents ?? 0,
    scheduledCount: data.counts.giftCardsByStatus.PAID_SCHEDULED ?? 0,
    completedCount: data.counts.giftCardsByStatus.REDEEMED ?? 0,
    availableCount: data.counts.giftCardsByStatus.AVAILABLE ?? 0,
  };
  const weekly = data.weeklyVolume ?? [];
  const maxWeeklyCents = Math.max(10000, ...weekly.map((w) => w.netCents));
  const risk = data.riskControls;
  const pendingReviews = (data.reviewQueue ?? []).filter((r) => r.status === 'PENDING_REVIEW');

  return (
    <div style={{ display: 'grid', gap: 14 }}>
      {/* Status Bar + Refresh + Privacy Toggle */}
      <div className="section-header" style={{ marginTop: 0, marginBottom: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <span
            className="badge-soft"
            style={{
              background: data.ledgerZeroSumVerified ? '#e6f7f1' : '#fff1f2',
              color: data.ledgerZeroSumVerified ? '#065f46' : '#be123c',
            }}
          >
            {data.ledgerZeroSumVerified ? 'Ledger 100% balanceado ✓' : 'Divergência contábil'}
          </span>
          {(risk?.killSwitchOrders || risk?.killSwitchPayouts) && (
            <span className="badge-soft" style={{ background: '#fff1f2', color: '#be123c' }}>
              Kill Switch ativo
            </span>
          )}
        </div>
        <div style={{ display: 'flex', gap: 7 }}>
          <button
            type="button"
            className="icon-circle-btn"
            aria-label="Atualizar"
            onClick={() => {
              void refreshDashboard();
              router.refresh();
            }}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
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
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
              <circle cx="12" cy="12" r="3" />
            </svg>
          </button>
        </div>
      </div>

      {/* Sub-navigation: Central | Segurança & Travas | Simulador */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
          background: '#e7efec',
          padding: 4,
          borderRadius: 14,
          gap: 4,
        }}
      >
        {(
          [
            { id: 'central', label: 'Operações' },
            { id: 'seguranca', label: `Segurança${pendingReviews.length > 0 ? ` (${pendingReviews.length})` : ''}` },
            { id: 'simulador', label: 'Simulador' },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            className="seg-btn"
            data-active={activeTab === tab.id}
            style={{ padding: '9px 6px', fontSize: 12.5 }}
            onClick={() => setActiveTab(tab.id)}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {actionMsg && (
        <div
          style={{
            padding: '10px 13px',
            borderRadius: 13,
            background: '#ecfdf5',
            border: '1px solid #a7f3d0',
            color: '#065f46',
            fontSize: 13,
            fontWeight: 650,
          }}
        >
          {actionMsg}
        </div>
      )}

      {activeTab === 'central' && (
        <>
          {/* 4 Main Business KPIs */}
          <div className="kpi-grid">
            <div className="kpi-tile">
              <div className="kpi-label">Volume transacionado</div>
              <div className="kpi-value">{money(metrics.totalTransactedCents)}</div>
            </div>
            <div className="kpi-tile">
              <div className="kpi-label">Receita de serviços</div>
              <div className="kpi-value" style={{ color: '#059669' }}>
                {money(metrics.serviceRevenueCents)}
              </div>
            </div>
            <div className="kpi-tile">
              <div className="kpi-label">Custódia segregada</div>
              <div className="kpi-value">{money(metrics.custodyActiveCents)}</div>
            </div>
            <div className="kpi-tile">
              <div className="kpi-label">Concluídos / Agend.</div>
              <div className="kpi-value" style={{ fontSize: 17 }}>
                {metrics.completedCount} <span style={{ color: '#6c827d', fontWeight: 600 }}>/ {metrics.scheduledCount}</span>
              </div>
            </div>
          </div>

          {/* Weekly Financial Volume Chart */}
          <div className="surface-card" style={{ display: 'grid', gap: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <strong style={{ fontSize: 14.5 }}>Volume financeiro semanal</strong>
              <span style={{ fontSize: 11.5, color: '#6c827d' }}>Últimos 7 dias (dados reais)</span>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 6, alignItems: 'end', height: 96, paddingTop: 10 }}>
              {weekly.map((day) => {
                const pct = Math.max(8, Math.round((day.netCents / maxWeeklyCents) * 100));
                return (
                  <div key={day.dateIso} style={{ display: 'grid', gap: 5, justifyItems: 'center' }}>
                    <div
                      title={`${day.dayLabel}: ${formatBrl(day.netCents)} (${day.ordersCount} pedidos)`}
                      style={{
                        width: '100%',
                        maxWidth: 28,
                        height: `${Math.max(8, Math.round((pct / 100) * 68))}px`,
                        borderRadius: '8px 8px 4px 4px',
                        background:
                          day.netCents > 0
                            ? 'linear-gradient(180deg, #059669 0%, #0b2e2a 100%)'
                            : '#e2ebe7',
                      }}
                    />
                    <span style={{ fontSize: 10.5, fontWeight: 700, color: '#6c827d' }}>{day.dayLabel}</span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Recent Operations with Admin Cancel/Refund */}
          <div className="surface-card" style={{ display: 'grid', gap: 10 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <strong style={{ fontSize: 14.5 }}>Últimas operações</strong>
              <span style={{ fontSize: 11.5, color: '#6c827d' }}>
                NFS-e: {data.counts.nfseIssuedCount} • Lotes: {data.counts.batchUploadsCount}
              </span>
            </div>
            <div className="summary-list">
              {(data.recentOperations ?? []).length === 0 ? (
                <div className="summary-row">
                  <span style={{ color: '#6c827d', fontSize: 13.5 }}>Nenhuma operação registrada ainda</span>
                </div>
              ) : (
                (data.recentOperations ?? []).map((op) => {
                  const pill = statusPill(op.status);
                  const canCancel = op.status === 'AVAILABLE' || op.status === 'PAID_SCHEDULED';
                  return (
                    <div key={op.id} className="summary-row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 7 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                        <div>
                          <div style={{ fontSize: 13.5, fontWeight: 800, color: '#0f1f1d' }}>
                            {op.shortCode} • {op.recipientNameMasked}
                          </div>
                          <div style={{ fontSize: 11.5, color: '#6c827d', marginTop: 1 }}>
                            CPF {op.recipientCpfMasked} • {new Date(op.createdAt).toLocaleString('pt-BR')}
                          </div>
                        </div>
                        <div style={{ textAlign: 'right' }}>
                          <div style={{ fontSize: 14, fontWeight: 800 }}>{money(op.netAmountCents)}</div>
                          <span
                            style={{
                              display: 'inline-block',
                              marginTop: 2,
                              fontSize: 10.5,
                              fontWeight: 750,
                              padding: '2px 8px',
                              borderRadius: 999,
                              background: pill.bg,
                              color: pill.fg,
                            }}
                          >
                            {pill.label}
                          </span>
                        </div>
                      </div>
                      {canCancel && (
                        <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                          <button
                            type="button"
                            disabled={busyId === op.id}
                            onClick={() => void handleCancelRefund(op.id, op.shortCode)}
                            style={{
                              border: '1px solid #fecdd3',
                              background: '#fff1f2',
                              color: '#be123c',
                              borderRadius: 9,
                              padding: '5px 10px',
                              fontSize: 11.5,
                              fontWeight: 700,
                              cursor: 'pointer',
                            }}
                          >
                            {busyId === op.id ? 'Estornando...' : 'Cancelar e estornar Pix'}
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Audit Timeline */}
          <div className="surface-card" style={{ display: 'grid', gap: 10 }}>
            <strong style={{ fontSize: 14.5 }}>Trilha de auditoria (tempo real)</strong>
            <div className="summary-list">
              {(data.recentAuditLogs ?? []).slice(0, 8).map((log) => (
                <div key={log.id} className="summary-row" style={{ padding: '10px 13px' }}>
                  <div>
                    <div style={{ fontSize: 12.5, fontWeight: 700, color: '#0f1f1d' }}>{auditLabel(log.eventType)}</div>
                    <div style={{ fontSize: 11, color: '#6c827d', marginTop: 1 }}>
                      {new Date(log.createdAt).toLocaleString('pt-BR')}
                    </div>
                  </div>
                  <span style={{ fontSize: 10.5, fontWeight: 700, color: '#059669' }}>{log.entityType}</span>
                </div>
              ))}
            </div>
          </div>
        </>
      )}

      {activeTab === 'seguranca' && (
        <>
          {/* Emergency Kill Switches */}
          <div className="surface-card" style={{ display: 'grid', gap: 12, borderColor: '#fecdd3' }}>
            <div>
              <strong style={{ fontSize: 15, color: '#9f1239' }}>Interrupção emergencial (Kill Switch)</strong>
              <p style={{ margin: '4px 0 0', fontSize: 12.5, color: '#6c827d' }}>
                Pause compras ou saques Pix instantaneamente em caso de comportamento anômalo.
              </p>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 9 }}>
              <button
                type="button"
                disabled={loading}
                onClick={() => void updateRiskControls({ killSwitchOrders: !(risk?.killSwitchOrders ?? false) })}
                style={{
                  padding: '12px 10px',
                  borderRadius: 14,
                  border: risk?.killSwitchOrders ? '2px solid #be123c' : '1.5px solid #d5e2dd',
                  background: risk?.killSwitchOrders ? '#fff1f2' : '#f8faf9',
                  color: risk?.killSwitchOrders ? '#be123c' : '#0f1f1d',
                  fontSize: 12.5,
                  fontWeight: 750,
                  cursor: 'pointer',
                }}
              >
                {risk?.killSwitchOrders ? '🔴 Compras PAUSADAS' : '🟢 Compras ATIVAS'}
              </button>
              <button
                type="button"
                disabled={loading}
                onClick={() => void updateRiskControls({ killSwitchPayouts: !(risk?.killSwitchPayouts ?? false) })}
                style={{
                  padding: '12px 10px',
                  borderRadius: 14,
                  border: risk?.killSwitchPayouts ? '2px solid #be123c' : '1.5px solid #d5e2dd',
                  background: risk?.killSwitchPayouts ? '#fff1f2' : '#f8faf9',
                  color: risk?.killSwitchPayouts ? '#be123c' : '#0f1f1d',
                  fontSize: 12.5,
                  fontWeight: 750,
                  cursor: 'pointer',
                }}
              >
                {risk?.killSwitchPayouts ? '🔴 Saques PAUSADOS' : '🟢 Saques ATIVOS'}
              </button>
            </div>
          </div>

          {/* Configurable Financial Limits */}
          <div className="surface-card" style={{ display: 'grid', gap: 11 }}>
            <strong style={{ fontSize: 15 }}>Limites financeiros e alçada antifraude</strong>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 9 }}>
              <div>
                <label className="clean-label">Máx. por pedido (R$)</label>
                <input
                  type="number"
                  min={20}
                  value={maxOrderReais}
                  onChange={(e) => setMaxOrderReais(e.target.value)}
                  className="clean-input"
                />
              </div>
              <div>
                <label className="clean-label">Limite diário pagador (R$)</label>
                <input
                  type="number"
                  min={20}
                  value={maxDailyPayerReais}
                  onChange={(e) => setMaxDailyPayerReais(e.target.value)}
                  className="clean-input"
                />
              </div>
            </div>
            <div>
              <label className="clean-label">Alçada de análise manual no resgate (R$)</label>
              <input
                type="number"
                min={20}
                value={manualReviewReais}
                onChange={(e) => setManualReviewReais(e.target.value)}
                className="clean-input"
              />
              <div style={{ fontSize: 11.5, color: '#6c827d', marginTop: 4 }}>
                Resgates iguais ou acima deste valor entram na fila "Em análise" para liberação de administrador.
              </div>
            </div>
            <button
              type="button"
              disabled={loading}
              className="btn-primary"
              onClick={() =>
                void updateRiskControls({
                  maxOrderNetCents: Math.max(2000, Math.round(Number(maxOrderReais || 5000) * 100)),
                  maxDailyPayerNetCents: Math.max(2000, Math.round(Number(maxDailyPayerReais || 10000) * 100)),
                  manualReviewThresholdCents: Math.max(2000, Math.round(Number(manualReviewReais || 1000) * 100)),
                })
              }
            >
              {loading ? 'Salvando...' : 'Salvar limites operacionais'}
            </button>
          </div>

          {/* Antifraud Manual Review Queue */}
          <div className="surface-card" style={{ display: 'grid', gap: 10 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <strong style={{ fontSize: 14.5 }}>Fila de exceções ("Em análise")</strong>
              <span style={{ fontSize: 11.5, color: '#b45309', fontWeight: 700 }}>
                Bloqueios DICT: {data.counts.payoutsByStatus.BLOCKED_CPF_MISMATCH ?? 0}
              </span>
            </div>
            {pendingReviews.length === 0 ? (
              <div style={{ fontSize: 13, color: '#6c827d' }}>Nenhuma operação aguardando liberação manual.</div>
            ) : (
              <div style={{ display: 'grid', gap: 8 }}>
                {pendingReviews.map((item) => (
                  <div
                    key={item.giftCardId}
                    style={{
                      padding: 12,
                      borderRadius: 14,
                      background: '#fffbeb',
                      border: '1px solid #fde68a',
                      display: 'grid',
                      gap: 8,
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <strong style={{ fontSize: 13.5 }}>Cartão {item.giftCardId.slice(0, 8).toUpperCase()}</strong>
                      <strong style={{ color: '#92400e' }}>{formatBrl(item.netAmountCents)}</strong>
                    </div>
                    <div style={{ fontSize: 12, color: '#78350f' }}>{item.reason}</div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                      <button
                        type="button"
                        disabled={busyId === item.giftCardId}
                        onClick={() => void handleReviewDecision(item.giftCardId, 'APPROVED')}
                        className="btn-primary"
                        style={{ padding: '9px 10px', fontSize: 12.5 }}
                      >
                        Liberar resgate
                      </button>
                      <button
                        type="button"
                        disabled={busyId === item.giftCardId}
                        onClick={() => void handleReviewDecision(item.giftCardId, 'BLOCKED')}
                        className="btn-secondary"
                        style={{ padding: '9px 10px', fontSize: 12.5, color: '#be123c', borderColor: '#fecdd3' }}
                      >
                        Bloquear
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}

      {activeTab === 'simulador' && (
        <div className="surface-card" style={{ display: 'grid', gap: 13 }}>
          <div>
            <strong style={{ fontSize: 15.5, color: '#0b2e2a' }}>Simulador financeiro PixCard (Pix)</strong>
            <p style={{ margin: '4px 0 0', fontSize: 12, color: '#6c827d' }}>
              Ajuste os parâmetros da operação Connect para projetar margem por pedido e lucro mensal.
            </p>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 9 }}>
            <div>
              <label className="clean-label">Valor do presente (R$)</label>
              <input
                type="number"
                min={20}
                value={simGiftReais}
                onChange={(e) => setSimGiftReais(Math.max(0, Number(e.target.value)))}
                className="clean-input"
              />
            </div>
            <div>
              <label className="clean-label">Tarifa Connect (R$)</label>
              <input
                type="number"
                step="0.1"
                min={0}
                value={simFeeReais}
                onChange={(e) => setSimFeeReais(Math.max(0, Number(e.target.value)))}
                className="clean-input"
              />
            </div>
            <div>
              <label className="clean-label">Pedidos por mês</label>
              <input
                type="number"
                min={1}
                value={simOrdersMonth}
                onChange={(e) => setSimOrdersMonth(Math.max(0, Number(e.target.value)))}
                className="clean-input"
              />
            </div>
            <div>
              <label className="clean-label">Alíquota sobre tarifa (%)</label>
              <input
                type="number"
                step="0.5"
                min={0}
                value={simTaxPct}
                onChange={(e) => setSimTaxPct(Math.max(0, Number(e.target.value)))}
                className="clean-input"
              />
            </div>
            <div>
              <label className="clean-label">Custo Pix entrada + saída (R$)</label>
              <input
                type="number"
                step="0.1"
                min={0}
                value={Number((simCashInCost + simPixOutCost).toFixed(2))}
                onChange={(e) => {
                  const total = Math.max(0, Number(e.target.value));
                  setSimCashInCost(Number((total / 3).toFixed(2)));
                  setSimPixOutCost(Number(((total * 2) / 3).toFixed(2)));
                }}
                className="clean-input"
              />
            </div>
            <div>
              <label className="clean-label">Custo fixo mensal (R$)</label>
              <input
                type="number"
                min={0}
                value={simFixedMonthly}
                onChange={(e) => setSimFixedMonthly(Math.max(0, Number(e.target.value)))}
                className="clean-input"
              />
            </div>
          </div>

          <div className="summary-list">
            <div className="summary-row" style={{ padding: '10px 14px' }}>
              <span style={{ fontSize: 13, color: '#425955' }}>Total pago pelo cliente</span>
              <strong>{formatReais(sim.clientPays)}</strong>
            </div>
            <div className="summary-row" style={{ padding: '10px 14px' }}>
              <span style={{ fontSize: 13, color: '#425955' }}>Tributos estimados / pedido</span>
              <span>{formatReais(sim.taxPerOrder)}</span>
            </div>
            <div className="summary-row" style={{ padding: '10px 14px' }}>
              <span style={{ fontSize: 13, color: '#425955' }}>Comunicação + Pix / pedido</span>
              <span>{formatReais(simCashInCost + simPixOutCost + simCommsCost)}</span>
            </div>
            <div className="summary-row" style={{ padding: '10px 14px', background: '#f5fbf8' }}>
              <strong style={{ fontSize: 13.5 }}>Margem líquida por pedido</strong>
              <strong style={{ color: sim.marginPerOrder >= 0 ? '#059669' : '#be123c' }}>
                {formatReais(sim.marginPerOrder)}
              </strong>
            </div>
            <div className="summary-row" style={{ padding: '10px 14px' }}>
              <span style={{ fontSize: 13, color: '#425955' }}>Volume mensal transacionado</span>
              <strong>{formatReais(sim.monthlyVolume)}</strong>
            </div>
            <div className="summary-row" style={{ padding: '10px 14px' }}>
              <span style={{ fontSize: 13, color: '#425955' }}>Receita bruta mensal</span>
              <strong>{formatReais(sim.grossRevenue)}</strong>
            </div>
            <div className="summary-row" style={{ padding: '12px 14px', background: '#0b2e2a', color: '#ffffff' }}>
              <strong style={{ fontSize: 14 }}>Resultado mensal estimado</strong>
              <strong style={{ fontSize: 17, color: '#6ee7b7' }}>{formatReais(sim.monthlyNet)}</strong>
            </div>
          </div>
          <div style={{ fontSize: 11, color: '#6c827d', lineHeight: 1.4 }}>
            Simulação ilustrativa (operação 100% Pix). Não inclui perdas por fraude, aquisição de clientes ou assessoria jurídica.
          </div>
        </div>
      )}
    </div>
  );
}
