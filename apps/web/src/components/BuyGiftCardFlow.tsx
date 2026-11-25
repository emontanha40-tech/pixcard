'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  DEFAULT_PLATFORM_FEE_CENTS,
  GIFT_CARD_THEMES,
  GIFT_NET_PRESETS_CENTS,
  type GiftCardThemeId,
} from '@pixcard/core/browser';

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

export function BuyGiftCardFlow({ adapterMode }: { adapterMode: string }) {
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
      }
    } finally {
      setSimulating(false);
    }
  }

  const inputStyle: React.CSSProperties = {
    width: '100%',
    padding: '11px 14px',
    borderRadius: 10,
    border: '1px solid rgba(148, 163, 184, 0.28)',
    background: 'rgba(15, 23, 42, 0.75)',
    color: '#f8fafc',
    fontSize: 15,
    boxSizing: 'border-box',
  };

  const labelStyle: React.CSSProperties = {
    display: 'block',
    fontSize: 13,
    color: '#cbd5e1',
    marginBottom: 6,
    fontWeight: 500,
  };

  if (order) {
    const gift = order.giftCards[0];
    return (
      <section
        style={{
          background: 'rgba(15, 23, 42, 0.78)',
          border: '1px solid rgba(148, 163, 184, 0.22)',
          borderRadius: 20,
          padding: 28,
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12, alignItems: 'center' }}>
          <div>
            <div style={{ fontSize: 12, color: '#94a3b8', textTransform: 'uppercase' }}>Pedido PixCard</div>
            <h2 style={{ margin: '4px 0 0', fontSize: 24 }}>
              {order.status === 'PAID' ? 'Pix confirmado!' : 'Pague o Pix para liberar o cartão'}
            </h2>
          </div>
          <span
            style={{
              padding: '6px 14px',
              borderRadius: 999,
              fontSize: 13,
              fontWeight: 700,
              background: order.status === 'PAID' ? 'rgba(16, 185, 129, 0.18)' : 'rgba(245, 158, 11, 0.18)',
              color: order.status === 'PAID' ? '#6ee7b7' : '#fcd34d',
              border: `1px solid ${order.status === 'PAID' ? 'rgba(16,185,129,0.4)' : 'rgba(245,158,11,0.4)'}`,
            }}
          >
            {order.status === 'PAID' ? 'PAGO • LEDGER LIQUIDADO' : 'AGUARDANDO PIX'}
          </span>
        </div>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
            gap: 12,
            marginTop: 20,
          }}
        >
          <div style={{ padding: 14, borderRadius: 12, background: 'rgba(30, 41, 59, 0.6)' }}>
            <div style={{ fontSize: 12, color: '#94a3b8' }}>Presente líquido</div>
            <div style={{ fontSize: 20, fontWeight: 700 }}>{formatBrl(order.pricing.netAmountCents)}</div>
          </div>
          <div style={{ padding: 14, borderRadius: 12, background: 'rgba(30, 41, 59, 0.6)' }}>
            <div style={{ fontSize: 12, color: '#94a3b8' }}>Taxa por fora (NFS-e)</div>
            <div style={{ fontSize: 20, fontWeight: 700 }}>{formatBrl(order.pricing.feeCents)}</div>
          </div>
          <div style={{ padding: 14, borderRadius: 12, background: 'rgba(16, 185, 129, 0.12)' }}>
            <div style={{ fontSize: 12, color: '#6ee7b7' }}>Total cobrado no Pix</div>
            <div style={{ fontSize: 20, fontWeight: 800, color: '#6ee7b7' }}>
              {formatBrl(order.pricing.grossAmountCents)}
            </div>
          </div>
        </div>

        {order.status === 'PENDING_PAYMENT' && order.pix.qrCodePayload && (
          <div style={{ marginTop: 22 }}>
            <label style={labelStyle}>Pix Copia e Cola</label>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              <input readOnly value={order.pix.qrCodePayload} style={{ ...inputStyle, flex: 1, minWidth: 220 }} />
              <button
                type="button"
                onClick={async () => {
                  await navigator.clipboard?.writeText(order.pix.qrCodePayload ?? '');
                  setCopied(true);
                  setTimeout(() => setCopied(false), 2000);
                }}
                style={{
                  padding: '11px 18px',
                  borderRadius: 10,
                  border: '1px solid rgba(148, 163, 184, 0.35)',
                  background: '#1e293b',
                  color: '#f8fafc',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                {copied ? 'Copiado!' : 'Copiar Pix'}
              </button>
            </div>

            {adapterMode === 'mock' && (
              <div style={{ marginTop: 16 }}>
                <button
                  type="button"
                  disabled={simulating}
                  onClick={handleSimulateMockPayment}
                  style={{
                    padding: '12px 20px',
                    borderRadius: 12,
                    border: 'none',
                    background: 'linear-gradient(135deg, #10b981, #059669)',
                    color: '#032016',
                    fontWeight: 800,
                    fontSize: 15,
                    cursor: 'pointer',
                  }}
                >
                  {simulating ? 'Liquidando Pix...' : 'Simular Pagamento Pix (Modo Mock)'}
                </button>
              </div>
            )}
          </div>
        )}

        {gift && (
          <div
            style={{
              marginTop: 22,
              padding: 16,
              borderRadius: 14,
              background: 'rgba(30, 41, 59, 0.55)',
              border: '1px solid rgba(148, 163, 184, 0.2)',
              fontSize: 14,
              lineHeight: 1.7,
            }}
          >
            <div>
              <strong>Status do cartão:</strong>{' '}
              {gift.dispatchedAt
                ? 'Enviado no WhatsApp do presenteado'
                : gift.status === 'PAID_SCHEDULED'
                  ? `Agendado na fila para ${new Date(gift.scheduledAt!).toLocaleString('pt-BR')}`
                  : gift.status === 'AVAILABLE'
                    ? 'Processando envio no WhatsApp...'
                    : 'Aguardando liquidação do Pix'}
            </div>
            <div>
              <strong>Presenteado (mascarado LGPD):</strong> {gift.recipientMasked.name} • CPF {gift.recipientMasked.cpf} •
              WhatsApp {gift.recipientMasked.whatsapp}
            </div>
            <div>
              <strong>Validade (estorno automático após 30 dias):</strong>{' '}
              {new Date(gift.expiresAt).toLocaleDateString('pt-BR')}
            </div>
            {gift.mockUnboxingPath && order.status === 'PAID' && (
              <div style={{ marginTop: 12 }}>
                <a
                  href={gift.mockUnboxingPath}
                  style={{
                    display: 'inline-block',
                    padding: '10px 16px',
                    borderRadius: 10,
                    background: 'linear-gradient(135deg, #0ea5e9, #10b981)',
                    color: '#032016',
                    fontWeight: 800,
                    textDecoration: 'none',
                  }}
                >
                  Abrir Cartão Interativo (Unboxing &amp; Resgate) →
                </a>
              </div>
            )}
          </div>
        )}

        {errorMessage && (
          <div style={{ marginTop: 14, color: '#fda4af', fontSize: 14 }}>{errorMessage}</div>
        )}

        <div style={{ marginTop: 22 }}>
          <button
            type="button"
            onClick={() => setOrder(null)}
            style={{
              padding: '10px 16px',
              borderRadius: 10,
              border: '1px solid rgba(148, 163, 184, 0.35)',
              background: 'transparent',
              color: '#cbd5e1',
              cursor: 'pointer',
            }}
          >
            Criar outro PixCard
          </button>
        </div>
      </section>
    );
  }

  return (
    <form
      onSubmit={handleCreateOrder}
      style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(310px, 1fr))',
        gap: 24,
        alignItems: 'start',
      }}
    >
      <div
        style={{
          background: 'rgba(15, 23, 42, 0.72)',
          border: '1px solid rgba(148, 163, 184, 0.2)',
          borderRadius: 20,
          padding: 24,
          display: 'grid',
          gap: 20,
        }}
      >
        <div>
          <h2 style={{ margin: '0 0 12px', fontSize: 18 }}>1. Valor líquido do presente</h2>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
            {GIFT_NET_PRESETS_CENTS.map((preset) => {
              const active = netAmountCents === preset && customReais === '';
              return (
                <button
                  key={preset}
                  type="button"
                  onClick={() => {
                    setCustomReais('');
                    setNetAmountCents(preset);
                  }}
                  style={{
                    padding: '10px 16px',
                    borderRadius: 12,
                    border: active ? '2px solid #34d399' : '1px solid rgba(148, 163, 184, 0.28)',
                    background: active ? 'rgba(16, 185, 129, 0.16)' : 'rgba(30, 41, 59, 0.6)',
                    color: '#f8fafc',
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  {formatBrl(preset)}
                </button>
              );
            })}
          </div>
          <div style={{ marginTop: 12 }}>
            <label style={labelStyle}>Ou informe outro valor inteiro em reais (R$ 20 a R$ 10.000)</label>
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
              style={inputStyle}
            />
          </div>
        </div>

        <div>
          <h2 style={{ margin: '0 0 12px', fontSize: 18 }}>2. Arte temática e mensagem</h2>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: 10 }}>
            {GIFT_CARD_THEMES.map((theme) => {
              const active = theme.id === themeId;
              return (
                <button
                  key={theme.id}
                  type="button"
                  onClick={() => setThemeId(theme.id)}
                  style={{
                    textAlign: 'left',
                    padding: 12,
                    borderRadius: 12,
                    border: active ? '2px solid #34d399' : '1px solid rgba(148, 163, 184, 0.25)',
                    background: theme.gradient,
                    color: '#fff',
                    cursor: 'pointer',
                  }}
                >
                  <div style={{ fontSize: 11, opacity: 0.9 }}>{theme.badge}</div>
                  <div style={{ fontSize: 13, fontWeight: 700, marginTop: 4 }}>{theme.name}</div>
                </button>
              );
            })}
          </div>
          <div style={{ marginTop: 12 }}>
            <label style={labelStyle}>Mensagem personalizada do cartão</label>
            <textarea
              rows={3}
              maxLength={240}
              value={personalMessage}
              onChange={(e) => setPersonalMessage(e.target.value)}
              style={{ ...inputStyle, resize: 'vertical' }}
            />
          </div>
        </div>

        <div>
          <h2 style={{ margin: '0 0 12px', fontSize: 18 }}>3. Dados do presenteado (trava de CPF)</h2>
          <div style={{ display: 'grid', gap: 12 }}>
            <div>
              <label style={labelStyle}>Nome completo do presenteado</label>
              <input required value={recipientName} onChange={(e) => setRecipientName(e.target.value)} style={inputStyle} />
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <div>
                <label style={labelStyle}>CPF do presenteado</label>
                <input
                  required
                  placeholder="000.000.000-00"
                  value={recipientCpf}
                  onChange={(e) => setRecipientCpf(e.target.value)}
                  style={inputStyle}
                />
              </div>
              <div>
                <label style={labelStyle}>WhatsApp do presenteado</label>
                <input
                  required
                  placeholder="(11) 98765-4321"
                  value={recipientWhatsapp}
                  onChange={(e) => setRecipientWhatsapp(e.target.value)}
                  style={inputStyle}
                />
              </div>
            </div>
          </div>
        </div>

        <div>
          <h2 style={{ margin: '0 0 12px', fontSize: 18 }}>4. Seus dados (comprador) e agendamento</h2>
          <div style={{ display: 'grid', gap: 12 }}>
            <div>
              <label style={labelStyle}>Seu nome completo</label>
              <input required value={buyerName} onChange={(e) => setBuyerName(e.target.value)} style={inputStyle} />
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <div>
                <label style={labelStyle}>Seu CPF</label>
                <input
                  required
                  placeholder="000.000.000-00"
                  value={buyerCpf}
                  onChange={(e) => setBuyerCpf(e.target.value)}
                  style={inputStyle}
                />
              </div>
              <div>
                <label style={labelStyle}>Seu WhatsApp</label>
                <input
                  required
                  placeholder="(11) 99999-8888"
                  value={buyerWhatsapp}
                  onChange={(e) => setBuyerWhatsapp(e.target.value)}
                  style={inputStyle}
                />
              </div>
            </div>
            <label style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 14, color: '#e2e8f0' }}>
              <input
                type="checkbox"
                checked={scheduleEnabled}
                onChange={(e) => setScheduleEnabled(e.target.checked)}
              />
              Agendar envio do cartão no WhatsApp para data e hora futura
            </label>
            {scheduleEnabled && (
              <input
                type="datetime-local"
                required
                value={scheduledAtLocal}
                onChange={(e) => setScheduledAtLocal(e.target.value)}
                style={inputStyle}
              />
            )}
          </div>
        </div>
      </div>

      {/* Live Preview + Taxa por Fora Summary */}
      <div style={{ display: 'grid', gap: 18, position: 'sticky', top: 24 }}>
        <div
          style={{
            borderRadius: 22,
            padding: 24,
            background: selectedTheme.gradient,
            boxShadow: '0 18px 40px rgba(0,0,0,0.35)',
            minHeight: 210,
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontWeight: 800, letterSpacing: 0.5 }}>PixCard</span>
            <span
              style={{
                padding: '4px 10px',
                borderRadius: 999,
                background: 'rgba(0,0,0,0.24)',
                fontSize: 12,
                color: selectedTheme.accentColor,
              }}
            >
              {selectedTheme.badge}
            </span>
          </div>
          <div style={{ margin: '18px 0' }}>
            <div style={{ fontSize: 13, opacity: 0.9 }}>{selectedTheme.name}</div>
            <div style={{ fontSize: 34, fontWeight: 800, marginTop: 4 }}>{formatBrl(netAmountCents)}</div>
            <p style={{ margin: '10px 0 0', fontSize: 14, opacity: 0.95, lineHeight: 1.45 }}>
              “{personalMessage || selectedTheme.tagline}”
            </p>
          </div>
          <div style={{ fontSize: 12, opacity: 0.9 }}>
            Para: <strong>{recipientName || 'Nome do presenteado'}</strong> • Resgate protegido por CPF via Pix
          </div>
        </div>

        <div
          style={{
            background: 'rgba(15, 23, 42, 0.8)',
            border: '1px solid rgba(148, 163, 184, 0.22)',
            borderRadius: 20,
            padding: 22,
            display: 'grid',
            gap: 10,
          }}
        >
          <div style={{ fontSize: 13, color: '#94a3b8', textTransform: 'uppercase', fontWeight: 600 }}>
            Resumo — Taxa por Fora
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 15 }}>
            <span>Valor líquido do presente</span>
            <strong>{formatBrl(netAmountCents)}</strong>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 15, color: '#cbd5e1' }}>
            <span>Taxa PixCard (NFS-e só sobre a taxa)</span>
            <strong>{formatBrl(feeCents)}</strong>
          </div>
          <hr style={{ border: 'none', borderTop: '1px solid rgba(148,163,184,0.2)', margin: '4px 0' }} />
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 19, color: '#6ee7b7' }}>
            <span>Total no Pix</span>
            <strong>{formatBrl(grossAmountCents)}</strong>
          </div>

          {errorMessage && (
            <div
              style={{
                padding: '10px 12px',
                borderRadius: 10,
                background: 'rgba(244, 63, 94, 0.16)',
                border: '1px solid rgba(244, 63, 94, 0.35)',
                color: '#fecdd3',
                fontSize: 13,
              }}
            >
              {errorMessage}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            style={{
              marginTop: 8,
              width: '100%',
              padding: '14px 18px',
              borderRadius: 14,
              border: 'none',
              background: 'linear-gradient(135deg, #10b981, #0ea5e9)',
              color: '#041d29',
              fontWeight: 800,
              fontSize: 16,
              cursor: 'pointer',
            }}
          >
            {submitting ? 'Gerando Pix...' : `Gerar Pix de ${formatBrl(grossAmountCents)}`}
          </button>
        </div>
      </div>
    </form>
  );
}
