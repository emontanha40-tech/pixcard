'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import {
  DEFAULT_PLATFORM_FEE_CENTS,
  GIFT_CARD_THEMES,
  GIFT_NET_PRESETS_CENTS,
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
  apiOnline,
  initialSummary,
}: {
  adapterMode: string;
  apiOnline: boolean;
  initialSummary: HomeWalletSummary | null;
}) {
  const router = useRouter();
  const [hideValues, setHideValues] = useState(false);
  const [faqOpen, setFaqOpen] = useState(false);
  const [wizardStep, setWizardStep] = useState<0 | 1 | 2 | 3>(0);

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

  const selectedTheme = useMemo(
    () => GIFT_CARD_THEMES.find((t) => t.id === themeId) ?? GIFT_CARD_THEMES[0]!,
    [themeId],
  );

  const feeCents = DEFAULT_PLATFORM_FEE_CENTS;
  const grossAmountCents = netAmountCents + feeCents;
  const displayMoney = (cents: number) => (hideValues ? 'R$ ••••' : formatBrl(cents));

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

  // ORDER CREATED / PAYMENT SCREEN
  if (order) {
    const gift = order.giftCards[0];
    const isPaid = order.status === 'PAID';
    return (
      <main>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 18 }}>
          <h1 className="brand-greeting">PixCard</h1>
          <span
            className="badge-soft"
            style={{
              background: isPaid ? '#ecfdf5' : '#fffbeb',
              color: isPaid ? '#047857' : '#b45309',
              border: `1px solid ${isPaid ? '#a7f3d0' : '#fde68a'}`,
            }}
          >
            {isPaid ? 'Pago e liberado' : 'Aguardando Pix'}
          </span>
        </div>

        <div className="wallet-card" style={{ marginBottom: 14 }}>
          <div className="wallet-card-header">
            <span>{isPaid ? 'Cartão confirmado' : 'Pagamento Pix'}</span>
            <span className="wallet-card-meta">Taxa por fora</span>
          </div>
          <div className="wallet-card-body">
            <div className="wallet-group">
              <div className="wallet-row">
                <span className="row-label">Valor líquido do presente</span>
                <span className="row-value">{formatBrl(order.pricing.netAmountCents)}</span>
              </div>
              <div className="wallet-row">
                <span className="row-label">Taxa PixCard (NFS-e)</span>
                <span className="row-value" style={{ color: '#4b5563' }}>{formatBrl(order.pricing.feeCents)}</span>
              </div>
              <div className="wallet-row">
                <span className="row-label" style={{ fontWeight: 700 }}>Total no Pix</span>
                <span className="row-value" style={{ color: '#059669' }}>{formatBrl(order.pricing.grossAmountCents)}</span>
              </div>
            </div>

            {!isPaid && order.pix.qrCodePayload && (
              <div style={{ display: 'grid', gap: 10, marginTop: 4 }}>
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
                  {copied ? 'Código Pix copiado!' : 'Copiar código Pix'}
                </button>
                {adapterMode === 'mock' && (
                  <button
                    type="button"
                    disabled={simulating}
                    onClick={handleSimulateMockPayment}
                    className="btn-emerald"
                  >
                    {simulating ? 'Confirmando Pix...' : 'Simular pagamento Pix (Demo)'}
                  </button>
                )}
              </div>
            )}

            {gift && (
              <div className="wallet-group" style={{ marginTop: 4 }}>
                <div className="wallet-row">
                  <div>
                    <div className="row-label">Status do envio</div>
                    <div className="row-sublabel">
                      {gift.dispatchedAt
                        ? 'Enviado no WhatsApp do presenteado'
                        : gift.status === 'PAID_SCHEDULED'
                          ? `Agendado para ${new Date(gift.scheduledAt!).toLocaleString('pt-BR')}`
                          : gift.status === 'AVAILABLE'
                            ? 'Processando envio...'
                            : 'Libera assim que o Pix cair'}
                    </div>
                  </div>
                </div>
                <div className="wallet-row">
                  <div>
                    <div className="row-label">{gift.recipientMasked.name}</div>
                    <div className="row-sublabel">
                      CPF {gift.recipientMasked.cpf} • {gift.recipientMasked.whatsapp}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {gift?.mockUnboxingPath && isPaid && (
              <Link
                href={gift.mockUnboxingPath}
                className="btn-emerald"
                style={{ textAlign: 'center', textDecoration: 'none', display: 'block', marginTop: 4 }}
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
              Voltar para a tela inicial
            </button>
          </div>
        </div>
      </main>
    );
  }

  // WIZARD MODE (Steps 1 -> 2 -> 3)
  if (wizardStep > 0) {
    return (
      <main>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
          <button
            type="button"
            className="icon-circle-btn"
            aria-label="Voltar"
            onClick={() => {
              setErrorMessage(null);
              setWizardStep((s) => (s > 0 ? ((s - 1) as 0 | 1 | 2 | 3) : 0));
            }}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <path d="m15 18-6-6 6-6" />
            </svg>
          </button>
          <span style={{ fontSize: 15, fontWeight: 700, color: '#111827' }}>
            {wizardStep === 1 ? 'Passo 1 de 3 • Presente' : wizardStep === 2 ? 'Passo 2 de 3 • Quem recebe' : 'Passo 3 de 3 • Seus dados'}
          </span>
          <span style={{ width: 38 }} />
        </div>

        <div className="step-dots" style={{ marginBottom: 16 }}>
          <div className="step-dot" data-done={wizardStep > 1} data-active={wizardStep === 1} />
          <div className="step-dot" data-done={wizardStep > 2} data-active={wizardStep === 2} />
          <div className="step-dot" data-active={wizardStep === 3} />
        </div>

        {/* Compact Live Gift Card Preview */}
        <div
          style={{
            borderRadius: 20,
            padding: 18,
            background: selectedTheme.gradient,
            color: '#ffffff',
            marginBottom: 14,
            boxShadow: '0 10px 24px rgba(17, 24, 39, 0.14)',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12 }}>
            <strong style={{ letterSpacing: 0.4 }}>PixCard</strong>
            <span style={{ background: 'rgba(0,0,0,0.22)', padding: '3px 10px', borderRadius: 999 }}>{selectedTheme.badge}</span>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginTop: 12 }}>
            <div style={{ fontSize: 28, fontWeight: 800, letterSpacing: '-0.02em' }}>{formatBrl(netAmountCents)}</div>
            <div style={{ fontSize: 12, opacity: 0.92 }}>Para {recipientName.trim() || 'Presenteado'}</div>
          </div>
          <div style={{ fontSize: 13, opacity: 0.92, marginTop: 6, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            “{personalMessage || selectedTheme.tagline}”
          </div>
        </div>

        <form onSubmit={handleCreateOrder} className="wallet-card">
          <div className="wallet-card-header">
            <span>
              {wizardStep === 1 ? 'Valor e tema' : wizardStep === 2 ? 'Dados do presenteado' : 'Resumo e comprador'}
            </span>
            <span className="wallet-card-meta">Total {formatBrl(grossAmountCents)}</span>
          </div>

          <div className="wallet-card-body" style={{ padding: 18, gap: 14 }}>
            {wizardStep === 1 && (
              <>
                <div>
                  <label className="clean-label">Quanto o presenteado vai receber</label>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 8 }}>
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
                          {formatBrl(preset)}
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
                  <label className="clean-label">Escolha a arte do cartão</label>
                  <div style={{ display: 'flex', gap: 8, overflowX: 'auto', paddingBottom: 4 }}>
                    {GIFT_CARD_THEMES.map((theme) => {
                      const active = theme.id === themeId;
                      return (
                        <button
                          key={theme.id}
                          type="button"
                          onClick={() => setThemeId(theme.id)}
                          style={{
                            flex: '0 0 116px',
                            padding: 10,
                            borderRadius: 14,
                            background: theme.gradient,
                            color: '#fff',
                            border: active ? '2.5px solid #111827' : '2px solid transparent',
                            textAlign: 'left',
                            cursor: 'pointer',
                          }}
                        >
                          <div style={{ fontSize: 10, opacity: 0.9 }}>{theme.badge}</div>
                          <div style={{ fontSize: 12.5, fontWeight: 700, marginTop: 4 }}>{theme.name}</div>
                        </button>
                      );
                    })}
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
                  <label className="clean-label">Nome completo de quem vai receber</label>
                  <input
                    required
                    placeholder="Ex.: Maria Oliveira"
                    value={recipientName}
                    onChange={(e) => setRecipientName(e.target.value)}
                    className="clean-input"
                  />
                </div>
                <div>
                  <label className="clean-label">CPF do presenteado (proteção DICT)</label>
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
                <label style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 14, color: '#374151', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={scheduleEnabled}
                    onChange={(e) => setScheduleEnabled(e.target.checked)}
                    style={{ width: 18, height: 18 }}
                  />
                  Agendar envio para uma data especial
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
                    if (recipientName.trim().length < 3 || recipientCpf.replace(/\D/g, '').length !== 11 || recipientWhatsapp.replace(/\D/g, '').length < 10) {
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
                  <label className="clean-label">Seu nome completo (comprador)</label>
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

                <div className="wallet-group">
                  <div className="wallet-row" style={{ padding: '12px 14px' }}>
                    <span className="row-label" style={{ fontSize: 14 }}>Valor do presente</span>
                    <span className="row-value" style={{ fontSize: 14.5 }}>{formatBrl(netAmountCents)}</span>
                  </div>
                  <div className="wallet-row" style={{ padding: '12px 14px' }}>
                    <span className="row-label" style={{ fontSize: 14 }}>Taxa por fora (NFS-e)</span>
                    <span className="row-value" style={{ fontSize: 14.5, color: '#4b5563' }}>{formatBrl(feeCents)}</span>
                  </div>
                  <div className="wallet-row" style={{ padding: '12px 14px', background: '#f9fafb' }}>
                    <span className="row-label" style={{ fontSize: 15, fontWeight: 700 }}>Total no Pix</span>
                    <span className="row-value" style={{ fontSize: 16, color: '#059669' }}>{formatBrl(grossAmountCents)}</span>
                  </div>
                </div>

                {errorMessage && <div className="error-box">{errorMessage}</div>}

                <button type="submit" disabled={submitting} className="btn-emerald">
                  {submitting ? 'Gerando cobrança Pix...' : `Gerar Pix de ${formatBrl(grossAmountCents)}`}
                </button>
              </>
            )}
          </div>
        </form>
      </main>
    );
  }

  // HOME DASHBOARD (Reference Clean Fintech Wallet Style)
  return (
    <main>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <h1 className="brand-greeting">Olá, PixCard</h1>
        {adapterMode === 'mock' && (
          <span className="badge-soft" style={{ background: '#ffffff', color: '#4b5563', border: '1px solid #e6e8ee' }}>
            Modo Demo
          </span>
        )}
      </div>

      {/* Section: Enviar Presente */}
      <div className="section-header">
        <h2 className="section-title">Carteiras</h2>
        <div style={{ display: 'flex', gap: 8 }}>
          <button
            type="button"
            className="icon-circle-btn"
            aria-label="Atualizar saldos"
            title="Atualizar"
            onClick={() => router.refresh()}
          >
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M21 12a9 9 0 1 1-2.64-6.36" />
              <path d="M21 3v6h-6" />
            </svg>
          </button>
          <button
            type="button"
            className="icon-circle-btn"
            aria-label={hideValues ? 'Mostrar valores' : 'Ocultar valores'}
            title={hideValues ? 'Mostrar valores' : 'Ocultar valores'}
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
      </div>

      {/* Card 1: Quick Gift Card Action (Voucher style from reference) */}
      <section className="wallet-card" style={{ marginBottom: 14 }}>
        <div
          className="wallet-card-header"
          onClick={() => setWizardStep(1)}
          style={{ cursor: 'pointer' }}
        >
          <span>Presente Pix</span>
          <span className="wallet-card-meta">
            <span>•••• •••• PIX</span>
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
              <path d="m9 18 6-6-6-6" />
            </svg>
          </span>
        </div>
        <div className="wallet-card-body">
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8 }}>
            {GIFT_NET_PRESETS_CENTS.map((preset) => {
              const active = netAmountCents === preset && customReais === '';
              return (
                <button
                  key={preset}
                  type="button"
                  className="pill-choice"
                  data-active={active}
                  style={{ padding: '10px 6px', fontSize: 13.5 }}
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
          <button type="button" className="btn-primary" onClick={() => setWizardStep(1)}>
            Enviar PixCard de {formatBrl(netAmountCents)} →
          </button>
        </div>
      </section>

      {/* Card 2: Wallet / Balances Card (Crédito style from reference) */}
      <section className="wallet-card" style={{ marginBottom: 14 }}>
        <Link href="/painel" className="wallet-card-header" style={{ textDecoration: 'none' }}>
          <span>Saldos &amp; Operação</span>
          <span className="wallet-card-meta">
            <span>{apiOnline ? '•••• •••• ATIVO' : 'OFFLINE'}</span>
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
              <path d="m9 18 6-6-6-6" />
            </svg>
          </span>
        </Link>
        <div className="wallet-card-body">
          <div className="wallet-group">
            <Link href="/painel" className="wallet-row">
              <div className="wallet-row-left">
                <span className="row-icon" style={{ background: '#ecfdf5', color: '#059669' }}>
                  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <rect x="2" y="5" width="20" height="14" rx="3" />
                    <path d="M2 10h20" />
                  </svg>
                </span>
                <span className="row-label">Em custódia</span>
              </div>
              <span className="row-value">{displayMoney(initialSummary?.custodyCents ?? 0)}</span>
            </Link>

            <Link href="/painel" className="wallet-row">
              <div className="wallet-row-left">
                <span className="row-icon" style={{ background: '#111827', color: '#ffffff' }}>
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="12" cy="12" r="9" />
                    <path d="M12 7v10M8.5 10.5 12 7l3.5 3.5" />
                  </svg>
                </span>
                <span className="row-label">Receita de taxas</span>
              </div>
              <span className="row-value">{displayMoney(initialSummary?.feeRevenueCents ?? 0)}</span>
            </Link>

            <Link href="/painel" className="wallet-row">
              <div className="wallet-row-left">
                <span className="row-icon" style={{ background: '#f5f3ff', color: '#7c3aed' }}>
                  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M20 12V8H6a2 2 0 0 1 0-4h12v4" />
                    <path d="M4 6v12a2 2 0 0 0 2 2h14v-4" />
                    <circle cx="18" cy="12" r="1.5" />
                  </svg>
                </span>
                <span className="row-label">Cartões ativos</span>
              </div>
              <span className="row-value">
                {hideValues ? '••' : `${initialSummary?.activeCardsCount ?? 0} un.`}
              </span>
            </Link>
          </div>
        </div>
      </section>

      {/* Pill Shortcut: Empresas & Igrejas (like "Meus Cartões >") */}
      <Link href="/lotes" className="action-tile" style={{ marginBottom: 22 }}>
        <div className="wallet-row-left">
          <span className="row-icon" style={{ background: '#f3f4f6', color: '#111827' }}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
              <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
              <circle cx="9" cy="7" r="4" />
              <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
              <path d="M16 3.13a4 4 0 0 1 0 7.75" />
            </svg>
          </span>
          <div>
            <div style={{ fontSize: 16, fontWeight: 700 }}>Envios em Lote (Empresas e Igrejas)</div>
            <div style={{ fontSize: 12.5, color: '#6b7280', marginTop: 2 }}>Vários cartões em um único Pix</div>
          </div>
        </div>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#111827" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
          <path d="m9 18 6-6-6-6" />
        </svg>
      </Link>

      {/* Section: Outras opções (like "Tem alguma dúvida? >") */}
      <div className="section-header" style={{ marginTop: 4 }}>
        <h2 className="section-title">Outras opções</h2>
      </div>

      <button type="button" className="action-tile" onClick={() => setFaqOpen((v) => !v)}>
        <div className="wallet-row-left" style={{ alignItems: 'flex-start' }}>
          <span className="row-icon" style={{ background: '#fffbeb', color: '#d97706', marginTop: 2 }}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M9 18h6" />
              <path d="M10 22h4" />
              <path d="M12 2a7 7 0 0 0-4 12.74V16h8v-1.26A7 7 0 0 0 12 2Z" />
            </svg>
          </span>
          <div>
            <div style={{ fontSize: 15.5, fontWeight: 700 }}>Como funciona o PixCard?</div>
            <div style={{ fontSize: 13.5, color: '#6b7280', marginTop: 4, lineHeight: 1.45 }}>
              Veja como funciona a taxa por fora, trava de CPF e estorno em 30 dias.
            </div>
          </div>
        </div>
        <svg
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="#111827"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
          style={{ transform: faqOpen ? 'rotate(90deg)' : 'none', transition: 'transform 0.15s ease', flexShrink: 0 }}
        >
          <path d="m9 18 6-6-6-6" />
        </svg>
      </button>

      {faqOpen && (
        <div className="wallet-card" style={{ marginTop: 10 }}>
          <div className="wallet-card-body" style={{ padding: 16, fontSize: 13.5, color: '#4b5563', lineHeight: 1.55 }}>
            <div><strong style={{ color: '#111827' }}>• 100% líquido:</strong> quem recebe saca o valor exato escolhido; a taxa é cobrada à parte.</div>
            <div><strong style={{ color: '#111827' }}>• Trava DICT CPF:</strong> o Pix de saída só é liberado para uma chave cadastrada no CPF do presenteado.</div>
            <div><strong style={{ color: '#111827' }}>• Garantia de 30 dias:</strong> se o cartão não for resgatado em 30 dias, o valor volta automaticamente para você.</div>
          </div>
        </div>
      )}
    </main>
  );
}
