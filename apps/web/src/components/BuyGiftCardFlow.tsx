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

  // Support deep-link from Shop tab (?tema=aniversario&novo=1)
  useEffect(() => {
    const temaParam = searchParams.get('tema');
    const novoParam = searchParams.get('novo');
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
              <div className="wallet-row" style={{ cursor: 'default' }}>
                <span className="row-label">Presente líquido</span>
                <span className="row-value">{formatBrl(order.pricing.netAmountCents)}</span>
              </div>
              <div className="wallet-row" style={{ cursor: 'default' }}>
                <span className="row-label">Taxa PixCard (NFS-e)</span>
                <span className="row-value" style={{ color: '#4b5563' }}>{formatBrl(order.pricing.feeCents)}</span>
              </div>
              <div className="wallet-row" style={{ cursor: 'default' }}>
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
                    {simulating ? 'Confirmando Pix...' : 'Simular pagamento Pix'}
                  </button>
                )}
              </div>
            )}

            {gift && (
              <div className="wallet-group" style={{ marginTop: 4 }}>
                <div className="wallet-row" style={{ cursor: 'default' }}>
                  <div>
                    <div className="row-label">Envio no WhatsApp</div>
                    <div className="row-sublabel">
                      {gift.dispatchedAt
                        ? 'Cartão entregue no WhatsApp do presenteado'
                        : gift.status === 'PAID_SCHEDULED'
                          ? `Agendado para ${new Date(gift.scheduledAt!).toLocaleString('pt-BR')}`
                          : gift.status === 'AVAILABLE'
                            ? 'Processando envio...'
                            : 'Libera assim que o Pix cair'}
                    </div>
                  </div>
                </div>
                <div className="wallet-row" style={{ cursor: 'default' }}>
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

  // WIZARD MODE (Swile-clean 3-step quick send)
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
          <span style={{ fontSize: 15, fontWeight: 700, color: '#121418' }}>
            {wizardStep === 1 ? '1 de 3 • Valor e arte' : wizardStep === 2 ? '2 de 3 • Presenteado' : '3 de 3 • Finalizar Pix'}
          </span>
          <span style={{ width: 38 }} />
        </div>

        <div className="step-dots" style={{ marginBottom: 16 }}>
          <div className="step-dot" data-done={wizardStep > 1} data-active={wizardStep === 1} />
          <div className="step-dot" data-done={wizardStep > 2} data-active={wizardStep === 2} />
          <div className="step-dot" data-active={wizardStep === 3} />
        </div>

        {/* Swile-inspired Physical-feel Digital Card Preview */}
        <div
          style={{
            borderRadius: 22,
            padding: 20,
            background: selectedTheme.gradient,
            color: '#ffffff',
            marginBottom: 14,
            boxShadow: '0 12px 28px rgba(18, 20, 24, 0.14)',
            position: 'relative',
            overflow: 'hidden',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12.5 }}>
            <strong style={{ letterSpacing: 0.4 }}>PixCard</strong>
            <span style={{ background: 'rgba(0,0,0,0.22)', padding: '3px 10px', borderRadius: 999 }}>{selectedTheme.badge}</span>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginTop: 14 }}>
            <div style={{ fontSize: 30, fontWeight: 800, letterSpacing: '-0.02em' }}>{formatBrl(netAmountCents)}</div>
            <div style={{ fontSize: 12.5, opacity: 0.92 }}>•••• PIX</div>
          </div>
          <div style={{ fontSize: 13, opacity: 0.94, marginTop: 8, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            Para <strong>{recipientName.trim() || 'Presenteado'}</strong> — “{personalMessage || selectedTheme.tagline}”
          </div>
        </div>

        <form onSubmit={handleCreateOrder} className="wallet-card">
          <div className="wallet-card-header">
            <span>
              {wizardStep === 1 ? 'Personalize seu cartão' : wizardStep === 2 ? 'Quem vai receber' : 'Seus dados'}
            </span>
            <span className="wallet-card-meta">Pix {formatBrl(grossAmountCents)}</span>
          </div>

          <div className="wallet-card-body" style={{ padding: 18, gap: 14 }}>
            {wizardStep === 1 && (
              <>
                <div>
                  <label className="clean-label">Valor líquido do presente</label>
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
                  <label className="clean-label">Tema do cartão</label>
                  <div style={{ display: 'flex', gap: 8, overflowX: 'auto', paddingBottom: 4 }}>
                    {GIFT_CARD_THEMES.map((theme) => {
                      const active = theme.id === themeId;
                      return (
                        <button
                          key={theme.id}
                          type="button"
                          onClick={() => setThemeId(theme.id)}
                          style={{
                            flex: '0 0 112px',
                            padding: 10,
                            borderRadius: 14,
                            background: theme.gradient,
                            color: '#fff',
                            border: active ? '2.5px solid #121418' : '2px solid transparent',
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
                  <label className="clean-label">Mensagem especial</label>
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
                  <label className="clean-label">CPF do presenteado (trava de segurança)</label>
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

                <div className="wallet-group">
                  <div className="wallet-row" style={{ padding: '12px 14px', cursor: 'default' }}>
                    <span className="row-label" style={{ fontSize: 14 }}>Presente líquido</span>
                    <span className="row-value" style={{ fontSize: 14.5 }}>{formatBrl(netAmountCents)}</span>
                  </div>
                  <div className="wallet-row" style={{ padding: '12px 14px', cursor: 'default' }}>
                    <span className="row-label" style={{ fontSize: 14 }}>Taxa por fora (NFS-e)</span>
                    <span className="row-value" style={{ fontSize: 14.5, color: '#4b5563' }}>{formatBrl(feeCents)}</span>
                  </div>
                  <div className="wallet-row" style={{ padding: '12px 14px', background: '#f9fafb', cursor: 'default' }}>
                    <span className="row-label" style={{ fontSize: 15, fontWeight: 700 }}>Total no Pix</span>
                    <span className="row-value" style={{ fontSize: 16, color: '#059669' }}>{formatBrl(grossAmountCents)}</span>
                  </div>
                </div>

                {errorMessage && <div className="error-box">{errorMessage}</div>}

                <button type="submit" disabled={submitting} className="btn-emerald">
                  {submitting ? 'Gerando Pix...' : `Gerar Pix de ${formatBrl(grossAmountCents)}`}
                </button>
              </>
            )}
          </div>
        </form>
      </main>
    );
  }

  // HOME DASHBOARD — 100% SWILE INSPIRED
  return (
    <main>
      <h1 className="brand-greeting">Olá, Eduardo</h1>

      {/* Section: Carteiras (exact Swile layout) */}
      <div className="section-header">
        <h2 className="section-title">Carteiras</h2>
        <div style={{ display: 'flex', gap: 8 }}>
          <button
            type="button"
            className="icon-circle-btn"
            aria-label="Atualizar saldos"
            onClick={() => router.refresh()}
          >
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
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
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94" />
                <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19" />
                <line x1="1" y1="1" x2="23" y2="23" />
              </svg>
            ) : (
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                <circle cx="12" cy="12" r="3" />
              </svg>
            )}
          </button>
        </div>
      </div>

      {/* Wallet Card 1: Voucher PixCard (exact Swile Voucher card!) */}
      <section className="wallet-card" style={{ marginBottom: 14 }}>
        <div
          className="wallet-card-header"
          onClick={() => setWizardStep(1)}
          style={{ cursor: 'pointer' }}
        >
          <span>Voucher PixCard</span>
          <span className="wallet-card-meta">
            <span>•••• •••• •••• 0091</span>
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round">
              <path d="m9 18 6-6-6-6" />
            </svg>
          </span>
        </div>
        <div className="wallet-card-body">
          <div className="wallet-group">
            <button type="button" className="wallet-row" onClick={() => setWizardStep(1)}>
              <div className="wallet-row-left">
                <span className="row-icon" style={{ background: '#e7f8f0', color: '#10b981' }}>
                  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M20 12v10H4V12" />
                    <path d="M2 7h20v5H2z" />
                    <path d="M12 22V7" />
                    <path d="M12 7H7.5a2.5 2.5 0 0 1 0-5C11 2 12 7 12 7z" />
                    <path d="M12 7h4.5a2.5 2.5 0 0 0 0-5C13 2 12 7 12 7z" />
                  </svg>
                </span>
                <div>
                  <div className="row-label">Vale-Presente Pix</div>
                  <div className="row-sublabel">Toque para enviar agora</div>
                </div>
              </div>
              <span className="row-value">{displayMoney(initialSummary?.custodyCents ?? 0)}</span>
            </button>
          </div>
        </div>
      </section>

      {/* Wallet Card 2: Operação & Benefícios (exact Swile Crédito 3-row card!) */}
      <section className="wallet-card" style={{ marginBottom: 14 }}>
        <Link href="/painel" className="wallet-card-header" style={{ textDecoration: 'none' }}>
          <span>Carteira PixCard</span>
          <span className="wallet-card-meta">
            <span>•••• •••• •••• 0928</span>
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round">
              <path d="m9 18 6-6-6-6" />
            </svg>
          </span>
        </Link>
        <div className="wallet-card-body">
          <div className="wallet-group">
            <Link href="/painel" className="wallet-row">
              <div className="wallet-row-left">
                <span className="row-icon" style={{ background: '#effce8', color: '#4d7c0f' }}>
                  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <rect x="2" y="5" width="20" height="14" rx="3" />
                    <path d="M2 10h20" />
                  </svg>
                </span>
                <span className="row-label">Cartões Ativos</span>
              </div>
              <span className="row-value">
                {hideValues ? '••' : `${initialSummary?.activeCardsCount ?? 0} un.`}
              </span>
            </Link>

            <Link href="/painel" className="wallet-row">
              <div className="wallet-row-left">
                <span className="row-icon" style={{ background: '#111317', color: '#ffffff' }}>
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="12" cy="12" r="9" />
                    <path d="M12 3v18M3 12h18" />
                  </svg>
                </span>
                <span className="row-label">Receita de Taxas</span>
              </div>
              <span className="row-value">{displayMoney(initialSummary?.feeRevenueCents ?? 0)}</span>
            </Link>

            <Link href="/painel" className="wallet-row">
              <div className="wallet-row-left">
                <span className="row-icon" style={{ background: '#f2edff', color: '#7c3aed' }}>
                  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M20 12V8H6a2 2 0 0 1 0-4h12v4" />
                    <path d="M4 6v12a2 2 0 0 0 2 2h14v-4" />
                    <circle cx="18" cy="12" r="1.5" />
                  </svg>
                </span>
                <span className="row-label">Saldo Livre</span>
              </div>
              <span className="row-value">{displayMoney(initialSummary?.custodyCents ?? 0)}</span>
            </Link>
          </div>
        </div>
      </section>

      {/* Pill Button: Enviar PixCard (exact Swile "Meus Cartões >" pill!) */}
      <button type="button" className="action-tile" onClick={() => setWizardStep(1)} style={{ marginBottom: 10 }}>
        <div className="wallet-row-left">
          <span className="row-icon" style={{ background: '#f2f4f7', color: '#121418' }}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
              <rect x="2" y="5" width="20" height="14" rx="3" />
              <path d="M2 10h20" />
            </svg>
          </span>
          <span style={{ fontSize: 16.5, fontWeight: 700, letterSpacing: '-0.01em' }}>Enviar PixCard</span>
        </div>
        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="#121418" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
          <path d="m9 18 6-6-6-6" />
        </svg>
      </button>

      {/* Section: Outras opções (exact Swile FAQ card!) */}
      <div className="section-header" style={{ marginTop: 22 }}>
        <h2 className="section-title">Outras opções</h2>
      </div>

      <button type="button" className="action-tile" onClick={() => setFaqOpen((v) => !v)}>
        <div className="wallet-row-left" style={{ alignItems: 'center' }}>
          <span className="row-icon" style={{ background: '#fff8e6', color: '#d97706', width: 40, height: 40 }}>
            <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
              <path d="M9 18h6" />
              <path d="M10 22h4" />
              <path d="M12 2a7 7 0 0 0-4 12.74V16h8v-1.26A7 7 0 0 0 12 2Z" />
            </svg>
          </span>
          <div>
            <div style={{ fontSize: 16, fontWeight: 700 }}>Tem alguma dúvida?</div>
            <div style={{ fontSize: 13.5, color: '#6b7280', marginTop: 4, lineHeight: 1.45 }}>
              Veja como funciona a taxa por fora, trava de CPF e estorno em 30 dias!
            </div>
          </div>
        </div>
        <svg
          width="19"
          height="19"
          viewBox="0 0 24 24"
          fill="none"
          stroke="#121418"
          strokeWidth="2.1"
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
            <div><strong style={{ color: '#121418' }}>• Valor 100% líquido:</strong> quem recebe saca exatamente o valor do presente; a taxa é cobrada por fora.</div>
            <div><strong style={{ color: '#121418' }}>• Trava DICT CPF:</strong> o Pix só cai se a chave pertencer ao mesmo CPF cadastrado.</div>
            <div><strong style={{ color: '#121418' }}>• Garantia de 30 dias:</strong> vales não resgatados são estornados automaticamente ao comprador.</div>
          </div>
        </div>
      )}
    </main>
  );
}
