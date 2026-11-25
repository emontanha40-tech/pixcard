'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import {
  buildIasdAwardMessage,
  DEFAULT_PLATFORM_FEE_CENTS,
  GIFT_CARD_THEMES,
  GIFT_NET_PRESETS_CENTS,
  IASD_AWARD_OCCASIONS,
  IASD_DEPARTMENTS,
  IASD_ROLES,
  type GiftCardThemeId,
} from '@pixcard/core/browser';

export interface HomeWalletSummary {
  custodyCents: number;
  feeRevenueCents: number;
  activeCardsCount: number;
  redeemedCardsCount: number;
  nfseCount: number;
  ledgerBalanced: boolean;
}

interface CreatedOrderView {
  id: string;
  status: string;
  pricing: {
    netAmountCents: number;
    feeCents: number;
    grossAmountCents: number;
  };
  pix: {
    providerTxId: string | null;
    qrCodePayload: string | null;
  };
  paidAt: string | null;
  giftCards: Array<{
    id: string;
    status: string;
    themeId: string;
    personalMessage: string | null;
    scheduledAt: string | null;
    dispatchedAt: string | null;
    expiresAt: string;
    mockUnboxingPath?: string;
    recipientMasked: {
      name: string;
      cpf: string;
      whatsapp: string;
    };
  }>;
}

function formatBrl(cents: number): string {
  return (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function maskCpfInput(raw: string): string {
  const d = raw.replace(/\D/g, '').slice(0, 11);
  if (d.length <= 3) return d;
  if (d.length <= 6) return `${d.slice(0, 3)}.${d.slice(3)}`;
  if (d.length <= 9) return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6)}`;
  return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`;
}

function maskPhoneInput(raw: string): string {
  const d = raw.replace(/\D/g, '').slice(0, 11);
  if (d.length <= 2) return d;
  if (d.length <= 7) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
}

export function BuyGiftCardFlow({
  adapterMode,
  initialSummary,
}: {
  adapterMode: string;
  apiOnline: boolean;
  initialSummary: HomeWalletSummary | null;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [hideValues, setHideValues] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [wizardStep, setWizardStep] = useState<0 | 1 | 2 | 3>(0);

  // Gift mode: standard or IASD Department/Role award
  const [sendMode, setSendMode] = useState<'pessoal' | 'iasd'>('pessoal');
  const [iasdDeptId, setIasdDeptId] = useState<string>('escola_sabatina');
  const [iasdRoleId, setIasdRoleId] = useState<string>('prof_es_adultos');
  const [iasdOccasionId, setIasdOccasionId] = useState<string>('destaque_escola_sabatina');

  const [netAmountCents, setNetAmountCents] = useState<number>(GIFT_NET_PRESETS_CENTS[0]);
  const [customReais, setCustomReais] = useState<string>('');
  const [themeId, setThemeId] = useState<GiftCardThemeId>('aniversario');
  const [personalMessage, setPersonalMessage] = useState<string>('Que seu dia seja especial. Aproveite como preferir.');
  const [recipientName, setRecipientName] = useState<string>('');
  const [recipientCpf, setRecipientCpf] = useState<string>('');
  const [recipientWhatsapp, setRecipientWhatsapp] = useState<string>('');
  const [buyerName, setBuyerName] = useState<string>('');
  const [buyerCpf, setBuyerCpf] = useState<string>('');
  const [buyerWhatsapp, setBuyerWhatsapp] = useState<string>('');
  const [scheduleEnabled, setScheduleEnabled] = useState<boolean>(false);
  const [scheduledAtLocal, setScheduledAtLocal] = useState<string>('');

  const [submitting, setSubmitting] = useState(false);
  const [simulating, setSimulating] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [order, setOrder] = useState<CreatedOrderView | null>(null);
  const [copied, setCopied] = useState(false);

  function activateIasdPreset(deptId: string, roleId: string, occasionId: string) {
    setSendMode('iasd');
    setIasdDeptId(deptId);
    setIasdRoleId(roleId);
    setIasdOccasionId(occasionId);
    setThemeId('bencao');
    setPersonalMessage(
      buildIasdAwardMessage({ departmentId: deptId, roleId, occasionId }),
    );
    setWizardStep(1);
  }

  useEffect(() => {
    const modo = searchParams.get('modo');
    const dept = searchParams.get('depto');
    const cargo = searchParams.get('cargo');
    const temaParam = searchParams.get('tema');
    const novoParam = searchParams.get('novo');

    if (modo === 'iasd') {
      const d = dept && IASD_DEPARTMENTS.some((x) => x.id === dept) ? dept : 'escola_sabatina';
      const r = cargo && IASD_ROLES.some((x) => x.id === cargo) ? cargo : 'lider_depto';
      const occ = d === 'escola_sabatina' ? 'destaque_escola_sabatina' : 'premiacao_lideranca';
      activateIasdPreset(d, r, occ);
      return;
    }

    if (temaParam && GIFT_CARD_THEMES.some((t) => t.id === temaParam)) {
      setThemeId(temaParam as GiftCardThemeId);
    }
    if (novoParam === '1') {
      setWizardStep(1);
    }
  }, [searchParams]);

  const selectedTheme = useMemo(
    () => GIFT_CARD_THEMES.find((t) => t.id === themeId) ?? GIFT_CARD_THEMES[0]!,
    [themeId],
  );

  const feeCents = DEFAULT_PLATFORM_FEE_CENTS;
  const grossAmountCents = netAmountCents + feeCents;
  const money = (cents: number) => (hideValues ? 'R$ ••••' : formatBrl(cents));

  useEffect(() => {
    if (!order) return;
    const gc = order.giftCards[0];
    const shouldPoll =
      order.status === 'PENDING_PAYMENT' ||
      (order.status === 'PAID' && gc && gc.status === 'AVAILABLE' && !gc.dispatchedAt);
    if (!shouldPoll) return;

    const timer = setInterval(async () => {
      try {
        const res = await fetch(`/api/orders/${order.id}`, { cache: 'no-store' });
        if (res.ok) {
          const data = (await res.json()) as { order: CreatedOrderView };
          setOrder(data.order);
        }
      } catch {
        // Ignore transient poll errors
      }
    }, 1500);

    return () => clearInterval(timer);
  }, [order]);

  async function handleCreateOrder(e: React.FormEvent) {
    e.preventDefault();
    setErrorMessage(null);
    setSubmitting(true);
    try {
      const idempotencyKey = `web-${crypto.randomUUID()}`;
      const res = await fetch('/api/orders/b2c', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'idempotency-key': idempotencyKey,
        },
        body: JSON.stringify({
          netAmountCents,
          themeId,
          personalMessage,
          scheduledAt: scheduleEnabled && scheduledAtLocal ? new Date(scheduledAtLocal).toISOString() : null,
          buyer: {
            name: buyerName,
            cpf: buyerCpf,
            whatsapp: buyerWhatsapp,
          },
          recipient: {
            name: recipientName,
            cpf: recipientCpf,
            whatsapp: recipientWhatsapp,
          },
        }),
      });

      const data = (await res.json()) as { order?: CreatedOrderView; message?: string; error?: string };
      if (!res.ok || !data.order) {
        setErrorMessage(data.message ?? data.error ?? 'Não foi possível gerar a cobrança Pix.');
        return;
      }
      setOrder(data.order);
      router.refresh();
    } catch {
      setErrorMessage('Falha de comunicação com o servidor.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSimulateMockPayment() {
    if (!order) return;
    setSimulating(true);
    setErrorMessage(null);
    try {
      const res = await fetch('/api/mock/simulate-payment', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ orderId: order.id }),
      });
      if (!res.ok) {
        setErrorMessage('Falha ao simular liquidação Pix.');
        return;
      }
      const refresh = await fetch(`/api/orders/${order.id}`, { cache: 'no-store' });
      if (refresh.ok) {
        const refreshed = (await refresh.json()) as { order: CreatedOrderView };
        setOrder(refreshed.order);
        router.refresh();
      }
    } finally {
      setSimulating(false);
    }
  }

  // PAYMENT / CONFIRMATION SCREEN
  if (order) {
    const gift = order.giftCards[0];
    const isPaid = order.status === 'PAID';
    return (
      <main>
        <div className="topbar">
          <div className="brand-lockup">
            <span className="brand-mark">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                <rect x="3" y="5" width="18" height="14" rx="2" />
                <path d="M3 10h18" />
              </svg>
            </span>
            <div>
              <div className="brand-name">PixCard</div>
              <div className="brand-tag">{isPaid ? 'Cartão liberado' : 'Pagamento Pix'}</div>
            </div>
          </div>
          <span
            className="badge-matte"
            style={{
              background: isPaid ? '#eef3f0' : '#f4f4f5',
              color: isPaid ? '#1b3b2f' : '#3f3f46',
            }}
          >
            {isPaid ? 'Pago' : 'Aguardando Pix'}
          </span>
        </div>

        <div className="surface-card" style={{ display: 'grid', gap: 14 }}>
          <div className="summary-list">
            <div className="summary-row">
              <span style={{ fontSize: 14, color: '#3f3f46' }}>Valor do presente</span>
              <strong>{formatBrl(order.pricing.netAmountCents)}</strong>
            </div>
            <div className="summary-row">
              <span style={{ fontSize: 14, color: '#3f3f46' }}>Taxa por fora (NFS-e)</span>
              <strong style={{ color: '#3f3f46' }}>{formatBrl(order.pricing.feeCents)}</strong>
            </div>
            <div className="summary-row" style={{ background: '#f8f8f9' }}>
              <strong>Total no Pix</strong>
              <strong style={{ color: '#1b3b2f' }}>{formatBrl(order.pricing.grossAmountCents)}</strong>
            </div>
          </div>

          {!isPaid && order.pix.qrCodePayload && (
            <div style={{ display: 'grid', gap: 10 }}>
              <label className="clean-label" style={{ marginBottom: 0 }}>Pix Copia e Cola</label>
              <input readOnly value={order.pix.qrCodePayload} className="clean-input" style={{ fontSize: 13 }} />
              <button
                type="button"
                className="btn-primary"
                onClick={async () => {
                  await navigator.clipboard?.writeText(order.pix.qrCodePayload ?? '');
                  setCopied(true);
                  setTimeout(() => setCopied(false), 2000);
                }}
              >
                {copied ? 'Código copiado' : 'Copiar código Pix'}
              </button>
              {adapterMode === 'mock' && (
                <button
                  type="button"
                  disabled={simulating}
                  onClick={handleSimulateMockPayment}
                  className="btn-accent"
                >
                  {simulating ? 'Confirmando...' : 'Simular pagamento Pix'}
                </button>
              )}
            </div>
          )}

          {gift && (
            <div className="summary-list">
              <div className="summary-row">
                <div>
                  <div style={{ fontSize: 14.5, fontWeight: 700 }}>{gift.recipientMasked.name}</div>
                  <div style={{ fontSize: 12.5, color: '#71717a', marginTop: 2 }}>
                    CPF {gift.recipientMasked.cpf} • {gift.recipientMasked.whatsapp}
                  </div>
                </div>
              </div>
              <div className="summary-row">
                <span style={{ fontSize: 13.5, color: '#3f3f46' }}>
                  {gift.dispatchedAt
                    ? 'Cartão enviado no WhatsApp do presenteado'
                    : gift.status === 'PAID_SCHEDULED'
                      ? `Agendado para ${new Date(gift.scheduledAt!).toLocaleString('pt-BR')}`
                      : gift.status === 'AVAILABLE'
                        ? 'Enviando cartão no WhatsApp...'
                        : 'O cartão será enviado assim que o Pix confirmar'}
                </span>
              </div>
            </div>
          )}

          {gift?.mockUnboxingPath && isPaid && (
            <Link
              href={gift.mockUnboxingPath}
              className="btn-accent"
              style={{ textAlign: 'center', textDecoration: 'none', display: 'block' }}
            >
              Abrir Cartão Digital →
            </Link>
          )}

          {errorMessage && <div className="error-box">{errorMessage}</div>}

          <button
            type="button"
            className="btn-secondary"
            onClick={() => {
              setOrder(null);
              setWizardStep(0);
            }}
          >
            Voltar ao início
          </button>
        </div>
      </main>
    );
  }

  // WIZARD MODE (3 Steady Steps)
  if (wizardStep > 0) {
    return (
      <main>
        <div className="topbar" style={{ marginBottom: 14 }}>
          <button
            type="button"
            className="icon-btn"
            aria-label="Voltar"
            onClick={() => {
              setErrorMessage(null);
              if (wizardStep === 1) {
                setWizardStep(0);
                router.replace('/');
              } else {
                setWizardStep((s) => (s - 1) as 0 | 1 | 2 | 3);
              }
            }}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
              <path d="m15 18-6-6 6-6" />
            </svg>
          </button>
          <span style={{ fontSize: 14.5, fontWeight: 700 }}>
            {wizardStep === 1 ? 'Passo 1 de 3 • Cartão' : wizardStep === 2 ? 'Passo 2 de 3 • Presenteado' : 'Passo 3 de 3 • Pagamento'}
          </span>
          <span style={{ width: 36 }} />
        </div>

        <div className="step-dots" style={{ marginBottom: 14 }}>
          <div className="step-dot" data-done={wizardStep > 1} data-active={wizardStep === 1} />
          <div className="step-dot" data-done={wizardStep > 2} data-active={wizardStep === 2} />
          <div className="step-dot" data-active={wizardStep === 3} />
        </div>

        {/* Matte Solid Card Preview */}
        <div
          style={{
            borderRadius: 16,
            padding: 18,
            background: selectedTheme.gradient,
            color: '#ffffff',
            marginBottom: 14,
            border: '1px solid #27272a',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12 }}>
            <strong>PixCard</strong>
            <span style={{ color: selectedTheme.accentColor, fontWeight: 600 }}>{selectedTheme.badge}</span>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginTop: 12 }}>
            <div style={{ fontSize: 28, fontWeight: 800 }}>{formatBrl(netAmountCents)}</div>
            <div style={{ fontSize: 12, color: '#d4d4d8' }}>Líquido via Pix</div>
          </div>
          <div style={{ fontSize: 12.5, color: '#e4e4e7', marginTop: 8, lineHeight: 1.4 }}>
            Para <strong>{recipientName.trim() || 'Presenteado'}</strong> — “{personalMessage || selectedTheme.tagline}”
          </div>
        </div>

        <form onSubmit={handleCreateOrder} className="surface-card" style={{ display: 'grid', gap: 14 }}>
          {wizardStep === 1 && (
            <>
              <div className="seg-control">
                <button
                  type="button"
                  className="seg-btn"
                  data-active={sendMode === 'pessoal'}
                  onClick={() => setSendMode('pessoal')}
                >
                  Presente Comum
                </button>
                <button
                  type="button"
                  className="seg-btn"
                  data-active={sendMode === 'iasd'}
                  onClick={() => {
                    setSendMode('iasd');
                    setThemeId('bencao');
                    setPersonalMessage(
                      buildIasdAwardMessage({
                        departmentId: iasdDeptId,
                        roleId: iasdRoleId,
                        occasionId: iasdOccasionId,
                      }),
                    );
                  }}
                >
                  Igreja Adventista
                </button>
              </div>

              {sendMode === 'iasd' && (
                <div style={{ display: 'grid', gap: 10, padding: 12, borderRadius: 12, background: '#f8f8f9', border: '1px solid #e4e4e7' }}>
                  <div>
                    <label className="clean-label">Departamento da IASD</label>
                    <select
                      className="clean-select"
                      value={iasdDeptId}
                      onChange={(e) => {
                        const nextDept = e.target.value;
                        setIasdDeptId(nextDept);
                        setPersonalMessage(
                          buildIasdAwardMessage({
                            departmentId: nextDept,
                            roleId: iasdRoleId,
                            occasionId: iasdOccasionId,
                          }),
                        );
                      }}
                    >
                      {IASD_DEPARTMENTS.map((d) => (
                        <option key={d.id} value={d.id}>{d.name}</option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="clean-label">Cargo / Função (Líderes e Prof. Escola Sabatina)</label>
                    <select
                      className="clean-select"
                      value={iasdRoleId}
                      onChange={(e) => {
                        const nextRole = e.target.value;
                        setIasdRoleId(nextRole);
                        setPersonalMessage(
                          buildIasdAwardMessage({
                            departmentId: iasdDeptId,
                            roleId: nextRole,
                            occasionId: iasdOccasionId,
                          }),
                        );
                      }}
                    >
                      <optgroup label="Escola Sabatina (Professores e Direção)">
                        {IASD_ROLES.filter((r) => r.group === 'escola_sabatina').map((r) => (
                          <option key={r.id} value={r.id}>{r.name}</option>
                        ))}
                      </optgroup>
                      <optgroup label="Líderes de Departamentos e Clubes">
                        {IASD_ROLES.filter((r) => r.group === 'lideranca_depto').map((r) => (
                          <option key={r.id} value={r.id}>{r.name}</option>
                        ))}
                      </optgroup>
                      <optgroup label="Oficiais da Igreja">
                        {IASD_ROLES.filter((r) => r.group === 'oficiais').map((r) => (
                          <option key={r.id} value={r.id}>{r.name}</option>
                        ))}
                      </optgroup>
                      <optgroup label="Equipe e Voluntários">
                        {IASD_ROLES.filter((r) => r.group === 'equipe').map((r) => (
                          <option key={r.id} value={r.id}>{r.name}</option>
                        ))}
                      </optgroup>
                    </select>
                  </div>

                  <div>
                    <label className="clean-label">Motivo da Premiação</label>
                    <select
                      className="clean-select"
                      value={iasdOccasionId}
                      onChange={(e) => {
                        const nextOcc = e.target.value;
                        setIasdOccasionId(nextOcc);
                        setPersonalMessage(
                          buildIasdAwardMessage({
                            departmentId: iasdDeptId,
                            roleId: iasdRoleId,
                            occasionId: nextOcc,
                          }),
                        );
                      }}
                    >
                      {IASD_AWARD_OCCASIONS.map((o) => (
                        <option key={o.id} value={o.id}>{o.label}</option>
                      ))}
                    </select>
                  </div>
                </div>
              )}

              <div>
                <label className="clean-label">Valor líquido do presente</label>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 8 }}>
                  {GIFT_NET_PRESETS_CENTS.map((preset) => {
                    const active = netAmountCents === preset && customReais === '';
                    return (
                      <button
                        key={preset}
                        type="button"
                        className="pill-choice"
                        data-active={active}
                        onClick={() => {
                          setCustomReais('');
                          setNetAmountCents(preset);
                        }}
                      >
                        R$ {preset / 100}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="clean-label">Ou outro valor em reais (R$ 20 a R$ 10.000)</label>
                <input
                  type="number"
                  min={20}
                  max={10000}
                  step={1}
                  placeholder="Ex.: 250"
                  value={customReais}
                  onChange={(e) => {
                    setCustomReais(e.target.value);
                    const parsed = Number.parseInt(e.target.value, 10);
                    if (Number.isInteger(parsed) && parsed >= 20 && parsed <= 10000) {
                      setNetAmountCents(parsed * 100);
                    }
                  }}
                  className="clean-input"
                />
              </div>

              <div>
                <label className="clean-label">Estilo do cartão (tons fechados)</label>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8 }}>
                  {GIFT_CARD_THEMES.map((theme) => {
                    const active = theme.id === themeId;
                    return (
                      <button
                        key={theme.id}
                        type="button"
                        onClick={() => setThemeId(theme.id)}
                        style={{
                          padding: '10px 12px',
                          borderRadius: 10,
                          background: theme.gradient,
                          color: '#ffffff',
                          border: active ? '2px solid #18181b' : '1px solid #3f3f46',
                          textAlign: 'left',
                          cursor: 'pointer',
                        }}
                      >
                        <div style={{ fontSize: 10.5, color: theme.accentColor }}>{theme.badge}</div>
                        <div style={{ fontSize: 13, fontWeight: 700, marginTop: 2 }}>{theme.name}</div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="clean-label">Mensagem no cartão</label>
                <textarea
                  rows={3}
                  maxLength={240}
                  value={personalMessage}
                  onChange={(e) => setPersonalMessage(e.target.value)}
                  className="clean-input"
                  style={{ resize: 'none' }}
                />
              </div>

              <button type="button" className="btn-primary" onClick={() => setWizardStep(2)}>
                Continuar →
              </button>
            </>
          )}

          {wizardStep === 2 && (
            <>
              <div>
                <label className="clean-label">Nome completo de quem recebe</label>
                <input
                  required
                  placeholder="Ex.: Maria Oliveira"
                  value={recipientName}
                  onChange={(e) => setRecipientName(e.target.value)}
                  className="clean-input"
                />
              </div>
              <div>
                <label className="clean-label">CPF do presenteado (trava DICT)</label>
                <input
                  required
                  inputMode="numeric"
                  placeholder="000.000.000-00"
                  value={recipientCpf}
                  onChange={(e) => setRecipientCpf(maskCpfInput(e.target.value))}
                  className="clean-input"
                />
              </div>
              <div>
                <label className="clean-label">WhatsApp do presenteado</label>
                <input
                  required
                  inputMode="tel"
                  placeholder="(11) 98765-4321"
                  value={recipientWhatsapp}
                  onChange={(e) => setRecipientWhatsapp(maskPhoneInput(e.target.value))}
                  className="clean-input"
                />
              </div>
              <label style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 14, color: '#3f3f46', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={scheduleEnabled}
                  onChange={(e) => setScheduleEnabled(e.target.checked)}
                  style={{ width: 18, height: 18 }}
                />
                Agendar envio para data futura
              </label>
              {scheduleEnabled && (
                <input
                  type="datetime-local"
                  required
                  value={scheduledAtLocal}
                  onChange={(e) => setScheduledAtLocal(e.target.value)}
                  className="clean-input"
                />
              )}
              {errorMessage && <div className="error-box">{errorMessage}</div>}
              <button
                type="button"
                className="btn-primary"
                onClick={() => {
                  if (
                    recipientName.trim().length < 3 ||
                    recipientCpf.replace(/\D/g, '').length !== 11 ||
                    recipientWhatsapp.replace(/\D/g, '').length < 10
                  ) {
                    setErrorMessage('Preencha nome, CPF válido e WhatsApp do presenteado.');
                    return;
                  }
                  setErrorMessage(null);
                  setWizardStep(3);
                }}
              >
                Continuar →
              </button>
            </>
          )}

          {wizardStep === 3 && (
            <>
              <div>
                <label className="clean-label">Seu nome completo (comprador / igreja)</label>
                <input
                  required
                  placeholder="Ex.: Eduardo Montanha"
                  value={buyerName}
                  onChange={(e) => setBuyerName(e.target.value)}
                  className="clean-input"
                />
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                <div>
                  <label className="clean-label">Seu CPF</label>
                  <input
                    required
                    inputMode="numeric"
                    placeholder="000.000.000-00"
                    value={buyerCpf}
                    onChange={(e) => setBuyerCpf(maskCpfInput(e.target.value))}
                    className="clean-input"
                  />
                </div>
                <div>
                  <label className="clean-label">Seu WhatsApp</label>
                  <input
                    required
                    inputMode="tel"
                    placeholder="(11) 99999-8888"
                    value={buyerWhatsapp}
                    onChange={(e) => setBuyerWhatsapp(maskPhoneInput(e.target.value))}
                    className="clean-input"
                  />
                </div>
              </div>

              <div className="summary-list">
                <div className="summary-row" style={{ padding: '12px 14px' }}>
                  <span style={{ fontSize: 14, color: '#3f3f46' }}>Presente líquido</span>
                  <strong>{formatBrl(netAmountCents)}</strong>
                </div>
                <div className="summary-row" style={{ padding: '12px 14px' }}>
                  <span style={{ fontSize: 14, color: '#3f3f46' }}>Taxa por fora (NFS-e)</span>
                  <strong style={{ color: '#3f3f46' }}>{formatBrl(feeCents)}</strong>
                </div>
                <div className="summary-row" style={{ padding: '12px 14px', background: '#f8f8f9' }}>
                  <strong>Total no Pix</strong>
                  <strong style={{ color: '#1b3b2f' }}>{formatBrl(grossAmountCents)}</strong>
                </div>
              </div>

              {errorMessage && <div className="error-box">{errorMessage}</div>}

              <button type="submit" disabled={submitting} className="btn-accent">
                {submitting ? 'Gerando Pix...' : `Gerar Pix de ${formatBrl(grossAmountCents)}`}
              </button>
            </>
          )}
        </form>
      </main>
    );
  }

  // HOME — SOBRIO, FOSCO, FIXO NA TELA (ZERO MOVIMENTO, ZERO BRILHO)
  return (
    <main>
      <header className="topbar">
        <div className="brand-lockup">
          <span className="brand-mark">
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
              <rect x="3" y="5" width="18" height="14" rx="2" />
              <path d="M3 10h18" />
            </svg>
          </span>
          <div>
            <div className="brand-name">PixCard</div>
            <div className="brand-tag">Presentes e Premiações via Pix</div>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button type="button" className="icon-btn" aria-label="Atualizar" onClick={() => router.refresh()}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M21 12a9 9 0 1 1-2.64-6.36" />
              <path d="M21 3v6h-6" />
            </svg>
          </button>
          <button
            type="button"
            className="icon-btn"
            aria-label={hideValues ? 'Mostrar valores' : 'Ocultar valores'}
            onClick={() => setHideValues((v) => !v)}
          >
            {hideValues ? (
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94" />
                <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19" />
                <line x1="1" y1="1" x2="23" y2="23" />
              </svg>
            ) : (
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                <circle cx="12" cy="12" r="3" />
              </svg>
            )}
          </button>
        </div>
      </header>

      {/* Solid Matte Closed-Color Primary Card */}
      <section className="solid-hero-card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12, color: '#a1a1aa' }}>
          <span>Saldo em custódia</span>
          <span style={{ color: '#e4e4e7', fontWeight: 600 }}>Trava CPF ativa</span>
        </div>
        <div style={{ fontSize: 32, fontWeight: 800, letterSpacing: '-0.02em', margin: '8px 0 4px', fontVariantNumeric: 'tabular-nums' }}>
          {money(initialSummary?.custodyCents ?? 0)}
        </div>
        <div style={{ fontSize: 13, color: '#d4d4d8', marginBottom: 16 }}>
          {hideValues ? '•• cartões ativos' : `${initialSummary?.activeCardsCount ?? 0} cartões prontos para resgate`}
        </div>
        <div style={{ display: 'flex', gap: 10 }}>
          <button
            type="button"
            className="hero-btn-light"
            onClick={() => {
              setSendMode('pessoal');
              setWizardStep(1);
            }}
          >
            Novo presente
          </button>
          <Link href="/lotes" className="hero-btn-outline">
            Igreja &amp; Lotes
          </Link>
        </div>
      </section>

      {/* Fixed 4-column Value Grid (no horizontal scroll) */}
      <div className="section-header">
        <h2 className="section-title">Envio rápido</h2>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 8 }}>
        {GIFT_NET_PRESETS_CENTS.map((preset) => (
          <button
            key={preset}
            type="button"
            className="pill-choice"
            onClick={() => {
              setSendMode('pessoal');
              setCustomReais('');
              setNetAmountCents(preset);
              setWizardStep(1);
            }}
          >
            R$ {preset / 100}
          </button>
        ))}
      </div>

      {/* Dedicated IASD Section on Home (Fixed Vertical Tiles) */}
      <div className="section-header">
        <h2 className="section-title">Igreja Adventista (IASD)</h2>
        <Link href="/lotes" style={{ fontSize: 13, fontWeight: 700, color: '#1b3b2f', textDecoration: 'none' }}>
          Ver todos os Dptos
        </Link>
      </div>
      <div style={{ display: 'grid', gap: 8 }}>
        <button
          type="button"
          className="action-tile"
          onClick={() => activateIasdPreset('escola_sabatina', 'prof_es_adultos', 'destaque_escola_sabatina')}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <span className="tile-icon">
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9">
                <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
                <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
              </svg>
            </span>
            <div>
              <div style={{ fontSize: 14.5, fontWeight: 700 }}>Premiar Professor da Escola Sabatina</div>
              <div style={{ fontSize: 12.5, color: '#71717a', marginTop: 2 }}>Adultos, Jovens, Adolescentes e Infantil</div>
            </div>
          </div>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#18181b" strokeWidth="2">
            <path d="m9 18 6-6-6-6" />
          </svg>
        </button>

        <button
          type="button"
          className="action-tile"
          onClick={() => activateIasdPreset('ministerio_pessoal', 'lider_depto', 'premiacao_lideranca')}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <span className="tile-icon">
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9">
                <path d="M12 2l3.09 6.26L22 9.27l-5 4.87L18.18 22 12 18.56 5.82 22 7 14.14l-5-4.87 6.91-1.01L12 2z" />
              </svg>
            </span>
            <div>
              <div style={{ fontSize: 14.5, fontWeight: 700 }}>Premiar Líder de Departamento</div>
              <div style={{ fontSize: 12.5, color: '#71717a', marginTop: 2 }}>Todos os 22 departamentos e cargos da IASD</div>
            </div>
          </div>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#18181b" strokeWidth="2">
            <path d="m9 18 6-6-6-6" />
          </svg>
        </button>
      </div>

      {/* Fixed 2-Column Account Summary */}
      <div className="section-header">
        <h2 className="section-title">Resumo</h2>
        <Link href="/painel" style={{ fontSize: 13, fontWeight: 700, color: '#1b3b2f', textDecoration: 'none' }}>
          Gestão
        </Link>
      </div>
      <div className="kpi-grid">
        <Link href="/painel" className="kpi-tile">
          <div className="kpi-label">Receita de taxas</div>
          <div className="kpi-value">{money(initialSummary?.feeRevenueCents ?? 0)}</div>
        </Link>
        <Link href="/painel" className="kpi-tile">
          <div className="kpi-label">NFS-e emitidas</div>
          <div className="kpi-value">{hideValues ? '••' : `${initialSummary?.nfseCount ?? 0} notas`}</div>
        </Link>
      </div>

      {/* Security Info */}
      <div style={{ marginTop: 12 }}>
        <button type="button" className="action-tile" onClick={() => setGuideOpen((v) => !v)}>
          <div>
            <div style={{ fontSize: 14.5, fontWeight: 700 }}>Regras de segurança PixCard</div>
            <div style={{ fontSize: 12.5, color: '#71717a', marginTop: 2 }}>
              Taxa por fora, trava de CPF e estorno em 30 dias
            </div>
          </div>
          <span style={{ fontSize: 14, fontWeight: 700, color: '#3f3f46' }}>{guideOpen ? '−' : '+'}</span>
        </button>
        {guideOpen && (
          <div className="surface-card" style={{ marginTop: 8, display: 'grid', gap: 8, fontSize: 13.5, color: '#3f3f46', lineHeight: 1.5 }}>
            <div><strong style={{ color: '#18181b' }}>• Valor integral:</strong> o presenteado recebe 100% do valor escolhido; a taxa é paga à parte.</div>
            <div><strong style={{ color: '#18181b' }}>• Trava DICT CPF:</strong> o resgate só ocorre para chave Pix vinculada ao CPF do presenteado.</div>
            <div><strong style={{ color: '#18181b' }}>• Garantia 30 dias:</strong> vales não resgatados retornam automaticamente ao comprador.</div>
          </div>
        )}
      </div>
    </main>
  );
}
