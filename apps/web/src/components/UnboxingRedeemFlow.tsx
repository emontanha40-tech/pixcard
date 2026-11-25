'use client';

import { useState } from 'react';

interface UnboxingCardData {
  id: string;
  status: string;
  isRedeemable: boolean;
  netAmountCents: number;
  theme: {
    id: string;
    name: string;
    tagline: string;
    gradient: string;
    accentColor: string;
    badge: string;
  };
  personalMessage: string | null;
  recipientFirstName: string;
  whatsappMasked: string;
  expiresAt: string;
  adapterMode: string;
}

function formatBrl(cents: number): string {
  return (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

export function UnboxingRedeemFlow({ token, initialCard }: { token: string; initialCard: UnboxingCardData }) {
  const [opened, setOpened] = useState(false);
  const [step, setStep] = useState<'IDENTITY' | 'OTP_AND_PIX' | 'DONE'>(
    initialCard.status === 'REDEEMED' ? 'DONE' : 'IDENTITY',
  );
  const [recipientName, setRecipientName] = useState('');
  const [recipientCpf, setRecipientCpf] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [pixKey, setPixKey] = useState('');
  const [mockOtpHint, setMockOtpHint] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<{ endToEndId: string; netAmountCents: number } | null>(null);

  const inputStyle: React.CSSProperties = {
    width: '100%',
    padding: '11px 14px',
    borderRadius: 10,
    border: '1px solid rgba(148, 163, 184, 0.28)',
    background: 'rgba(15, 23, 42, 0.78)',
    color: '#f8fafc',
    fontSize: 15,
    boxSizing: 'border-box',
  };

  async function handleRequestOtp(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/unboxing/${encodeURIComponent(token)}/request-otp`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ recipientName, recipientCpf }),
      });
      const data = (await res.json()) as { sent?: boolean; message?: string; error?: string };
      if (!res.ok || !data.sent) {
        setError(data.message ?? data.error ?? 'Não foi possível enviar o código OTP.');
        return;
      }
      setStep('OTP_AND_PIX');
      if (initialCard.adapterMode === 'mock') {
        const hintRes = await fetch(`/api/mock/unboxing/${encodeURIComponent(token)}/latest-otp`, {
          cache: 'no-store',
        });
        if (hintRes.ok) {
          const hint = (await hintRes.json()) as { otpCode: string | null };
          setMockOtpHint(hint.otpCode);
        }
      }
    } finally {
      setLoading(false);
    }
  }

  async function handleRedeem(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/unboxing/${encodeURIComponent(token)}/redeem`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ recipientName, recipientCpf, otpCode, pixKey }),
      });
      const data = (await res.json()) as {
        status?: string;
        payout?: { endToEndId: string; netAmountCents: number };
        message?: string;
        error?: string;
      };
      if (!res.ok || data.status !== 'REDEEMED' || !data.payout) {
        setError(data.message ?? data.error ?? 'Resgate não autorizado.');
        return;
      }
      setReceipt({ endToEndId: data.payout.endToEndId, netAmountCents: data.payout.netAmountCents });
      setStep('DONE');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div style={{ maxWidth: 620, margin: '0 auto' }}>
      {!opened ? (
        <div
          style={{
            borderRadius: 24,
            padding: 36,
            textAlign: 'center',
            background: initialCard.theme.gradient,
            boxShadow: '0 24px 50px rgba(0,0,0,0.45)',
          }}
        >
          <div style={{ fontSize: 13, letterSpacing: 1.2, textTransform: 'uppercase', opacity: 0.9 }}>
            Você recebeu um PixCard
          </div>
          <h1 style={{ fontSize: 32, margin: '12px 0' }}>Olá, {initialCard.recipientFirstName}!</h1>
          <p style={{ fontSize: 16, opacity: 0.95, margin: '0 0 28px' }}>
            Alguém preparou um presente em dinheiro via Pix especialmente para você.
          </p>
          <button
            type="button"
            onClick={() => setOpened(true)}
            style={{
              padding: '14px 28px',
              borderRadius: 999,
              border: 'none',
              background: '#ffffff',
              color: '#0f172a',
              fontSize: 16,
              fontWeight: 800,
              cursor: 'pointer',
            }}
          >
            Abrir meu presente
          </button>
        </div>
      ) : (
        <div style={{ display: 'grid', gap: 20 }}>
          <div
            style={{
              borderRadius: 24,
              padding: 28,
              background: initialCard.theme.gradient,
              boxShadow: '0 20px 44px rgba(0,0,0,0.4)',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <strong>PixCard</strong>
              <span
                style={{
                  padding: '4px 10px',
                  borderRadius: 999,
                  background: 'rgba(0,0,0,0.25)',
                  fontSize: 12,
                  color: initialCard.theme.accentColor,
                }}
              >
                {initialCard.theme.badge}
              </span>
            </div>
            <div style={{ fontSize: 40, fontWeight: 800, margin: '16px 0 8px' }}>
              {formatBrl(initialCard.netAmountCents)}
            </div>
            <p style={{ margin: 0, fontSize: 16, lineHeight: 1.5 }}>
              “{initialCard.personalMessage || initialCard.theme.tagline}”
            </p>
          </div>

          <section
            style={{
              background: 'rgba(15, 23, 42, 0.8)',
              border: '1px solid rgba(148, 163, 184, 0.22)',
              borderRadius: 20,
              padding: 24,
            }}
          >
            {step === 'DONE' ? (
              <div>
                <h2 style={{ margin: '0 0 10px', color: '#6ee7b7' }}>Pix enviado com sucesso!</h2>
                <p style={{ margin: '0 0 12px', color: '#cbd5e1' }}>
                  O valor líquido de <strong>{formatBrl(receipt?.netAmountCents ?? initialCard.netAmountCents)}</strong>{' '}
                  foi transferido para a chave Pix validada no seu CPF.
                </p>
                {receipt?.endToEndId && (
                  <div style={{ fontSize: 13, color: '#94a3b8' }}>Comprovante EndToEnd: {receipt.endToEndId}</div>
                )}
              </div>
            ) : !initialCard.isRedeemable ? (
              <div>
                <h2 style={{ margin: '0 0 8px', color: '#fcd34d' }}>Cartão indisponível para resgate</h2>
                <p style={{ margin: 0, color: '#cbd5e1' }}>Status atual: {initialCard.status}</p>
              </div>
            ) : step === 'IDENTITY' ? (
              <form onSubmit={handleRequestOtp} style={{ display: 'grid', gap: 14 }}>
                <h2 style={{ margin: 0, fontSize: 20 }}>Passo 1: Confirme sua identidade</h2>
                <p style={{ margin: 0, fontSize: 14, color: '#cbd5e1' }}>
                  Enviaremos um código de segurança de 6 dígitos para seu WhatsApp ({initialCard.whatsappMasked}).
                </p>
                <input
                  required
                  placeholder="Seu nome completo"
                  value={recipientName}
                  onChange={(e) => setRecipientName(e.target.value)}
                  style={inputStyle}
                />
                <input
                  required
                  placeholder="Seu CPF (000.000.000-00)"
                  value={recipientCpf}
                  onChange={(e) => setRecipientCpf(e.target.value)}
                  style={inputStyle}
                />
                {error && <div style={{ color: '#fda4af', fontSize: 14 }}>{error}</div>}
                <button
                  type="submit"
                  disabled={loading}
                  style={{
                    padding: '13px 18px',
                    borderRadius: 12,
                    border: 'none',
                    background: 'linear-gradient(135deg, #10b981, #0ea5e9)',
                    color: '#032016',
                    fontWeight: 800,
                    fontSize: 15,
                    cursor: 'pointer',
                  }}
                >
                  {loading ? 'Enviando código...' : 'Enviar código OTP no WhatsApp'}
                </button>
              </form>
            ) : (
              <form onSubmit={handleRedeem} style={{ display: 'grid', gap: 14 }}>
                <h2 style={{ margin: 0, fontSize: 20 }}>Passo 2: Código OTP e Chave Pix</h2>
                <p style={{ margin: 0, fontSize: 14, color: '#cbd5e1' }}>
                  Por segurança, a chave Pix informada deve pertencer obrigatoriamente ao mesmo CPF cadastrado.
                </p>
                {mockOtpHint && (
                  <div
                    style={{
                      padding: '8px 12px',
                      borderRadius: 10,
                      background: 'rgba(14, 165, 233, 0.16)',
                      color: '#7dd3fc',
                      fontSize: 13,
                    }}
                  >
                    Modo Mock — OTP enviado no WhatsApp: <strong>{mockOtpHint}</strong>
                  </div>
                )}
                <input
                  required
                  maxLength={6}
                  placeholder="Código OTP de 6 dígitos"
                  value={otpCode}
                  onChange={(e) => setOtpCode(e.target.value)}
                  style={inputStyle}
                />
                <input
                  required
                  placeholder="Sua chave Pix (ex: seu CPF)"
                  value={pixKey}
                  onChange={(e) => setPixKey(e.target.value)}
                  style={inputStyle}
                />
                {error && <div style={{ color: '#fda4af', fontSize: 14 }}>{error}</div>}
                <button
                  type="submit"
                  disabled={loading}
                  style={{
                    padding: '13px 18px',
                    borderRadius: 12,
                    border: 'none',
                    background: 'linear-gradient(135deg, #10b981, #059669)',
                    color: '#032016',
                    fontWeight: 800,
                    fontSize: 15,
                    cursor: 'pointer',
                  }}
                >
                  {loading ? 'Validando DICT e enviando Pix...' : `Resgatar ${formatBrl(initialCard.netAmountCents)} via Pix`}
                </button>
              </form>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
