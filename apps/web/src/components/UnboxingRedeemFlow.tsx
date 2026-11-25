'use client';

import { useMemo, useState } from 'react';
import { CUSTOM_CARD_ARTWORKS, parseCustomArtworkId } from '../lib/card-designs';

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
  artworkId?: string | null;
  mediaDataUrl?: string | null;
  mediaCaption?: string | null;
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

function maskPhoneInput(raw: string): string {
  const d = raw.replace(/\D/g, '').slice(0, 11);
  if (d.length <= 2) return d;
  if (d.length <= 7) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
}

export function UnboxingRedeemFlow({ token, initialCard }: { token: string; initialCard: UnboxingCardData }) {
  const [opened, setOpened] = useState(false);
  const [step, setStep] = useState<'IDENTITY' | 'OTP_AND_PIX' | 'DONE'>(
    initialCard.status === 'REDEEMED' ? 'DONE' : 'IDENTITY',
  );
  const [recipientName, setRecipientName] = useState('');
  const [recipientCpf, setRecipientCpf] = useState('');
  const [recipientWhatsapp, setRecipientWhatsapp] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [pixKey, setPixKey] = useState('');
  const [mockOtpHint, setMockOtpHint] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<{ endToEndId: string; netAmountCents: number } | null>(null);

  const parsedCustom = useMemo(() => parseCustomArtworkId(initialCard.artworkId), [initialCard.artworkId]);

  const customArtwork = useMemo(
    () => (initialCard.artworkId && !parsedCustom ? CUSTOM_CARD_ARTWORKS.find((a) => a.id === initialCard.artworkId) ?? null : null),
    [initialCard.artworkId, parsedCustom],
  );

  const cardBackground = parsedCustom?.background ?? customArtwork?.background ?? initialCard.theme.gradient;
  const cardBadge = parsedCustom?.badge ?? customArtwork?.badge ?? initialCard.theme.badge;
  const cardTitle = parsedCustom?.title ?? customArtwork?.title ?? initialCard.theme.name;

  async function handleRequestOtp(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/unboxing/${encodeURIComponent(token)}/request-otp`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ recipientName, recipientCpf, recipientWhatsapp }),
      });
      const data = (await res.json()) as { sent?: boolean; message?: string; error?: string };
      if (!res.ok || !data.sent) {
        setError(data.message ?? data.error ?? 'Não foi possível enviar o código de verificação.');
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
          borderRadius: 24,
          padding: 26,
          textAlign: 'center',
          background: cardBackground,
          color: '#ffffff',
          boxShadow: '0 18px 40px rgba(11, 46, 42, 0.18)',
          marginTop: 18,
          display: 'grid',
          gap: 14,
        }}
      >
        <div style={{ fontSize: 12, letterSpacing: 1.3, textTransform: 'uppercase', opacity: 0.9 }}>
          Você recebeu um PixCard • {cardTitle}
        </div>
        {initialCard.mediaDataUrl && (
          <div style={{ display: 'grid', justifyItems: 'center', gap: 6 }}>
            <img
              src={initialCard.mediaDataUrl}
              alt={initialCard.mediaCaption ?? 'Imagem do cartão'}
              style={{
                width: '100%',
                maxHeight: 210,
                objectFit: 'cover',
                borderRadius: 16,
                border: '2px solid rgba(255,255,255,0.25)',
              }}
            />
            {initialCard.mediaCaption && (
              <div style={{ fontSize: 12.5, opacity: 0.92, fontWeight: 600 }}>{initialCard.mediaCaption}</div>
            )}
          </div>
        )}
        <h1 style={{ fontSize: 28, margin: '4px 0 0' }}>Olá, {initialCard.recipientFirstName}!</h1>
        <p style={{ fontSize: 15, opacity: 0.94, margin: 0, lineHeight: 1.45 }}>
          Você recebeu um presente personalizado em dinheiro via Pix pronto para resgate.
        </p>
        <button
          type="button"
          onClick={() => setOpened(true)}
          style={{
            marginTop: 6,
            padding: '14px 28px',
            borderRadius: 999,
            border: 'none',
            background: '#ffffff',
            color: '#092522',
            fontSize: 15.5,
            fontWeight: 800,
            cursor: 'pointer',
          }}
        >
          Abrir meu PixCard
        </button>
      </div>
    );
  }

  return (
    <div style={{ display: 'grid', gap: 15 }}>
      {/* Personalized Gift Card with Photo/Logo + Caption + Value + Message */}
      <div
        style={{
          borderRadius: 22,
          padding: 20,
          background: cardBackground,
          color: '#ffffff',
          boxShadow: '0 14px 30px rgba(11, 46, 42, 0.16)',
          display: 'grid',
          gap: 12,
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12.5 }}>
          <strong>PixCard • {cardTitle}</strong>
          <span style={{ padding: '4px 10px', borderRadius: 999, background: 'rgba(0,0,0,0.24)', fontSize: 11.5 }}>
            {cardBadge}
          </span>
        </div>

        {initialCard.mediaDataUrl && (
          <div style={{ display: 'grid', gap: 6 }}>
            <img
              src={initialCard.mediaDataUrl}
              alt={initialCard.mediaCaption ?? 'Foto ou logo do cartão'}
              style={{
                width: '100%',
                maxHeight: 220,
                objectFit: 'cover',
                borderRadius: 15,
                border: '1.5px solid rgba(255,255,255,0.22)',
              }}
            />
            {initialCard.mediaCaption && (
              <div style={{ fontSize: 12.5, opacity: 0.92, fontWeight: 600 }}>{initialCard.mediaCaption}</div>
            )}
          </div>
        )}

        <div style={{ fontSize: 36, fontWeight: 800, letterSpacing: '-0.02em', lineHeight: 1.1 }}>
          {formatBrl(initialCard.netAmountCents)}
        </div>

        {initialCard.personalMessage && (
          <p style={{ margin: 0, fontSize: 14.5, lineHeight: 1.5, opacity: 0.95 }}>
            “{initialCard.personalMessage}”
          </p>
        )}
      </div>

      {/* Redemption Form (Name + CPF + Phone -> OTP + Pix Key) */}
      <section className="surface-card" style={{ display: 'grid', gap: 14 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <strong style={{ fontSize: 15.5 }}>
            {step === 'DONE'
              ? 'Pix enviado com sucesso'
              : step === 'IDENTITY'
                ? 'Confirme seus dados para resgatar'
                : 'Informe o código e sua chave Pix'}
          </strong>
          <span className="badge-soft" style={{ background: '#e6f7f1', color: '#065f46' }}>
            Trava CPF
          </span>
        </div>

        {step === 'DONE' ? (
          <div style={{ display: 'grid', gap: 8 }}>
            <div style={{ fontSize: 18, fontWeight: 800, color: '#059669' }}>Presente resgatado!</div>
            <p style={{ margin: 0, fontSize: 14.5, color: '#425955', lineHeight: 1.5 }}>
              O valor líquido de{' '}
              <strong style={{ color: '#0f1f1d' }}>{formatBrl(receipt?.netAmountCents ?? initialCard.netAmountCents)}</strong>{' '}
              foi enviado para sua chave Pix validada no seu CPF.
            </p>
            {receipt?.endToEndId && (
              <div style={{ fontSize: 12.5, color: '#6c827d', background: '#f3f6f5', padding: '8px 12px', borderRadius: 10 }}>
                Comprovante: {receipt.endToEndId}
              </div>
            )}
          </div>
        ) : !initialCard.isRedeemable ? (
          <div>
            <strong style={{ color: '#b45309' }}>Cartão indisponível para resgate</strong>
            <p style={{ margin: '6px 0 0', fontSize: 14, color: '#6c827d' }}>Status atual: {initialCard.status}</p>
          </div>
        ) : step === 'IDENTITY' ? (
          <form onSubmit={handleRequestOtp} style={{ display: 'grid', gap: 12 }}>
            <p style={{ margin: 0, fontSize: 13.5, color: '#425955', lineHeight: 1.45 }}>
              Preencha seus dados para receber o código de verificação no WhatsApp ({initialCard.whatsappMasked}).
            </p>
            <div>
              <label className="clean-label">Seu nome completo</label>
              <input
                required
                placeholder="Digite seu nome completo"
                value={recipientName}
                onChange={(e) => setRecipientName(e.target.value)}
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
                  value={recipientCpf}
                  onChange={(e) => setRecipientCpf(maskCpfInput(e.target.value))}
                  className="clean-input"
                />
              </div>
              <div>
                <label className="clean-label">Seu telefone / WhatsApp</label>
                <input
                  required
                  inputMode="tel"
                  placeholder="(11) 98765-4321"
                  value={recipientWhatsapp}
                  onChange={(e) => setRecipientWhatsapp(maskPhoneInput(e.target.value))}
                  className="clean-input"
                />
              </div>
            </div>
            {error && <div className="error-box">{error}</div>}
            <button type="submit" disabled={loading} className="btn-primary">
              {loading ? 'Enviando código...' : 'Continuar para informar chave Pix →'}
            </button>
          </form>
        ) : (
          <form onSubmit={handleRedeem} style={{ display: 'grid', gap: 12 }}>
            <p style={{ margin: 0, fontSize: 13.5, color: '#425955', lineHeight: 1.45 }}>
              Digite o código recebido no seu WhatsApp e sua chave Pix cadastrada no seu CPF.
            </p>
            {mockOtpHint && (
              <div style={{ padding: '10px 12px', borderRadius: 12, background: '#e6f7f1', color: '#065f46', fontSize: 13.5 }}>
                Modo Demo — Código enviado no WhatsApp: <strong>{mockOtpHint}</strong>
              </div>
            )}
            <div>
              <label className="clean-label">Código de verificação (6 dígitos)</label>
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
            <button type="submit" disabled={loading} className="btn-primary">
              {loading ? 'Validando e enviando Pix...' : `Receber ${formatBrl(initialCard.netAmountCents)} via Pix`}
            </button>
          </form>
        )}
      </section>
    </div>
  );
}
