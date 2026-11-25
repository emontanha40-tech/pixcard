'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import {
  DEFAULT_PLATFORM_FEE_CENTS,
  GIFT_CARD_THEMES,
  GIFT_NET_PRESETS_CENTS,
  type GiftCardThemeId,
} from '@pixcard/core/browser';
import { buildChurchMessage, CHURCH_DEPARTMENTS, CHURCH_ROLES } from '../lib/church-options';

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
  const [churchMode, setChurchMode] = useState(false);
  const [churchDeptId, setChurchDeptId] = useState('escola_sabatina');
  const [churchRoleId, setChurchRoleId] = useState('prof_es_adultos');

  const [netAmountCents, setNetAmountCents] = useState<number>(GIFT_NET_PRESETS_CENTS[0]);
  const [customReais, setCustomReais] = useState<string>('');
  const [themeId, setThemeId] = useState<GiftCardThemeId>('aniversario');
  const [personalMessage, setPersonalMessage] = useState<string>('Que seu dia seja incrível! Aproveite como quiser.');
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

  useEffect(() => {
    const igrejasParam = searchParams.get('igrejas');
    const temaParam = searchParams.get('tema');
    const novoParam = searchParams.get('novo');
    if (igrejasParam === '1') {
      setChurchMode(true);
      setThemeId('bencao');
      setPersonalMessage(buildChurchMessage('escola_sabatina', 'prof_es_adultos'));
      setWizardStep(1);
      return;
    }
    if (temaParam && GIFT_CARD_THEMES.some((t) => t.id === temaParam)) {
      setChurchMode(false);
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
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3">
                <path d="M12 2 22 12 12 22 2 12 12 2Z" />
              </svg>
            </span>
            <div>
              <div className="brand-name">PixCard</div>
              <div className="brand-tag">{isPaid ? 'Cartão liberado' : 'Pagamento Pix'}</div>
            </div>
          </div>
          <span
            className="badge-soft"
            style={{
              background: isPaid ? '#e6f7f1' : '#fff8e6',
              color: isPaid ? '#065f46' : '#b45309',
            }}
          >
            {isPaid ? 'Pago ✓' : 'Aguardando Pix'}
          </span>
        </div>

        <div className="surface-card" style={{ display: 'grid', gap: 14 }}>
          <div className="summary-list">
            <div className="summary-row">
              <span style={{ fontSize: 14.5, color: '#425955' }}>Valor do presente</span>
              <strong style={{ fontSize: 15.5 }}>{formatBrl(order.pricing.netAmountCents)}</strong>
            </div>
            <div className="summary-row">
              <span style={{ fontSize: 14.5, color: '#425955' }}>Taxa por fora (NFS-e)</span>
              <strong style={{ fontSize: 15, color: '#425955' }}>{formatBrl(order.pricing.feeCents)}</strong>
            </div>
            <div className="summary-row" style={{ background: '#f5fbf8' }}>
              <strong style={{ fontSize: 15.5 }}>Total no Pix</strong>
              <strong style={{ fontSize: 17, color: '#059669' }}>{formatBrl(order.pricing.grossAmountCents)}</strong>
            </div>
          </div>

          {!isPaid && order.pix.qrCodePayload && (
            <div style={{ display: 'grid', gap: 10 }}>
              <label className="clean-label" style={{ marginBottom: 0 }}>Código Pix Copia e Cola</label>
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
                {copied ? 'Código Pix copiado!' : 'Copiar código Pix'}
              </button>
              {adapterMode === 'mock' && (
                <button
                  type="button"
                  disabled={simulating}
                  onClick={handleSimulateMockPayment}
                  className="btn-secondary"
                  style={{ borderColor: '#059669', color: '#065f46' }}
                >
                  {simulating ? 'Confirmando...' : 'Simular pagamento Pix (Demo)'}
                </button>
              )}
            </div>
          )}

          {gift && (
            <div className="summary-list">
              <div className="summary-row">
                <div>
                  <div style={{ fontSize: 14.5, fontWeight: 700 }}>{gift.recipientMasked.name}</div>
                  <div style={{ fontSize: 12.5, color: '#6c827d', marginTop: 2 }}>
                    CPF {gift.recipientMasked.cpf} • {gift.recipientMasked.whatsapp}
                  </div>
                </div>
              </div>
              <div className="summary-row">
                <span style={{ fontSize: 13.5, color: '#425955' }}>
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
              className="btn-primary"
              style={{ textAlign: 'center', textDecoration: 'none', display: 'block' }}
            >
              Abrir Cartão Digital (Unboxing) →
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

  // WIZARD MODE (3 Quick Steps)
  if (wizardStep > 0) {
    return (
      <main>
        <div className="topbar" style={{ marginBottom: 14 }}>
          <button
            type="button"
            className="icon-circle-btn"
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
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <path d="m15 18-6-6 6-6" />
            </svg>
          </button>
          <span style={{ fontSize: 15, fontWeight: 750 }}>
            {wizardStep === 1 ? '1/3 • Valor e tema' : wizardStep === 2 ? '2/3 • Quem recebe' : '3/3 • Finalizar Pix'}
          </span>
          <span style={{ width: 38 }} />
        </div>

        <div className="step-dots" style={{ marginBottom: 16 }}>
          <div className="step-dot" data-done={wizardStep > 1} data-active={wizardStep === 1} />
          <div className="step-dot" data-done={wizardStep > 2} data-active={wizardStep === 2} />
          <div className="step-dot" data-active={wizardStep === 3} />
        </div>

        {/* Live Card Preview */}
        <div
          style={{
            borderRadius: 22,
            padding: 20,
            background: selectedTheme.gradient,
            color: '#ffffff',
            marginBottom: 14,
            boxShadow: '0 12px 26px rgba(11, 46, 42, 0.16)',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12.5 }}>
            <strong>PixCard</strong>
            <span style={{ background: 'rgba(0,0,0,0.22)', padding: '3px 10px', borderRadius: 999 }}>{selectedTheme.badge}</span>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginTop: 14 }}>
            <div style={{ fontSize: 30, fontWeight: 800, letterSpacing: '-0.02em' }}>{formatBrl(netAmountCents)}</div>
            <div style={{ fontSize: 12.5, opacity: 0.92 }}>100% líquido via Pix</div>
          </div>
          <div style={{ fontSize: 13, opacity: 0.94, marginTop: 8, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            Para <strong>{recipientName.trim() || 'Presenteado'}</strong> — “{personalMessage || selectedTheme.tagline}”
          </div>
        </div>

        <form onSubmit={handleCreateOrder} className="surface-card" style={{ display: 'grid', gap: 14 }}>
          {wizardStep === 1 && (
            <>
              <div>
                <label className="clean-label">Quanto o presenteado vai receber</label>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8 }}>
                  {GIFT_NET_PRESETS_CENTS.map((preset) => {
                    const active = netAmountCents === preset && customReais === '';
                    return (
                      <button
                        key={preset}
                        type="button"
                        className="pill-choice"
                        data-active={active}
                        style={{ padding: '10px 4px', fontSize: 13.5 }}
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
                <label className="clean-label">Ou digite outro valor (R$ 20 a R$ 10.000)</label>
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

              {churchMode && (
                <div
                  style={{
                    display: 'grid',
                    gap: 10,
                    padding: 12,
                    borderRadius: 14,
                    background: '#f3f6f5',
                    border: '1px solid #d5e2dd',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <strong style={{ fontSize: 13.5, color: '#0b2e2a' }}>Igrejas — Líderes e convidados</strong>
                    <span
                      style={{
                        fontSize: 9.5,
                        fontWeight: 800,
                        letterSpacing: 0.4,
                        textTransform: 'uppercase',
                        padding: '2px 7px',
                        borderRadius: 999,
                        background: '#059669',
                        color: '#ffffff',
                      }}
                    >
                      Novo
                    </span>
                  </div>
                  <div>
                    <label className="clean-label">Departamento / Área</label>
                    <select
                      className="clean-input"
                      value={churchDeptId}
                      onChange={(e) => {
                        const d = e.target.value;
                        setChurchDeptId(d);
                        setPersonalMessage(buildChurchMessage(d, churchRoleId));
                      }}
                    >
                      {CHURCH_DEPARTMENTS.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="clean-label">Cargo / Função</label>
                    <select
                      className="clean-input"
                      value={churchRoleId}
                      onChange={(e) => {
                        const r = e.target.value;
                        setChurchRoleId(r);
                        setPersonalMessage(buildChurchMessage(churchDeptId, r));
                      }}
                    >
                      <optgroup label="Escola Sabatina (Professores e Direção)">
                        {CHURCH_ROLES.filter((r) => r.group === 'escola_sabatina').map((r) => (
                          <option key={r.id} value={r.id}>
                            {r.name}
                          </option>
                        ))}
                      </optgroup>
                      <optgroup label="Líderes e Oficiais">
                        {CHURCH_ROLES.filter((r) => r.group === 'lideres').map((r) => (
                          <option key={r.id} value={r.id}>
                            {r.name}
                          </option>
                        ))}
                      </optgroup>
                      <optgroup label="Convidados e Pregadores">
                        {CHURCH_ROLES.filter((r) => r.group === 'convidados').map((r) => (
                          <option key={r.id} value={r.id}>
                            {r.name}
                          </option>
                        ))}
                      </optgroup>
                    </select>
                  </div>
                </div>
              )}

              <div>
                <label className="clean-label">Escolha o tema</label>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8 }}>
                  {GIFT_CARD_THEMES.map((theme) => {
                    const active = theme.id === themeId && !churchMode;
                    return (
                      <button
                        key={theme.id}
                        type="button"
                        onClick={() => {
                          setChurchMode(false);
                          setThemeId(theme.id);
                        }}
                        style={{
                          padding: 10,
                          borderRadius: 14,
                          background: theme.gradient,
                          color: '#fff',
                          border: active ? '2.5px solid #0b2e2a' : '2px solid transparent',
                          textAlign: 'left',
                          cursor: 'pointer',
                        }}
                      >
                        <div style={{ fontSize: 10, opacity: 0.9 }}>{theme.badge}</div>
                        <div style={{ fontSize: 12.5, fontWeight: 700, marginTop: 4 }}>{theme.name}</div>
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    onClick={() => {
                      setChurchMode(true);
                      setThemeId('bencao');
                      setPersonalMessage(buildChurchMessage(churchDeptId, churchRoleId));
                    }}
                    style={{
                      padding: 10,
                      borderRadius: 14,
                      background: 'linear-gradient(135deg, #1b3b36 0%, #0f5c4d 100%)',
                      color: '#fff',
                      border: churchMode ? '2.5px solid #0b2e2a' : '2px solid transparent',
                      textAlign: 'left',
                      cursor: 'pointer',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 4 }}>
                      <span style={{ fontSize: 10, opacity: 0.9 }}>Igrejas</span>
                      <span
                        style={{
                          fontSize: 8.5,
                          fontWeight: 800,
                          textTransform: 'uppercase',
                          padding: '1.5px 6px',
                          borderRadius: 999,
                          background: '#ffffff',
                          color: '#0b2e2a',
                        }}
                      >
                        Novo
                      </span>
                    </div>
                    <div style={{ fontSize: 12.5, fontWeight: 700, marginTop: 4 }}>Líderes e convidados</div>
                  </button>
                </div>
              </div>

              <div>
                <label className="clean-label">Mensagem no cartão</label>
                <textarea
                  rows={2}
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
                <label className="clean-label">CPF do presenteado (trava de titularidade)</label>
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
              <label style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 14, color: '#425955', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={scheduleEnabled}
                  onChange={(e) => setScheduleEnabled(e.target.checked)}
                  style={{ width: 18, height: 18 }}
                />
                Agendar envio para uma data futura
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
                <label className="clean-label">Seu nome completo</label>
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
                  <span style={{ fontSize: 14, color: '#425955' }}>Presente líquido</span>
                  <strong>{formatBrl(netAmountCents)}</strong>
                </div>
                <div className="summary-row" style={{ padding: '12px 14px' }}>
                  <span style={{ fontSize: 14, color: '#425955' }}>Taxa por fora (NFS-e)</span>
                  <strong style={{ color: '#425955' }}>{formatBrl(feeCents)}</strong>
                </div>
                <div className="summary-row" style={{ padding: '12px 14px', background: '#f5fbf8' }}>
                  <strong>Total no Pix</strong>
                  <strong style={{ color: '#059669' }}>{formatBrl(grossAmountCents)}</strong>
                </div>
              </div>

              {errorMessage && <div className="error-box">{errorMessage}</div>}

              <button type="submit" disabled={submitting} className="btn-primary">
                {submitting ? 'Gerando Pix...' : `Gerar Pix de ${formatBrl(grossAmountCents)}`}
              </button>
            </>
          )}
        </form>
      </main>
    );
  }

  // HOME — ORIGINAL PIXCARD IDENTITY (Clean, Modern, Practical)
  return (
    <main>
      {/* Own PixCard Brand Topbar */}
      <header className="topbar">
        <div className="brand-lockup">
          <span className="brand-mark">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3">
              <path d="M12 2 22 12 12 22 2 12 12 2Z" />
            </svg>
          </span>
          <div>
            <div className="brand-name">PixCard</div>
            <div className="brand-tag">Presentes digitais via Pix</div>
          </div>
        </div>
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
            {hideValues ? (
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94" />
                <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19" />
                <line x1="1" y1="1" x2="23" y2="23" />
              </svg>
            ) : (
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                <circle cx="12" cy="12" r="3" />
              </svg>
            )}
          </button>
        </div>
      </header>

      {/* Original PixCard Emerald Hero */}
      <section className="hero-card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12.5, opacity: 0.88 }}>
          <span>Saldo em custódia</span>
          <span style={{ background: 'rgba(255,255,255,0.14)', padding: '3px 10px', borderRadius: 999, fontWeight: 700 }}>
            Trava CPF ativa
          </span>
        </div>
        <div style={{ fontSize: 34, fontWeight: 800, letterSpacing: '-0.03em', margin: '8px 0 4px', fontVariantNumeric: 'tabular-nums' }}>
          {money(initialSummary?.custodyCents ?? 0)}
        </div>
        <div style={{ fontSize: 13, opacity: 0.85, marginBottom: 18 }}>
          {hideValues ? '•• cartões ativos' : `${initialSummary?.activeCardsCount ?? 0} cartões prontos para resgate`}
        </div>
        <div style={{ display: 'flex', gap: 10 }}>
          <button type="button" className="hero-btn-light" onClick={() => setWizardStep(1)}>
            <span>Novo presente</span>
            <span>→</span>
          </button>
          <Link href="/lotes" className="hero-btn-ghost">
            Lotes CSV
          </Link>
        </div>
      </section>

      {/* Quick 1-tap Value Picker */}
      <div className="section-header">
        <h2 className="section-title">Enviar em 1 toque</h2>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8 }}>
        {GIFT_NET_PRESETS_CENTS.map((preset) => (
          <button
            key={preset}
            type="button"
            className="pill-choice"
            style={{ padding: '12px 4px', fontSize: 14 }}
            onClick={() => {
              setCustomReais('');
              setNetAmountCents(preset);
              setWizardStep(1);
            }}
          >
            R$ {preset / 100}
          </button>
        ))}
      </div>

      {/* Fixed 2-Column Gift Card Themes Grid (zero horizontal movement) */}
      <div className="section-header">
        <h2 className="section-title">Temas de presente</h2>
        <Link href="/lotes" style={{ fontSize: 13, fontWeight: 700, color: '#059669', textDecoration: 'none' }}>
          Ver todos
        </Link>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 10 }}>
        {GIFT_CARD_THEMES.map((theme) => (
          <button
            key={theme.id}
            type="button"
            onClick={() => {
              setChurchMode(false);
              setThemeId(theme.id);
              setWizardStep(1);
            }}
            style={{
              padding: 14,
              borderRadius: 18,
              background: theme.gradient,
              color: '#ffffff',
              border: 'none',
              textAlign: 'left',
              cursor: 'pointer',
              boxShadow: '0 6px 16px rgba(11, 46, 42, 0.1)',
              minHeight: 96,
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'space-between',
            }}
          >
            <div style={{ fontSize: 10.5, opacity: 0.9 }}>{theme.badge}</div>
            <div>
              <div style={{ fontSize: 14, fontWeight: 800 }}>{theme.name}</div>
              <div style={{ fontSize: 11.5, opacity: 0.88, marginTop: 2 }}>Enviar →</div>
            </div>
          </button>
        ))}

        {/* Seção Igrejas — Líderes e convidados com selo pequeno "Novo" */}
        <button
          type="button"
          onClick={() => {
            setChurchMode(true);
            setThemeId('bencao');
            setPersonalMessage(buildChurchMessage(churchDeptId, churchRoleId));
            setWizardStep(1);
          }}
          style={{
            padding: 14,
            borderRadius: 18,
            background: 'linear-gradient(135deg, #1b3b36 0%, #0f5c4d 100%)',
            color: '#ffffff',
            border: 'none',
            textAlign: 'left',
            cursor: 'pointer',
            boxShadow: '0 6px 16px rgba(11, 46, 42, 0.12)',
            minHeight: 96,
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
            <span style={{ fontSize: 10.5, opacity: 0.92 }}>Seção especial</span>
            <span
              style={{
                fontSize: 8.5,
                fontWeight: 800,
                letterSpacing: 0.4,
                textTransform: 'uppercase',
                padding: '2px 6px',
                borderRadius: 999,
                background: '#ffffff',
                color: '#0b2e2a',
              }}
            >
              Novo
            </span>
          </div>
          <div>
            <div style={{ fontSize: 14, fontWeight: 800 }}>Igrejas</div>
            <div style={{ fontSize: 11.5, opacity: 0.9, marginTop: 2 }}>Líderes e convidados</div>
          </div>
        </button>
      </div>

      {/* Original 2-Column Clean KPI Grid */}
      <div className="section-header">
        <h2 className="section-title">Resumo da conta</h2>
        <Link href="/painel" style={{ fontSize: 13, fontWeight: 700, color: '#059669', textDecoration: 'none' }}>
          Abrir gestão
        </Link>
      </div>
      <div className="kpi-grid">
        <Link href="/painel" className="kpi-tile">
          <span className="kpi-icon" style={{ background: '#e6f7f1', color: '#059669' }}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M12 2v20M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" />
            </svg>
          </span>
          <div className="kpi-label">Receita de taxas</div>
          <div className="kpi-value">{money(initialSummary?.feeRevenueCents ?? 0)}</div>
        </Link>

        <Link href="/painel" className="kpi-tile">
          <span className="kpi-icon" style={{ background: '#edf6ff', color: '#0284c7' }}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
              <path d="M14 2v6h6" />
            </svg>
          </span>
          <div className="kpi-label">NFS-e emitidas</div>
          <div className="kpi-value">{hideValues ? '••' : `${initialSummary?.nfseCount ?? 0} notas`}</div>
        </Link>
      </div>

      {/* Expandable PixCard Protection Guide */}
      <div style={{ marginTop: 14 }}>
        <button type="button" className="action-tile" onClick={() => setGuideOpen((v) => !v)}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <span className="kpi-icon" style={{ background: '#e6f7f1', color: '#059669', flexShrink: 0 }}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
              </svg>
            </span>
            <div>
              <div style={{ fontSize: 15, fontWeight: 750 }}>Segurança PixCard</div>
              <div style={{ fontSize: 12.5, color: '#6c827d', marginTop: 2 }}>
                Taxa por fora, trava DICT CPF e estorno em 30 dias
              </div>
            </div>
          </div>
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="#0f1f1d"
            strokeWidth="2.1"
            strokeLinecap="round"
            strokeLinejoin="round"
            style={{ transform: guideOpen ? 'rotate(90deg)' : 'none', transition: 'transform 0.15s ease', flexShrink: 0 }}
          >
            <path d="m9 18 6-6-6-6" />
          </svg>
        </button>

        {guideOpen && (
          <div className="surface-card" style={{ marginTop: 8, display: 'grid', gap: 8, fontSize: 13.5, color: '#425955', lineHeight: 1.5 }}>
            <div><strong style={{ color: '#0f1f1d' }}>• 100% líquido:</strong> o presenteado recebe exatamente o valor escolhido; a taxa é cobrada à parte.</div>
            <div><strong style={{ color: '#0f1f1d' }}>• Trava DICT CPF:</strong> o saque só é liberado se a chave Pix pertencer ao CPF do presenteado.</div>
            <div><strong style={{ color: '#0f1f1d' }}>• Garantia 30 dias:</strong> vales não resgatados voltam automaticamente para o comprador.</div>
          </div>
        )}
      </div>
    </main>
  );
}
