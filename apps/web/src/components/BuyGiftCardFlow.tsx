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
import {
  CHURCH_AUDIENCE_OPTIONS,
  CUSTOM_CARD_COLORS,
  encodeCustomArtworkId,
  getArtworksForSection,
  getSectionTitle,
  type ChurchAudienceTab,
  type CustomCardArtwork,
  type SectionKey,
} from '../lib/card-designs';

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

async function resizeImageFileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Falha ao ler imagem.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Imagem inválida.'));
      img.onload = () => {
        const maxWidth = 720;
        const maxHeight = 540;
        let { width, height } = img;
        const scale = Math.min(1, maxWidth / width, maxHeight / height);
        width = Math.max(1, Math.round(width * scale));
        height = Math.max(1, Math.round(height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas indisponível.'));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', 0.84));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export function BuyGiftCardFlow({
  adapterMode,
}: {
  adapterMode: string;
  apiOnline: boolean;
  initialSummary: HomeWalletSummary | null;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [guideOpen, setGuideOpen] = useState(false);
  const [wizardStep, setWizardStep] = useState<0 | 1 | 2 | 3>(0);

  // Active Section + Personalized Card Artwork inside that section
  const [activeSection, setActiveSection] = useState<SectionKey>('aniversario');
  const [selectedArtworkId, setSelectedArtworkId] = useState<string>('aniv_classico');

  // "Personalize o seu" custom card designer state
  const [customDesignMode, setCustomDesignMode] = useState(false);
  const [customCardColor, setCustomCardColor] = useState('#0b2e2a');
  const [customCardTitle, setCustomCardTitle] = useState('Meu PixCard');
  const [customCardBadge, setCustomCardBadge] = useState('Exclusivo');

  // Smart Church Filter (3 tabs + specific quick chips — zero generic dropdowns)
  const [churchTab, setChurchTab] = useState<ChurchAudienceTab>('escola_sabatina');
  const [selectedChurchOptionId, setSelectedChurchOptionId] = useState<string>('es_adultos');

  // Optional custom message toggle
  const [customMessageEnabled, setCustomMessageEnabled] = useState(false);
  const [personalMessage, setPersonalMessage] = useState<string>('');

  // Optional photo or institutional logo + caption
  const [mediaEnabled, setMediaEnabled] = useState(false);
  const [mediaDataUrl, setMediaDataUrl] = useState<string | null>(null);
  const [mediaCaption, setMediaCaption] = useState<string>('');
  const [mediaUploading, setMediaUploading] = useState(false);

  const [netAmountCents, setNetAmountCents] = useState<number>(GIFT_NET_PRESETS_CENTS[0]);
  const [customReais, setCustomReais] = useState<string>('');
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

  function openSection(section: SectionKey, presetCents?: number) {
    const artworks = getArtworksForSection(section);
    setActiveSection(section);
    setSelectedArtworkId(artworks[0]!.id);
    setCustomDesignMode(false);
    setCustomCardTitle(getSectionTitle(section).split('—')[0]!.trim());
    setCustomCardBadge('Exclusivo');
    if (presetCents) {
      setCustomReais('');
      setNetAmountCents(presetCents);
    }
    if (section === 'igrejas') {
      setChurchTab('escola_sabatina');
      setSelectedChurchOptionId('es_adultos');
    }
    setCustomMessageEnabled(false);
    setPersonalMessage('');
    setMediaEnabled(false);
    setMediaDataUrl(null);
    setMediaCaption('');
    setErrorMessage(null);
    setWizardStep(1);
  }

  useEffect(() => {
    const igrejasParam = searchParams.get('igrejas');
    const temaParam = searchParams.get('tema');
    const novoParam = searchParams.get('novo');
    if (igrejasParam === '1') {
      openSection('igrejas');
      return;
    }
    if (temaParam && GIFT_CARD_THEMES.some((t) => t.id === temaParam)) {
      openSection(temaParam as GiftCardThemeId);
      return;
    }
    if (novoParam === '1') {
      openSection('aniversario');
    }
  }, [searchParams]);

  const sectionArtworks = useMemo(() => getArtworksForSection(activeSection), [activeSection]);

  const selectedArtwork: CustomCardArtwork = useMemo(() => {
    const base = sectionArtworks.find((a) => a.id === selectedArtworkId) ?? sectionArtworks[0]!;
    if (!customDesignMode) return base;
    return {
      ...base,
      id: encodeCustomArtworkId(customCardColor, customCardTitle, customCardBadge),
      title: customCardTitle.trim() || 'Meu PixCard',
      subtitle: 'Criado por você',
      badge: customCardBadge.trim() || 'Personalizado',
      background: customCardColor,
      accent: '#e2e8f0',
    };
  }, [sectionArtworks, selectedArtworkId, customDesignMode, customCardColor, customCardTitle, customCardBadge]);

  const selectedChurchOption = useMemo(() => {
    if (activeSection !== 'igrejas') return null;
    const list = CHURCH_AUDIENCE_OPTIONS[churchTab];
    return list.find((o) => o.id === selectedChurchOptionId) ?? list[0] ?? null;
  }, [activeSection, churchTab, selectedChurchOptionId]);

  // Final message sent to API: optional custom text if enabled & non-empty, otherwise clean card subtitle/default
  const effectiveMessage = useMemo(() => {
    if (customMessageEnabled && personalMessage.trim()) {
      return personalMessage.trim();
    }
    if (activeSection === 'igrejas' && selectedChurchOption) {
      return `${selectedChurchOption.detail} — ${selectedArtwork.defaultMessage}`;
    }
    return selectedArtwork.defaultMessage;
  }, [customMessageEnabled, personalMessage, activeSection, selectedChurchOption, selectedArtwork]);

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
          themeId: selectedArtwork.backendThemeId,
          artworkId: selectedArtwork.id,
          mediaDataUrl: mediaEnabled ? mediaDataUrl : null,
          mediaCaption: mediaEnabled && mediaCaption.trim() ? mediaCaption.trim() : null,
          personalMessage: effectiveMessage,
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

  // WIZARD MODE (Section-specific Personalized Cards + Smart Filter + Optional Message)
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
          <div style={{ textAlign: 'center' }}>
            <div style={{ fontSize: 14.5, fontWeight: 750 }}>{getSectionTitle(activeSection)}</div>
            <div style={{ fontSize: 11.5, color: '#6c827d' }}>
              {wizardStep === 1 ? 'Passo 1 de 3 • Cartão e valor' : wizardStep === 2 ? 'Passo 2 de 3 • Quem recebe' : 'Passo 3 de 3 • Finalizar Pix'}
            </div>
          </div>
          <span style={{ width: 38 }} />
        </div>

        <div className="step-dots" style={{ marginBottom: 14 }}>
          <div className="step-dot" data-done={wizardStep > 1} data-active={wizardStep === 1} />
          <div className="step-dot" data-done={wizardStep > 2} data-active={wizardStep === 2} />
          <div className="step-dot" data-active={wizardStep === 3} />
        </div>

        {/* Live WhatsApp Delivery Preview (Standard Photo Aspect + Value + Link Below) */}
        <div
          style={{
            borderRadius: 20,
            padding: 12,
            background: '#e7f0eb',
            border: '1px solid #d0e0d8',
            marginBottom: 14,
            display: 'grid',
            gap: 8,
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0 4px' }}>
            <span style={{ fontSize: 11.5, fontWeight: 750, color: '#065f46' }}>
              Prévia • Como vai chegar no WhatsApp
            </span>
            <span style={{ fontSize: 10.5, color: '#4b665f', fontWeight: 600 }}>Padrão WhatsApp</span>
          </div>

          <div
            style={{
              background: '#ffffff',
              borderRadius: 16,
              padding: 7,
              boxShadow: '0 4px 12px rgba(11, 46, 42, 0.08)',
              display: 'grid',
              gap: 8,
            }}
          >
            {/* Card Image Frame (4:3 / 16:10 WhatsApp standard photo frame) */}
            <div
              style={{
                borderRadius: 13,
                padding: 16,
                background: selectedArtwork.background,
                color: '#ffffff',
                display: 'grid',
                gap: 10,
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 11.5 }}>
                <strong>PixCard • {selectedArtwork.title}</strong>
                <span
                  style={{
                    background: 'rgba(0,0,0,0.24)',
                    color: selectedArtwork.accent,
                    padding: '2.5px 9px',
                    borderRadius: 999,
                    fontWeight: 700,
                    fontSize: 10.5,
                  }}
                >
                  {selectedArtwork.badge}
                </span>
              </div>

              {mediaEnabled && mediaDataUrl && (
                <div style={{ display: 'grid', gap: 4 }}>
                  <img
                    src={mediaDataUrl}
                    alt={mediaCaption || 'Foto ou logo do cartão'}
                    style={{
                      width: '100%',
                      maxHeight: 165,
                      objectFit: 'cover',
                      borderRadius: 11,
                      border: '1.5px solid rgba(255,255,255,0.26)',
                    }}
                  />
                  {mediaCaption.trim() && (
                    <div style={{ fontSize: 11.5, opacity: 0.94, fontWeight: 600 }}>{mediaCaption.trim()}</div>
                  )}
                </div>
              )}

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                <div style={{ fontSize: 28, fontWeight: 800, letterSpacing: '-0.02em' }}>{formatBrl(netAmountCents)}</div>
                <div style={{ fontSize: 11.5, opacity: 0.9 }}>
                  {activeSection === 'igrejas' && selectedChurchOption ? selectedChurchOption.label : '100% líquido via Pix'}
                </div>
              </div>
            </div>

            {/* WhatsApp Bubble Text + Link below the card */}
            <div style={{ padding: '2px 6px 4px', fontSize: 12.5, color: '#1f2937', lineHeight: 1.45 }}>
              <div>
                <strong>Olá, {recipientName.trim() || 'Presenteado'}!</strong> Você recebeu um PixCard de{' '}
                <strong>{formatBrl(netAmountCents)}</strong>.
              </div>
              {customMessageEnabled && personalMessage.trim() && (
                <div style={{ marginTop: 3, color: '#374151' }}>“{personalMessage.trim()}”</div>
              )}
              <div style={{ marginTop: 4, color: '#0284c7', fontWeight: 600, fontSize: 12 }}>
                pixcard.app/v/abrir-meu-presente
              </div>
              <div style={{ fontSize: 10.5, color: '#6b7280', marginTop: 2 }}>
                Toque no link para ver o cartão personalizado e resgatar via Pix.
              </div>
            </div>
          </div>
        </div>

        <form onSubmit={handleCreateOrder} className="surface-card" style={{ display: 'grid', gap: 16 }}>
          {wizardStep === 1 && (
            <>
              {/* Value Picker */}
              <div>
                <label className="clean-label">Quanto o presenteado vai receber</label>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 8 }}>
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
                <input
                  type="number"
                  min={20}
                  max={10000}
                  step={1}
                  placeholder="Ou digite outro valor (R$ 20 a R$ 10.000)"
                  value={customReais}
                  onChange={(e) => {
                    setCustomReais(e.target.value);
                    const parsed = Number.parseInt(e.target.value, 10);
                    if (Number.isInteger(parsed) && parsed >= 20 && parsed <= 10000) {
                      setNetAmountCents(parsed * 100);
                    }
                  }}
                  className="clean-input"
                  style={{ marginTop: 8 }}
                />
              </div>

              {/* Smart, Specific Church Filter (3 Focused Tabs + 1-Tap Chips) */}
              {activeSection === 'igrejas' && (
                <div
                  style={{
                    display: 'grid',
                    gap: 10,
                    padding: 13,
                    borderRadius: 16,
                    background: '#f3f6f5',
                    border: '1px solid #d7e3de',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <strong style={{ fontSize: 13.5, color: '#0b2e2a' }}>Para quem é a premiação?</strong>
                    <span
                      style={{
                        fontSize: 9,
                        fontWeight: 800,
                        textTransform: 'uppercase',
                        padding: '2px 7px',
                        borderRadius: 999,
                        background: '#059669',
                        color: '#ffffff',
                      }}
                    >
                      IASD
                    </span>
                  </div>

                  {/* 3-tab audience filter */}
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
                      gap: 4,
                      background: '#e3ece8',
                      padding: 3,
                      borderRadius: 12,
                    }}
                  >
                    {(
                      [
                        { id: 'escola_sabatina', label: 'Escola Sabatina' },
                        { id: 'departamentos', label: 'Departamentos' },
                        { id: 'convidados', label: 'Convidados' },
                      ] as const
                    ).map((t) => {
                      const active = churchTab === t.id;
                      return (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => {
                            setChurchTab(t.id);
                            const first = CHURCH_AUDIENCE_OPTIONS[t.id][0]!;
                            setSelectedChurchOptionId(first.id);
                            setSelectedArtworkId(first.artworkId);
                            if (customMessageEnabled) {
                              setPersonalMessage(first.suggestedMessage);
                            }
                          }}
                          style={{
                            border: 'none',
                            borderRadius: 9,
                            padding: '8px 4px',
                            fontSize: 11.5,
                            fontWeight: 700,
                            cursor: 'pointer',
                            background: active ? '#ffffff' : 'transparent',
                            color: active ? '#065f46' : '#425955',
                            boxShadow: active ? '0 1px 4px rgba(11,46,42,0.08)' : 'none',
                          }}
                        >
                          {t.label}
                        </button>
                      );
                    })}
                  </div>

                  {/* Specific 1-tap role/department chips */}
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 7 }}>
                    {CHURCH_AUDIENCE_OPTIONS[churchTab].map((opt) => {
                      const active = opt.id === selectedChurchOptionId;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => {
                            setSelectedChurchOptionId(opt.id);
                            setSelectedArtworkId(opt.artworkId);
                            if (customMessageEnabled) {
                              setPersonalMessage(opt.suggestedMessage);
                            }
                          }}
                          style={{
                            padding: '9px 10px',
                            borderRadius: 11,
                            border: active ? '1.5px solid #059669' : '1px solid #d5e0dc',
                            background: active ? '#e6f7f1' : '#ffffff',
                            color: active ? '#065f46' : '#0f1f1d',
                            textAlign: 'left',
                            cursor: 'pointer',
                          }}
                        >
                          <div style={{ fontSize: 12.5, fontWeight: 750 }}>{opt.label}</div>
                          <div style={{ fontSize: 10.5, color: '#5c726d', marginTop: 1 }}>{opt.detail}</div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Section-Specific Personalized Gift Cards + "Personalize o seu" */}
              <div>
                <label className="clean-label">Escolha o cartão personalizado</label>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 9 }}>
                  {sectionArtworks.map((art) => {
                    const active = !customDesignMode && art.id === selectedArtwork.id;
                    return (
                      <button
                        key={art.id}
                        type="button"
                        onClick={() => {
                          setCustomDesignMode(false);
                          setSelectedArtworkId(art.id);
                        }}
                        style={{
                          padding: 12,
                          borderRadius: 15,
                          background: art.background,
                          color: '#ffffff',
                          border: active ? '2.5px solid #059669' : '2px solid transparent',
                          textAlign: 'left',
                          cursor: 'pointer',
                          minHeight: 84,
                          display: 'flex',
                          flexDirection: 'column',
                          justifyContent: 'space-between',
                          boxShadow: active ? '0 0 0 2px #d1fae5' : 'none',
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 4 }}>
                          <span style={{ fontSize: 10, color: art.accent, fontWeight: 700 }}>{art.badge}</span>
                          {active && <span style={{ fontSize: 11, fontWeight: 800 }}>✓</span>}
                        </div>
                        <div>
                          <div style={{ fontSize: 13, fontWeight: 800 }}>{art.title}</div>
                          <div style={{ fontSize: 10.5, opacity: 0.86, marginTop: 2 }}>{art.subtitle}</div>
                        </div>
                      </button>
                    );
                  })}
                </div>

                {/* "+ Personalize o seu" Option */}
                <button
                  type="button"
                  onClick={() => setCustomDesignMode((v) => !v)}
                  style={{
                    marginTop: 10,
                    width: '100%',
                    padding: '13px 14px',
                    borderRadius: 15,
                    border: customDesignMode ? '2px solid #059669' : '1.5px dashed #9fb8b0',
                    background: customDesignMode ? '#e6f7f1' : '#f8faf9',
                    color: '#0b2e2a',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 10,
                    textAlign: 'left',
                    cursor: 'pointer',
                  }}
                >
                  <div>
                    <div style={{ fontSize: 13.5, fontWeight: 800 }}>
                      + Personalize o seu {customDesignMode ? '✓' : ''}
                    </div>
                    <div style={{ fontSize: 11.5, color: '#4b665f', marginTop: 2 }}>
                      Escolha cor de fundo, título próprio, selo e sua foto ou logo
                    </div>
                  </div>
                  <span style={{ fontSize: 16, fontWeight: 800, color: '#059669' }}>{customDesignMode ? '−' : '+'}</span>
                </button>

                {customDesignMode && (
                  <div
                    style={{
                      marginTop: 10,
                      padding: 13,
                      borderRadius: 15,
                      background: '#f3f6f5',
                      border: '1px solid #d5e2dd',
                      display: 'grid',
                      gap: 11,
                    }}
                  >
                    <div>
                      <label className="clean-label">Cor do seu cartão</label>
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 7 }}>
                        {CUSTOM_CARD_COLORS.map((swatch) => {
                          const active = customCardColor.toLowerCase() === swatch.hex.toLowerCase();
                          return (
                            <button
                              key={swatch.id}
                              type="button"
                              onClick={() => setCustomCardColor(swatch.hex)}
                              style={{
                                padding: '8px 4px',
                                borderRadius: 10,
                                background: swatch.hex,
                                color: '#ffffff',
                                border: active ? '2.5px solid #059669' : '1px solid rgba(0,0,0,0.12)',
                                fontSize: 11,
                                fontWeight: 700,
                                cursor: 'pointer',
                                boxShadow: active ? '0 0 0 2px #d1fae5' : 'none',
                              }}
                            >
                              {swatch.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 9 }}>
                      <div>
                        <label className="clean-label">Título do cartão</label>
                        <input
                          maxLength={48}
                          placeholder="Ex.: Parabéns!"
                          value={customCardTitle}
                          onChange={(e) => setCustomCardTitle(e.target.value)}
                          className="clean-input"
                          style={{ fontSize: 14 }}
                        />
                      </div>
                      <div>
                        <label className="clean-label">Selo (canto superior)</label>
                        <input
                          maxLength={24}
                          placeholder="Ex.: Exclusivo"
                          value={customCardBadge}
                          onChange={(e) => setCustomCardBadge(e.target.value)}
                          className="clean-input"
                          style={{ fontSize: 14 }}
                        />
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                      <label style={{ fontSize: 12, color: '#425955', fontWeight: 600 }}>
                        Ou escolher outra cor livre:
                      </label>
                      <input
                        type="color"
                        value={customCardColor}
                        onChange={(e) => setCustomCardColor(e.target.value)}
                        style={{
                          width: 42,
                          height: 30,
                          border: '1px solid #cdd9d4',
                          borderRadius: 8,
                          background: '#ffffff',
                          cursor: 'pointer',
                        }}
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Optional Photo or Institutional Logo + Caption */}
              <div
                style={{
                  padding: 12,
                  borderRadius: 14,
                  border: '1px solid #e3eae7',
                  background: '#fafcfb',
                  display: 'grid',
                  gap: 10,
                }}
              >
                <label
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 10,
                    cursor: 'pointer',
                  }}
                >
                  <div>
                    <div style={{ fontSize: 13.5, fontWeight: 700, color: '#0f1f1d' }}>
                      Incluir foto ou logo institucional
                    </div>
                    <div style={{ fontSize: 11.5, color: '#6c827d' }}>
                      Opcional — aparece no cartão enviado pelo WhatsApp e na abertura
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={mediaEnabled}
                    onChange={(e) => setMediaEnabled(e.target.checked)}
                    style={{ width: 19, height: 19, accentColor: '#059669' }}
                  />
                </label>

                {mediaEnabled && (
                  <div style={{ display: 'grid', gap: 9 }}>
                    <label
                      style={{
                        display: 'block',
                        padding: '11px 14px',
                        borderRadius: 12,
                        border: '1.5px dashed #9fb8b0',
                        background: '#ffffff',
                        textAlign: 'center',
                        fontSize: 13.5,
                        fontWeight: 700,
                        color: '#065f46',
                        cursor: 'pointer',
                      }}
                    >
                      {mediaUploading
                        ? 'Otimizando imagem...'
                        : mediaDataUrl
                          ? 'Trocar foto ou logo'
                          : 'Escolher foto ou logo da galeria'}
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        style={{ display: 'none' }}
                        onChange={async (e) => {
                          const file = e.target.files?.[0];
                          if (!file) return;
                          setMediaUploading(true);
                          setErrorMessage(null);
                          try {
                            const optimized = await resizeImageFileToDataUrl(file);
                            setMediaDataUrl(optimized);
                          } catch {
                            setErrorMessage('Não foi possível carregar essa imagem. Tente outra foto JPG ou PNG.');
                          } finally {
                            setMediaUploading(false);
                          }
                        }}
                      />
                    </label>

                    <div>
                      <label className="clean-label">Descrição da foto ou logo (opcional)</label>
                      <input
                        maxLength={120}
                        placeholder="Ex.: Igreja Adventista Central • Nossa equipe"
                        value={mediaCaption}
                        onChange={(e) => setMediaCaption(e.target.value)}
                        className="clean-input"
                        style={{ fontSize: 14 }}
                      />
                    </div>

                    {mediaDataUrl && (
                      <button
                        type="button"
                        onClick={() => {
                          setMediaDataUrl(null);
                          setMediaCaption('');
                        }}
                        style={{
                          border: 'none',
                          background: 'transparent',
                          color: '#be123c',
                          fontSize: 12,
                          fontWeight: 700,
                          textAlign: 'left',
                          cursor: 'pointer',
                          padding: 0,
                        }}
                      >
                        Remover imagem
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* Optional Custom Message */}
              <div
                style={{
                  padding: 12,
                  borderRadius: 14,
                  border: '1px solid #e3eae7',
                  background: '#fafcfb',
                  display: 'grid',
                  gap: 10,
                }}
              >
                <label
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 10,
                    cursor: 'pointer',
                  }}
                >
                  <div>
                    <div style={{ fontSize: 13.5, fontWeight: 700, color: '#0f1f1d' }}>
                      Adicionar mensagem personalizada
                    </div>
                    <div style={{ fontSize: 11.5, color: '#6c827d' }}>Opcional — se preferir, vai com o cartão limpo</div>
                  </div>
                  <input
                    type="checkbox"
                    checked={customMessageEnabled}
                    onChange={(e) => {
                      const next = e.target.checked;
                      setCustomMessageEnabled(next);
                      if (next && !personalMessage.trim()) {
                        setPersonalMessage(
                          selectedChurchOption?.suggestedMessage ?? selectedArtwork.defaultMessage,
                        );
                      }
                    }}
                    style={{ width: 19, height: 19, accentColor: '#059669' }}
                  />
                </label>

                {customMessageEnabled && (
                  <div style={{ display: 'grid', gap: 8 }}>
                    <textarea
                      rows={3}
                      maxLength={240}
                      placeholder="Escreva sua mensagem pessoal (opcional)..."
                      value={personalMessage}
                      onChange={(e) => setPersonalMessage(e.target.value)}
                      className="clean-input"
                      style={{ resize: 'none', fontSize: 14.5 }}
                    />
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <button
                        type="button"
                        onClick={() =>
                          setPersonalMessage(
                            selectedChurchOption?.suggestedMessage ?? selectedArtwork.defaultMessage,
                          )
                        }
                        style={{
                          border: 'none',
                          background: 'transparent',
                          color: '#059669',
                          fontSize: 12,
                          fontWeight: 700,
                          cursor: 'pointer',
                          padding: 0,
                        }}
                      >
                        Usar sugestão pronta
                      </button>
                      <button
                        type="button"
                        onClick={() => setPersonalMessage('')}
                        style={{
                          border: 'none',
                          background: 'transparent',
                          color: '#6c827d',
                          fontSize: 12,
                          fontWeight: 600,
                          cursor: 'pointer',
                          padding: 0,
                        }}
                      >
                        Limpar
                      </button>
                    </div>
                  </div>
                )}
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
                  <span style={{ fontSize: 14, color: '#425955' }}>Cartão escolhido</span>
                  <strong style={{ fontSize: 13.5 }}>{selectedArtwork.title}</strong>
                </div>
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

  // HOME — CLEAN, FOCUSED & CINEMATIC GUIDE EXPERIENCE
  return (
    <main>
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
        <button
          type="button"
          onClick={() => setGuideOpen(true)}
          aria-label="Como funciona e segurança"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
            padding: '8px 12px',
            borderRadius: 999,
            border: '1px solid #d5e2dd',
            background: '#ffffff',
            color: '#0b2e2a',
            fontSize: 12,
            fontWeight: 700,
            cursor: 'pointer',
          }}
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#059669" strokeWidth="2.2">
            <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
          </svg>
          <span>Como funciona</span>
        </button>
      </header>

      <section style={{ marginBottom: 4 }}>
        <button
          type="button"
          onClick={() => openSection('aniversario')}
          aria-label="Enviar um PixCard"
          style={{
            display: 'block',
            width: '100%',
            padding: 0,
            border: 'none',
            borderRadius: 24,
            overflow: 'hidden',
            background: '#092522',
            boxShadow: '0 14px 30px rgba(11, 46, 42, 0.18)',
            cursor: 'pointer',
          }}
        >
          <img
            src="/pixcard-hero.png?v=2"
            alt="Exemplo PixCard — Tainá Montanha — Você recebeu R$ 200,00"
            style={{
              display: 'block',
              width: '100%',
              height: 'auto',
              objectFit: 'cover',
            }}
          />
        </button>
      </section>

      <div className="section-header">
        <h2 className="section-title">Enviar em 1 toque</h2>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 8 }}>
        {GIFT_NET_PRESETS_CENTS.map((preset) => (
          <button
            key={preset}
            type="button"
            className="pill-choice"
            style={{ padding: '12px 4px', fontSize: 14 }}
            onClick={() => openSection('aniversario', preset)}
          >
            R$ {preset / 100}
          </button>
        ))}
      </div>

      {/* Fixed 2-Column Gift Card Themes Grid */}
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
            onClick={() => openSection(theme.id)}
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

        <button
          type="button"
          onClick={() => openSection('igrejas')}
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
            <span style={{ fontSize: 10.5, opacity: 0.92 }}>Igrejas</span>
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
            <div style={{ fontSize: 14, fontWeight: 800 }}>Líderes e convidados</div>
            <div style={{ fontSize: 11.5, opacity: 0.88, marginTop: 2 }}>Enviar →</div>
          </div>
        </button>
      </div>

      {/* Cinematic Floating Tab — How it works & Security Experience */}
      <button type="button" className="cinematic-guide-tab" onClick={() => setGuideOpen(true)}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 13 }}>
          <span
            style={{
              width: 42,
              height: 42,
              borderRadius: 14,
              background: 'rgba(110, 231, 183, 0.16)',
              border: '1px solid rgba(110, 231, 183, 0.32)',
              color: '#6ee7b7',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
              <path d="m9 12 2 2 4-4" />
            </svg>
          </span>
          <div>
            <div style={{ fontSize: 11, fontWeight: 700, color: '#6ee7b7', letterSpacing: 0.4, textTransform: 'uppercase' }}>
              Seguro e transparente
            </div>
            <div style={{ fontSize: 15.5, fontWeight: 800, marginTop: 2 }}>
              Como funciona o PixCard
            </div>
            <div style={{ fontSize: 12.5, color: 'rgba(255,255,255,0.78)', marginTop: 2 }}>
              Veja em 4 passos como protegemos seu presente
            </div>
          </div>
        </div>
        <span
          style={{
            width: 32,
            height: 32,
            borderRadius: 999,
            background: 'rgba(255,255,255,0.14)',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
          }}
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#ffffff" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round">
            <path d="m9 18 6-6-6-6" />
          </svg>
        </span>
      </button>

      {/* Dedicated Cinematic Modal explaining How It Works & Security */}
      {guideOpen && (
        <div
          className="guide-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Como funciona e segurança do PixCard"
          onClick={(e) => {
            if (e.target === e.currentTarget) setGuideOpen(false);
          }}
        >
          <div className="guide-sheet">
            <div className="guide-sheet-hero">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                  <span
                    style={{
                      width: 28,
                      height: 28,
                      borderRadius: 9,
                      background: 'rgba(110, 231, 183, 0.16)',
                      border: '1px solid rgba(110, 231, 183, 0.35)',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#6ee7b7" strokeWidth="2.3">
                      <path d="M12 2 22 12 12 22 2 12 12 2Z" />
                    </svg>
                  </span>
                  <strong style={{ fontSize: 14, letterSpacing: 0.2 }}>Segurança PixCard</strong>
                </div>
                <button
                  type="button"
                  aria-label="Fechar"
                  onClick={() => setGuideOpen(false)}
                  style={{
                    width: 32,
                    height: 32,
                    borderRadius: 999,
                    border: '1px solid rgba(255,255,255,0.2)',
                    background: 'rgba(255,255,255,0.1)',
                    color: '#ffffff',
                    fontSize: 17,
                    fontWeight: 700,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  ×
                </button>
              </div>
              <h2 style={{ margin: 0, fontSize: 22, fontWeight: 800, letterSpacing: '-0.02em', lineHeight: 1.2 }}>
                Seu presente via Pix, protegido do envio ao resgate
              </h2>
              <p style={{ margin: '8px 0 0', fontSize: 13.5, color: 'rgba(255,255,255,0.82)', lineHeight: 1.45 }}>
                Operação simples, transparente e com trava de titularidade no CPF de quem recebe.
              </p>
            </div>

            <div style={{ padding: 18, display: 'grid', gap: 10 }}>
              <div className="guide-step-card">
                <span className="guide-step-num">1</span>
                <div>
                  <div style={{ fontSize: 14, fontWeight: 750, color: '#0f1f1d' }}>Escolha e personalize</div>
                  <div style={{ fontSize: 12.5, color: '#425955', marginTop: 2, lineHeight: 1.45 }}>
                    Defina o valor líquido, escolha um cartão (ou personalize com cor, foto e mensagem) e pague o Pix com a taxa transparente por fora.
                  </div>
                </div>
              </div>

              <div className="guide-step-card">
                <span className="guide-step-num">2</span>
                <div>
                  <div style={{ fontSize: 14, fontWeight: 750, color: '#0f1f1d' }}>Envio automático pelo WhatsApp</div>
                  <div style={{ fontSize: 12.5, color: '#425955', marginTop: 2, lineHeight: 1.45 }}>
                    Assim que o Pix confirma — ou na data que você agendar — o presenteado recebe o cartão personalizado e o link seguro no WhatsApp.
                  </div>
                </div>
              </div>

              <div className="guide-step-card">
                <span className="guide-step-num">3</span>
                <div>
                  <div style={{ fontSize: 14, fontWeight: 750, color: '#0f1f1d' }}>Resgate blindado no CPF</div>
                  <div style={{ fontSize: 12.5, color: '#425955', marginTop: 2, lineHeight: 1.45 }}>
                    Quem recebe confirma nome, CPF, código de 6 dígitos no WhatsApp e informa a chave Pix. O pagamento só é liberado se a chave pertencer ao mesmo CPF.
                  </div>
                </div>
              </div>

              <div className="guide-step-card">
                <span className="guide-step-num">4</span>
                <div>
                  <div style={{ fontSize: 14, fontWeight: 750, color: '#0f1f1d' }}>Garantia de 30 dias</div>
                  <div style={{ fontSize: 12.5, color: '#425955', marginTop: 2, lineHeight: 1.45 }}>
                    Se o presente não for resgatado em até 30 dias, o valor integral volta automaticamente via Pix para quem comprou.
                  </div>
                </div>
              </div>

              <div style={{ display: 'grid', gap: 8, marginTop: 6 }}>
                <button
                  type="button"
                  className="btn-primary"
                  onClick={() => {
                    setGuideOpen(false);
                    openSection('aniversario');
                  }}
                >
                  Enviar meu primeiro PixCard →
                </button>
                <button type="button" className="btn-secondary" onClick={() => setGuideOpen(false)}>
                  Fechar
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
