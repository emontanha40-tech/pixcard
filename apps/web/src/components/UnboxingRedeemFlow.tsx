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

function maskCpfInput(raw: string): string {
  const d = raw.replace(/\D/g, '').slice(0, 11);
  if (d.length <= 3) return d;
  if (d.length <= 6) return `${d.slice(0, 3)}.${d.slice(3)}`;
  if (d.length <= 9) return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6)}`;
  return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`;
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

  if (!opened) {
    return (
      <div
        style={{
          borderRadius: 26,
          padding: 32,
          textAlign: 'center',
          background: initialCard.theme.gradient,
          color: '#ffffff',
          boxShadow: '0 18px 40px rgba(17, 24, 39, 0.18)',
          marginTop: 24,
        }}
      >
        <div style={{ fontSize: 12, letterSpacing: 1.4, textTransform: 'uppercase', opacity: 0.92 }}>
          Você recebeu um PixCard
        </div>
        <h1 style={{ fontSize: 30, margin: '12px 0 8px' }}>Olá, {initialCard.recipientFirstName}!</h1>
        <p style={{ fontSize: 15.5, opacity: 0.94, margin: '0 0 26px', lineHeight: 1.5 }}>
          Alguém enviou um presente em dinheiro via Pix especialmente para você.
        </p>
        <button
          type="button"
          onClick={() => setOpened(true)}
          style={{
            padding: '14px 28px',
            borderRadius: 999,
            border: 'none',
            background: '#ffffff',
            color: '#111827',
            fontSize: 15.5,
            fontWeight: 800,
            cursor: 'pointer',
            boxShadow: '0 8px 20px rgba(0,0,0,0.16)',
          }}
        >
          Abrir meu presente
        </button>
      </div>
    );
  }

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <div
        style={{
          borderRadius: 22,
          padding: 24,
          background: initialCard.theme.gradient,
          color: '#ffffff',
          boxShadow: '0 14px 30px rgba(17, 24, 39, 0.16)',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <strong>PixCard</strong>
          <span style={{ padding: '4px 10px', borderRadius: 999, background: 'rgba(0,0,0,0.22)', fontSize: 12 }}>
            {initialCard.theme.badge}
          </span>
        </div>
        <div style={{ fontSize: 38, fontWeight: 800, margin: '14px 0 8px', letterSpacing: '-0.02em' }}>
          {formatBrl(initialCard.netAmountCents)}
        </div>
        <p style={{ margin: 0, fontSize: 15, lineHeight: 1.5, opacity: 0.95 }}>
          “{initialCard.personalMessage || initialCard.theme.tagline}”
        </p>
      </div>

      <section className="wallet-card">
        <div className="wallet-card-header">
          <span>{step === 'DONE' ? 'Resgate concluído' : step === 'IDENTITY' ? 'Passo 1 de 2 • Identidade' : 'Passo 2 de 2 • Receber Pix'}</span>
          <span className="wallet-card-meta">Trava CPF</span>
        </div>

        <div className="wallet-card-body" style={{ padding: 18, gap: 14 }}>
          {step === 'DONE' ? (
            <div style={{ display: 'grid', gap: 8 }}>
              <div style={{ fontSize: 18, fontWeight: 800, color: '#059669' }}>Pix enviado com sucesso!</div>
              <p style={{ margin: 0, fontSize: 14.5, color: '#4b5563', lineHeight: 1.5 }}>
                O valor líquido de <strong style={{ color: '#111827' }}>{formatBrl(receipt?.netAmountCents ?? initialCard.netAmountCents)}</strong>{' '}
                foi transferido para sua chave Pix validada no seu CPF.
              </p>
              {receipt?.endToEndId && (
                <div style={{ fontSize: 12.5, color: '#6b7280', background: '#f7f8fa', padding: '8px 12px', borderRadius: 10 }}>
                  Comprovante: {receipt.endToEndId}
                </div>
              )}
            </div>
          ) : !initialCard.isRedeemable ? (
            <div>
              <strong style={{ color: '#b45309' }}>Cartão indisponível para resgate</strong>
              <p style={{ margin: '6px 0 0', fontSize: 14, color: '#6b7280' }}>Status atual: {initialCard.status}</p>
            </div>
          ) : step === 'IDENTITY' ? (
            <form onSubmit={handleRequestOtp} style={{ display: 'grid', gap: 12 }}>
              <p style={{ margin: 0, fontSize: 13.5, color: '#4b5563', lineHeight: 1.45 }}>
                Enviaremos um código de 6 dígitos para o seu WhatsApp ({initialCard.whatsappMasked}).
              </p>
              <div>
                <label className="clean-label">Seu nome completo</label>
                <input
                  required
                  placeholder="Digite seu nome"
                  value={recipientName}
                  onChange={(e) => setRecipientName(e.target.value)}
                  className="clean-input"
                />
              </div>
              <div>
                <label className="clean-label">Seu CPF</label>
                <input
                  required
                  inputMode="numeric"
                  placeholder="000.000.000-00"
                  value={recipientCpf}
                  onChange={(e) => setRecipientCpf(maskCpfInput(e.target.value))}
                  className="clean-input"
                />
              </div>
              {error && <div className="error-box">{error}</div>}
              <button type="submit" disabled={loading} className="btn-primary">
                {loading ? 'Enviando código...' : 'Receber código no WhatsApp'}
              </button>
            </form>
          ) : (
            <form onSubmit={handleRedeem} style={{ display: 'grid', gap: 12 }}>
              <p style={{ margin: 0, fontSize: 13.5, color: '#4b5563', lineHeight: 1.45 }}>
                Informe o código recebido e uma chave Pix registrada no seu CPF.
              </p>
              {mockOtpHint && (
                <div style={{ padding: '10px 12px', borderRadius: 12, background: '#f0f9ff', color: '#0369a1', fontSize: 13.5 }}>
                  Modo Demo — Código enviado: <strong>{mockOtpHint}</strong>
                </div>
              )}
              <div>
                <label className="clean-label">Código de 6 dígitos</label>
                <input
                  required
                  inputMode="numeric"
                  maxLength={6}
                  placeholder="000000"
                  value={otpCode}
                  onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  className="clean-input"
                />
              </div>
              <div>
                <label className="clean-label">Sua chave Pix</label>
                <input
                  required
                  placeholder="CPF, e-mail, telefone ou chave aleatória"
                  value={pixKey}
                  onChange={(e) => setPixKey(e.target.value)}
                  className="clean-input"
                />
              </div>
              {error && <div className="error-box">{error}</div>}
              <button type="submit" disabled={loading} className="btn-emerald">
                {loading ? 'Validando e enviando Pix...' : `Resgatar ${formatBrl(initialCard.netAmountCents)} via Pix`}
              </button>
            </form>
          )}
        </div>
      </section>
    </div>
  );
}
