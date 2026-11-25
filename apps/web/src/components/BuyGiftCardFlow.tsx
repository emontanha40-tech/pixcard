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

type PayerProfile = 'INDIVIDUAL' | 'COMPANY' | 'CHURCH';
type DeliveryMode = 'individual' | 'batch';

interface DictValidatedHolder {
  token: string;
  pixKey: string;
  holderName: string;
  cpfMasked: string;
  bankName: string;
}

interface BatchRecipientEntry {
  id: string;
  pixKey: string;
  dictValidation: DictValidatedHolder | null;
  validatingPixKey?: boolean;
  name: string;
  cpf: string;
  whatsapp: string;
  amountReais: string;
  message: string;
}

interface BatchDryRunReport {
  validCount: number;
  invalidCount: number;
  invalidRows: Array<{ lineNumber: number; errors: string[] }>;
  consolidatedPricing: { totalNetCents: number; totalFeeCents: number; totalGrossCents: number };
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

function maskCnpjInput(raw: string): string {
  const d = raw.replace(/\D/g, '').slice(0, 14);
  if (d.length <= 2) return d;
  if (d.length <= 5) return `${d.slice(0, 2)}.${d.slice(2)}`;
  if (d.length <= 8) return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5)}`;
  if (d.length <= 12) return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8)}`;
  return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}`;
}

function maskCpfOrCnpjInput(raw: string): string {
  const d = raw.replace(/\D/g, '');
  return d.length > 11 ? maskCnpjInput(d) : maskCpfInput(d);
}

function maskPhoneInput(raw: string): string {
  const d = raw.replace(/\D/g, '').slice(0, 11);
  if (d.length <= 2) return d;
  if (d.length <= 7) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
}

function createEmptyBatchRecipient(defaultAmountReais: string): BatchRecipientEntry {
  return {
    id: `rec_${Math.random().toString(36).slice(2, 9)}`,
    pixKey: '',
    dictValidation: null,
    name: '',
    cpf: '',
    whatsapp: '',
    amountReais: defaultAmountReais,
    message: '',
  };
}

function sanitizeCsvField(value: string): string {
  return value.replace(/[;\r\n]+/g, ' ').trim();
}

function buildCsvFromBatchRecipients(
  recipients: BatchRecipientEntry[],
  themeId: GiftCardThemeId,
  fallbackMessage: string,
): string {
  const header = 'nome;cpf;whatsapp;valor_reais;tema;mensagem';
  const rows = recipients.map((r) => {
    const cleanedReais = r.amountReais.replace(/[^\d.,]/g, '').trim() || '0';
    const msg = r.message.trim() || fallbackMessage;
    const cpfOrDictToken = r.dictValidation ? `dict:${r.dictValidation.token}` : r.cpf.replace(/\D/g, '');
    const resolvedName = r.name.trim() || r.dictValidation?.holderName || '';
    return [
      sanitizeCsvField(resolvedName),
      cpfOrDictToken,
      sanitizeCsvField(r.whatsapp),
      cleanedReais.includes(',') || cleanedReais.includes('.') ? cleanedReais.replace('.', ',') : `${cleanedReais},00`,
      themeId,
      sanitizeCsvField(msg),
    ].join(';');
  });
  return [header, ...rows].join('\n');
}

function parseCsvToBatchRecipients(rawCsv: string, defaultAmountReais: string): BatchRecipientEntry[] {
  const lines = rawCsv
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return [];
  const startIdx = lines[0]!.toLowerCase().includes('nome') && lines[0]!.toLowerCase().includes('cpf') ? 1 : 0;
  const parsed: BatchRecipientEntry[] = [];
  for (let i = startIdx; i < lines.length; i++) {
    const sep = lines[i]!.includes(';') ? ';' : ',';
    const cols = lines[i]!.split(sep).map((c) => c.trim());
    if (cols.length < 3) continue;
    parsed.push({
      id: `imp_${i}_${Math.random().toString(36).slice(2, 7)}`,
      pixKey: '',
      dictValidation: null,
      name: cols[0] ?? '',
      cpf: maskCpfInput(cols[1] ?? ''),
      whatsapp: maskPhoneInput(cols[2] ?? ''),
      amountReais: (cols[3] ?? defaultAmountReais).replace(',00', '').replace('.00', ''),
      message: cols[5] ?? '',
    });
  }
  return parsed;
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

  // Active Section + Live Inline Card Personalization (directly linked to Preview)
  const [activeSection, setActiveSection] = useState<SectionKey>('aniversario');
  const [selectedArtworkId, setSelectedArtworkId] = useState<string>('aniv_classico');

  // Direct inline card overrides (null color = keep preset gradient; editing title/badge/color updates preview live)
  const [customCardColor, setCustomCardColor] = useState<string | null>(null);
  const [customCardTitle, setCustomCardTitle] = useState<string>('Parabéns Clássico');
  const [customCardBadge, setCustomCardBadge] = useState<string>('Aniversário');

  // Smart Church Filter (3 tabs + specific quick chips — zero generic dropdowns)
  const [churchTab, setChurchTab] = useState<ChurchAudienceTab>('escola_sabatina');
  const [selectedChurchOptionId, setSelectedChurchOptionId] = useState<string>('es_adultos');

  // Direct optional custom message (no checkbox friction — live on preview as you type)
  const [personalMessage, setPersonalMessage] = useState<string>('');

  // Direct optional photo or institutional logo + caption
  const [mediaDataUrl, setMediaDataUrl] = useState<string | null>(null);
  const [mediaCaption, setMediaCaption] = useState<string>('');
  const [mediaUploading, setMediaUploading] = useState(false);

  const [netAmountCents, setNetAmountCents] = useState<number>(GIFT_NET_PRESETS_CENTS[0]);
  const [customReais, setCustomReais] = useState<string>('');

  // Step 2 secondary mode: Individual vs Envio em Lote (unlocked after card personalization!)
  const [deliveryMode, setDeliveryMode] = useState<DeliveryMode>('individual');

  // Individual recipient fields (Pix Key DICT validation primary + optional manual fallback)
  const [recipientPixKey, setRecipientPixKey] = useState<string>('');
  const [recipientDictValidation, setRecipientDictValidation] = useState<DictValidatedHolder | null>(null);
  const [validatingRecipientPix, setValidatingRecipientPix] = useState<boolean>(false);
  const [manualRecipientMode, setManualRecipientMode] = useState<boolean>(false);
  const [recipientName, setRecipientName] = useState<string>('');
  const [recipientCpf, setRecipientCpf] = useState<string>('');
  const [recipientWhatsapp, setRecipientWhatsapp] = useState<string>('');
  const [scheduleEnabled, setScheduleEnabled] = useState<boolean>(false);
  const [scheduledAtLocal, setScheduledAtLocal] = useState<string>('');

  // Batch recipients state (Envio em Lote inside Cartões Temáticos flow)
  const [batchRecipients, setBatchRecipients] = useState<BatchRecipientEntry[]>([
    createEmptyBatchRecipient(String(GIFT_NET_PRESETS_CENTS[0] / 100)),
  ]);
  const [showCsvImport, setShowCsvImport] = useState(false);
  const [rawCsvImport, setRawCsvImport] = useState('');
  const [batchDryRun, setBatchDryRun] = useState<BatchDryRunReport | null>(null);
  const [validatingBatch, setValidatingBatch] = useState(false);

  // Step 3 sender / payer & NFS-e registration state (supports Pessoa Física, Empresa & Igreja)
  const [payerProfile, setPayerProfile] = useState<PayerProfile>('INDIVIDUAL');
  const [buyerName, setBuyerName] = useState<string>('');
  const [buyerDocument, setBuyerDocument] = useState<string>('');
  const [buyerWhatsapp, setBuyerWhatsapp] = useState<string>('');
  const [useSameDataForInvoice, setUseSameDataForInvoice] = useState<boolean>(true);
  const [invoiceName, setInvoiceName] = useState<string>('');
  const [invoiceDocument, setInvoiceDocument] = useState<string>('');
  const [invoiceEmail, setInvoiceEmail] = useState<string>('');
  const [lgpdAccepted, setLgpdAccepted] = useState<boolean>(true);

  const [submitting, setSubmitting] = useState(false);
  const [simulating, setSimulating] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [order, setOrder] = useState<CreatedOrderView | null>(null);
  const [copied, setCopied] = useState(false);

  function openSection(section: SectionKey, presetCents?: number, openCustom?: boolean) {
    const artworks = getArtworksForSection(section);
    const firstArt = artworks[0]!;
    const initialCents = presetCents ?? netAmountCents;
    setActiveSection(section);
    setSelectedArtworkId(firstArt.id);
    if (openCustom) {
      setCustomCardColor('#0b2e2a');
      setCustomCardTitle('Meu PixCard');
      setCustomCardBadge('Exclusivo');
    } else {
      setCustomCardColor(null);
      setCustomCardTitle(firstArt.title);
      setCustomCardBadge(firstArt.badge);
    }
    if (presetCents) {
      setCustomReais('');
      setNetAmountCents(presetCents);
    }
    if (section === 'igrejas') {
      setChurchTab('escola_sabatina');
      setSelectedChurchOptionId('es_adultos');
      setPayerProfile('CHURCH');
    } else if (section === 'metas') {
      setPayerProfile('COMPANY');
    } else {
      setPayerProfile('INDIVIDUAL');
    }
    setDeliveryMode('individual');
    setRecipientPixKey('');
    setRecipientDictValidation(null);
    setManualRecipientMode(false);
    setBatchRecipients([createEmptyBatchRecipient(String(Math.round(initialCents / 100)))]);
    setBatchDryRun(null);
    setShowCsvImport(false);
    setRawCsvImport('');
    setPersonalMessage('');
    setMediaDataUrl(null);
    setMediaCaption('');
    setErrorMessage(null);
    setWizardStep(1);
  }

  useEffect(() => {
    const igrejasParam = searchParams.get('igrejas');
    const temaParam = searchParams.get('tema');
    const novoParam = searchParams.get('novo');
    const customParam = searchParams.get('custom') === '1';
    if (igrejasParam === '1') {
      openSection('igrejas', undefined, customParam);
      return;
    }
    if (temaParam && GIFT_CARD_THEMES.some((t) => t.id === temaParam)) {
      openSection(temaParam as GiftCardThemeId, undefined, customParam);
      return;
    }
    if (novoParam === '1') {
      openSection('aniversario', undefined, customParam);
    }
  }, [searchParams]);

  const sectionArtworks = useMemo(() => getArtworksForSection(activeSection), [activeSection]);

  const selectedArtwork: CustomCardArtwork = useMemo(() => {
    const base = sectionArtworks.find((a) => a.id === selectedArtworkId) ?? sectionArtworks[0]!;
    const trimmedTitle = customCardTitle.trim();
    const trimmedBadge = customCardBadge.trim();
    const hasCustomText =
      (trimmedTitle !== '' && trimmedTitle !== base.title) ||
      (trimmedBadge !== '' && trimmedBadge !== base.badge);
    const hasCustomColor = Boolean(customCardColor);

    if (!hasCustomColor && !hasCustomText) {
      return base;
    }

    const finalTitle = trimmedTitle || base.title;
    const finalBadge = trimmedBadge || base.badge;
    const bgRef = customCardColor ?? `@${base.id}`;
    return {
      ...base,
      id: encodeCustomArtworkId(bgRef, finalTitle, finalBadge),
      title: finalTitle,
      subtitle: 'Personalizado por você',
      badge: finalBadge,
      background: customCardColor ?? base.background,
      accent: customCardColor ? '#e2e8f0' : base.accent,
    };
  }, [sectionArtworks, selectedArtworkId, customCardColor, customCardTitle, customCardBadge]);

  const selectedChurchOption = useMemo(() => {
    if (activeSection !== 'igrejas') return null;
    const list = CHURCH_AUDIENCE_OPTIONS[churchTab];
    return list.find((o) => o.id === selectedChurchOptionId) ?? list[0] ?? null;
  }, [activeSection, churchTab, selectedChurchOptionId]);

  // Final message sent to API: custom text if typed, otherwise clean card subtitle/default
  const effectiveMessage = useMemo(() => {
    if (personalMessage.trim()) {
      return personalMessage.trim();
    }
    if (activeSection === 'igrejas' && selectedChurchOption) {
      return `${selectedChurchOption.detail} — ${selectedArtwork.defaultMessage}`;
    }
    return selectedArtwork.defaultMessage;
  }, [personalMessage, activeSection, selectedChurchOption, selectedArtwork]);

  const feeCents = DEFAULT_PLATFORM_FEE_CENTS;
  const grossAmountCents = netAmountCents + feeCents;
  const isJuridica = payerProfile === 'COMPANY' || payerProfile === 'CHURCH';

  const batchTotals = useMemo(() => {
    let totalNetCents = 0;
    let validValueCount = 0;
    for (const r of batchRecipients) {
      const normalized = r.amountReais.replace(',', '.').trim();
      const parsed = Number(normalized);
      if (Number.isFinite(parsed) && parsed >= 20) {
        totalNetCents += Math.round(parsed * 100);
        validValueCount += 1;
      }
    }
    const totalFeeCents = validValueCount * DEFAULT_PLATFORM_FEE_CENTS;
    return {
      count: batchRecipients.length,
      totalNetCents,
      totalFeeCents,
      totalGrossCents: totalNetCents + totalFeeCents,
    };
  }, [batchRecipients]);

  function switchToBatchMode(seedFromIndividual?: boolean) {
    const defaultReais = String(Math.round(netAmountCents / 100));
    setDeliveryMode('batch');
    setErrorMessage(null);
    setBatchDryRun(null);
    setBatchRecipients((prev) => {
      const hasAnyTyped = prev.some((r) => r.name.trim() || r.cpf.trim() || r.whatsapp.trim());
      if (hasAnyTyped) {
        return seedFromIndividual ? [...prev, createEmptyBatchRecipient(defaultReais)] : prev;
      }
      if (recipientName.trim() || recipientCpf.trim() || recipientWhatsapp.trim() || recipientDictValidation) {
        return [
          {
            id: prev[0]?.id ?? `rec_${Math.random().toString(36).slice(2, 9)}`,
            pixKey: recipientPixKey,
            dictValidation: recipientDictValidation,
            name: recipientName,
            cpf: recipientCpf,
            whatsapp: recipientWhatsapp,
            amountReais: defaultReais,
            message: '',
          },
          createEmptyBatchRecipient(defaultReais),
        ];
      }
      return [createEmptyBatchRecipient(defaultReais), createEmptyBatchRecipient(defaultReais)];
    });
  }

  function updateBatchRecipient(id: string, patch: Partial<BatchRecipientEntry>) {
    setBatchRecipients((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));
    setBatchDryRun(null);
  }

  function addBatchRecipient() {
    const defaultReais = String(Math.round(netAmountCents / 100));
    setBatchRecipients((prev) => [...prev, createEmptyBatchRecipient(defaultReais)]);
    setBatchDryRun(null);
  }

  function removeBatchRecipient(id: string) {
    setBatchRecipients((prev) => (prev.length > 1 ? prev.filter((r) => r.id !== id) : prev));
    setBatchDryRun(null);
  }

  function handleImportCsvText(text: string) {
    const defaultReais = String(Math.round(netAmountCents / 100));
    const imported = parseCsvToBatchRecipients(text, defaultReais);
    if (imported.length === 0) {
      setErrorMessage('Nenhuma linha válida encontrada na planilha importada.');
      return;
    }
    setBatchRecipients(imported);
    setRawCsvImport('');
    setShowCsvImport(false);
    setErrorMessage(null);
    setBatchDryRun(null);
  }

  async function handleLookupIndividualPixKey() {
    const cleaned = recipientPixKey.trim();
    if (cleaned.length < 5) {
      setErrorMessage('Informe uma chave Pix válida (CPF, celular, e-mail ou chave aleatória).');
      return;
    }
    setErrorMessage(null);
    setValidatingRecipientPix(true);
    try {
      const res = await fetch('/api/dict/lookup', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ pixKey: cleaned }),
      });
      const data = (await res.json()) as {
        found?: boolean;
        dictValidationToken?: string;
        holderName?: string;
        cpfMasked?: string;
        bankName?: string;
        detectedWhatsapp?: string | null;
        message?: string;
      };
      if (!res.ok || !data.found || !data.dictValidationToken) {
        setRecipientDictValidation(null);
        setErrorMessage(data.message ?? 'Não encontramos essa chave Pix no DICT. Confira ou informe manualmente.');
        return;
      }
      const verified: DictValidatedHolder = {
        token: data.dictValidationToken,
        pixKey: cleaned,
        holderName: data.holderName ?? 'Titular validado via Pix',
        cpfMasked: data.cpfMasked ?? '***.***.***-**',
        bankName: data.bankName ?? 'Instituição Pix',
      };
      setRecipientDictValidation(verified);
      setManualRecipientMode(false);
      if (verified.holderName) {
        setRecipientName(verified.holderName);
      }
      if (data.detectedWhatsapp && !recipientWhatsapp.trim()) {
        setRecipientWhatsapp(maskPhoneInput(data.detectedWhatsapp));
      }
    } catch {
      setErrorMessage('Falha ao consultar a chave Pix. Tente novamente.');
    } finally {
      setValidatingRecipientPix(false);
    }
  }

  async function handleLookupBatchPixKey(id: string, pixKey: string) {
    const cleaned = pixKey.trim();
    if (cleaned.length < 5) {
      setErrorMessage('Informe uma chave Pix válida para validar o titular.');
      return;
    }
    setErrorMessage(null);
    updateBatchRecipient(id, { validatingPixKey: true });
    try {
      const res = await fetch('/api/dict/lookup', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ pixKey: cleaned }),
      });
      const data = (await res.json()) as {
        found?: boolean;
        dictValidationToken?: string;
        holderName?: string;
        cpfMasked?: string;
        bankName?: string;
        detectedWhatsapp?: string | null;
        message?: string;
      };
      if (!res.ok || !data.found || !data.dictValidationToken) {
        updateBatchRecipient(id, { dictValidation: null, validatingPixKey: false });
        setErrorMessage(data.message ?? 'Chave Pix não encontrada no DICT.');
        return;
      }
      const verified: DictValidatedHolder = {
        token: data.dictValidationToken,
        pixKey: cleaned,
        holderName: data.holderName ?? 'Titular validado via Pix',
        cpfMasked: data.cpfMasked ?? '***.***.***-**',
        bankName: data.bankName ?? 'Instituição Pix',
      };
      setBatchRecipients((prev) =>
        prev.map((r) => {
          if (r.id !== id) return r;
          return {
            ...r,
            validatingPixKey: false,
            dictValidation: verified,
            name: verified.holderName || r.name,
            whatsapp: !r.whatsapp.trim() && data.detectedWhatsapp ? maskPhoneInput(data.detectedWhatsapp) : r.whatsapp,
          };
        }),
      );
      setBatchDryRun(null);
    } catch {
      updateBatchRecipient(id, { validatingPixKey: false });
      setErrorMessage('Falha ao consultar a chave Pix no DICT.');
    }
  }

  async function handleBatchDryRun() {
    setErrorMessage(null);
    setValidatingBatch(true);
    try {
      const csvContent = buildCsvFromBatchRecipients(
        batchRecipients,
        selectedArtwork.backendThemeId,
        effectiveMessage,
      );
      const res = await fetch('/api/batches/dry-run', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ csvContent }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMessage(data.message ?? 'Erro ao validar os presenteados.');
        return;
      }
      setBatchDryRun(data);
    } finally {
      setValidatingBatch(false);
    }
  }

  useEffect(() => {
    if (!order) return;
    const shouldPoll =
      order.status === 'PENDING_PAYMENT' ||
      (order.status === 'PAID' && order.giftCards.some((gc) => gc.status === 'AVAILABLE' && !gc.dispatchedAt));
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
      const invoicePayload = useSameDataForInvoice
        ? { useBuyerData: true }
        : {
            useBuyerData: false,
            name: invoiceName,
            document: invoiceDocument,
            email: invoiceEmail,
          };

      if (deliveryMode === 'batch') {
        const csvContent = buildCsvFromBatchRecipients(
          batchRecipients,
          selectedArtwork.backendThemeId,
          effectiveMessage,
        );
        const res = await fetch('/api/batches', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'idempotency-key': `web-batch-${crypto.randomUUID()}`,
          },
          body: JSON.stringify({
            organizationType: payerProfile,
            fileName: `lote-${selectedArtwork.backendThemeId}-${payerProfile.toLowerCase()}.csv`,
            csvContent,
            artworkId: selectedArtwork.id,
            mediaDataUrl: mediaDataUrl,
            mediaCaption: mediaDataUrl && mediaCaption.trim() ? mediaCaption.trim() : null,
            buyer: {
              name: buyerName,
              document: buyerDocument,
              whatsapp: buyerWhatsapp,
            },
            invoice: invoicePayload,
          }),
        });
        const data = (await res.json()) as { order?: CreatedOrderView; message?: string; error?: string };
        if (!res.ok || !data.order) {
          setErrorMessage(data.message ?? data.error ?? 'Verifique os dados do lote e tente novamente.');
          return;
        }
        setOrder(data.order);
        router.refresh();
        return;
      }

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
          mediaDataUrl: mediaDataUrl,
          mediaCaption: mediaDataUrl && mediaCaption.trim() ? mediaCaption.trim() : null,
          personalMessage: effectiveMessage,
          scheduledAt: scheduleEnabled && scheduledAtLocal ? new Date(scheduledAtLocal).toISOString() : null,
          buyer: {
            name: buyerName,
            cpf: buyerDocument,
            document: buyerDocument,
            whatsapp: buyerWhatsapp,
          },
          invoice: invoicePayload,
          recipient: {
            name: recipientName.trim() || recipientDictValidation?.holderName || '',
            ...(recipientDictValidation
              ? { dictValidationToken: recipientDictValidation.token }
              : { cpf: recipientCpf }),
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
    const isPaid = order.status === 'PAID';
    const isBatchOrder = order.giftCards.length > 1;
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
              <div className="brand-tag">
                {isPaid ? (isBatchOrder ? 'Lote liberado' : 'Cartão liberado') : 'Pagamento Pix'}
              </div>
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

          {order.giftCards.length > 0 && (
            <div style={{ display: 'grid', gap: 10 }}>
              {order.giftCards.length > 1 && (
                <div style={{ fontSize: 13, fontWeight: 750, color: '#0b2e2a' }}>
                  Cartões do lote ({order.giftCards.length} presenteados)
                </div>
              )}
              {order.giftCards.map((gc) => (
                <div key={gc.id} className="summary-list">
                  <div className="summary-row">
                    <div>
                      <div style={{ fontSize: 14.5, fontWeight: 700 }}>{gc.recipientMasked.name}</div>
                      <div style={{ fontSize: 12.5, color: '#6c827d', marginTop: 2 }}>
                        CPF {gc.recipientMasked.cpf} • {gc.recipientMasked.whatsapp}
                      </div>
                    </div>
                  </div>
                  <div className="summary-row">
                    <span style={{ fontSize: 13.5, color: '#425955' }}>
                      {gc.dispatchedAt
                        ? 'Cartão enviado no WhatsApp do presenteado'
                        : gc.status === 'PAID_SCHEDULED'
                          ? `Agendado para ${new Date(gc.scheduledAt!).toLocaleString('pt-BR')}`
                          : gc.status === 'AVAILABLE'
                            ? 'Enviando cartão no WhatsApp...'
                            : 'O cartão será enviado assim que o Pix confirmar'}
                    </span>
                  </div>
                  {gc.mockUnboxingPath && isPaid && (
                    <div style={{ padding: '10px 14px' }}>
                      <Link
                        href={gc.mockUnboxingPath}
                        className="btn-primary"
                        style={{ textAlign: 'center', textDecoration: 'none', display: 'block', padding: '11px 14px', fontSize: 14 }}
                      >
                        Abrir Cartão Digital ({gc.recipientMasked.name}) →
                      </Link>
                    </div>
                  )}
                </div>
              ))}
            </div>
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
              {wizardStep === 1
                ? 'Passo 1 de 3 • Personalize o cartão'
                : wizardStep === 2
                  ? deliveryMode === 'batch'
                    ? 'Passo 2 de 3 • Envio em Lote'
                    : 'Passo 2 de 3 • Quem vai receber'
                  : 'Passo 3 de 3 • Cadastro & Finalizar Pix'}
            </div>
          </div>
          <span style={{ width: 38 }} />
        </div>

        <div className="step-dots" style={{ marginBottom: 14 }}>
          <div className="step-dot" data-done={wizardStep > 1} data-active={wizardStep === 1} />
          <div className="step-dot" data-done={wizardStep > 2} data-active={wizardStep === 2} />
          <div className="step-dot" data-active={wizardStep === 3} />
        </div>

        {/* Live Sticky WhatsApp Delivery Preview (stays visible while editing directly below!) */}
        <div
          style={{
            position: wizardStep === 1 ? 'sticky' : 'static',
            top: 8,
            zIndex: 15,
            borderRadius: 20,
            padding: 10,
            background: '#e7f0eb',
            border: '1px solid #d0e0d8',
            marginBottom: 12,
            boxShadow: wizardStep === 1 ? '0 8px 20px rgba(11, 46, 42, 0.12)' : 'none',
            display: 'grid',
            gap: 6,
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0 4px' }}>
            <span style={{ fontSize: 11, fontWeight: 750, color: '#065f46' }}>
              Prévia ao vivo • Padrão WhatsApp
            </span>
            <span style={{ fontSize: 10.5, color: '#4b665f', fontWeight: 600 }}>Edite abaixo</span>
          </div>

          <div
            style={{
              background: '#ffffff',
              borderRadius: 15,
              padding: 7,
              boxShadow: '0 4px 12px rgba(11, 46, 42, 0.08)',
              display: 'grid',
              gap: 7,
            }}
          >
            {/* Card Image Frame */}
            <div
              style={{
                borderRadius: 12,
                padding: '13px 15px',
                background: selectedArtwork.background,
                color: '#ffffff',
                display: 'grid',
                gap: 7,
                transition: 'background 0.2s ease',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, fontSize: 11.5 }}>
                <strong style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  PixCard • {selectedArtwork.title}
                </strong>
                <span
                  style={{
                    background: 'rgba(0,0,0,0.24)',
                    color: selectedArtwork.accent,
                    padding: '2.5px 9px',
                    borderRadius: 999,
                    fontWeight: 700,
                    fontSize: 10.5,
                    flexShrink: 0,
                  }}
                >
                  {selectedArtwork.badge}
                </span>
              </div>

              {mediaDataUrl && (
                <div style={{ display: 'grid', gap: 3 }}>
                  <img
                    src={mediaDataUrl}
                    alt={mediaCaption || 'Foto ou logo do cartão'}
                    style={{
                      width: '100%',
                      maxHeight: 120,
                      objectFit: 'cover',
                      borderRadius: 10,
                      border: '1.5px solid rgba(255,255,255,0.26)',
                    }}
                  />
                  {mediaCaption.trim() && (
                    <div style={{ fontSize: 11, opacity: 0.94, fontWeight: 600 }}>{mediaCaption.trim()}</div>
                  )}
                </div>
              )}

              {(deliveryMode === 'batch' ? batchRecipients[0]?.name.trim() : recipientName.trim()) && (
                <div style={{ lineHeight: 1.2 }}>
                  <div style={{ fontSize: 15, fontWeight: 800 }}>
                    {deliveryMode === 'batch' ? batchRecipients[0]?.name.trim() : recipientName.trim()}
                  </div>
                  <div style={{ fontSize: 10.5, opacity: 0.85, marginTop: 1 }}>Você recebeu</div>
                </div>
              )}

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                <div style={{ fontSize: 26, fontWeight: 800, letterSpacing: '-0.02em' }}>{formatBrl(netAmountCents)}</div>
                <div style={{ fontSize: 11, opacity: 0.9 }}>
                  {activeSection === 'igrejas' && selectedChurchOption ? selectedChurchOption.label : '100% líquido via Pix'}
                </div>
              </div>
            </div>

            {/* Compact WhatsApp Bubble Text + Link below the card */}
            <div style={{ padding: '1px 5px 2px', fontSize: 12, color: '#1f2937', lineHeight: 1.4 }}>
              <div>
                <strong>
                  Olá,{' '}
                  {(deliveryMode === 'batch' ? batchRecipients[0]?.name.trim() : recipientName.trim()) ||
                    'Presenteado'}
                  !
                </strong>{' '}
                Você recebeu um PixCard de <strong>{formatBrl(netAmountCents)}</strong>.
              </div>
              {personalMessage.trim() && (
                <div style={{ marginTop: 2, color: '#374151' }}>“{personalMessage.trim()}”</div>
              )}
              <div style={{ marginTop: 3, color: '#0284c7', fontWeight: 600, fontSize: 11.5 }}>
                pixcard.app/v/abrir-meu-presente
              </div>
            </div>
          </div>
        </div>

        <form onSubmit={handleCreateOrder} className="surface-card" style={{ display: 'grid', gap: 14 }}>
          {wizardStep === 1 && (
            <>
              {/* DIRECT INLINE PERSONALIZATION RIGHT BELOW THE CARD (linked live to preview!) */}
              <div style={{ display: 'grid', gap: 11 }}>
                {/* 1. Card Color Swatches (1-tap live preview) */}
                <div>
                  <label className="clean-label">Cor do cartão</label>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      aria-label="Cor original do tema"
                      title="Original do tema"
                      onClick={() => setCustomCardColor(null)}
                      style={{
                        width: 32,
                        height: 32,
                        borderRadius: 999,
                        background:
                          (sectionArtworks.find((a) => a.id === selectedArtworkId) ?? sectionArtworks[0]!).background,
                        border: customCardColor === null ? '2.5px solid #059669' : '1.5px solid rgba(0,0,0,0.16)',
                        boxShadow: customCardColor === null ? '0 0 0 2px #d1fae5' : 'none',
                        cursor: 'pointer',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        color: '#ffffff',
                        fontSize: 11,
                        fontWeight: 800,
                      }}
                    >
                      {customCardColor === null ? '✓' : ''}
                    </button>
                    {CUSTOM_CARD_COLORS.map((swatch) => {
                      const active = customCardColor?.toLowerCase() === swatch.hex.toLowerCase();
                      return (
                        <button
                          key={swatch.id}
                          type="button"
                          aria-label={swatch.label}
                          title={swatch.label}
                          onClick={() => setCustomCardColor(swatch.hex)}
                          style={{
                            width: 32,
                            height: 32,
                            borderRadius: 999,
                            background: swatch.hex,
                            border: active ? '2.5px solid #059669' : '1.5px solid rgba(0,0,0,0.14)',
                            boxShadow: active ? '0 0 0 2px #d1fae5' : 'none',
                            cursor: 'pointer',
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            color: '#ffffff',
                            fontSize: 11,
                            fontWeight: 800,
                          }}
                        >
                          {active ? '✓' : ''}
                        </button>
                      );
                    })}
                    <label
                      title="Outra cor"
                      style={{
                        width: 32,
                        height: 32,
                        borderRadius: 999,
                        border: '1.5px dashed #86a69d',
                        background: '#ffffff',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        cursor: 'pointer',
                        fontSize: 14,
                        fontWeight: 800,
                        color: '#065f46',
                        overflow: 'hidden',
                        position: 'relative',
                      }}
                    >
                      +
                      <input
                        type="color"
                        aria-label="Escolher outra cor"
                        value={customCardColor ?? '#0b2e2a'}
                        onChange={(e) => setCustomCardColor(e.target.value)}
                        style={{
                          position: 'absolute',
                          inset: 0,
                          opacity: 0,
                          cursor: 'pointer',
                          width: '100%',
                          height: '100%',
                        }}
                      />
                    </label>
                  </div>
                </div>

                {/* 2. Recipient Name directly on the card (syncs to Preview + Step 2!) */}
                <div>
                  <label className="clean-label">Nome no cartão (opcional)</label>
                  <input
                    maxLength={80}
                    placeholder="Ex.: Tainá Montanha"
                    value={recipientName}
                    onChange={(e) => setRecipientName(e.target.value)}
                    className="clean-input"
                  />
                </div>

                {/* 3. Card Title & Badge (live side-by-side) */}
                <div style={{ display: 'grid', gridTemplateColumns: '1.35fr 1fr', gap: 9 }}>
                  <div>
                    <label className="clean-label">Escrita / Título no cartão</label>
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
                    <label className="clean-label">Selo (canto)</label>
                    <input
                      maxLength={24}
                      placeholder="Ex.: Especial"
                      value={customCardBadge}
                      onChange={(e) => setCustomCardBadge(e.target.value)}
                      className="clean-input"
                      style={{ fontSize: 14 }}
                    />
                  </div>
                </div>

                {/* 4. Value Picker (1-tap + custom amount) */}
                <div>
                  <label className="clean-label">Valor do presente</label>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, minmax(0, 1fr))', gap: 6 }}>
                    {GIFT_NET_PRESETS_CENTS.map((preset) => {
                      const active = netAmountCents === preset && customReais === '';
                      return (
                        <button
                          key={preset}
                          type="button"
                          className="pill-choice"
                          data-active={active}
                          style={{ padding: '9px 2px', fontSize: 12.5 }}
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
                    style={{ marginTop: 7 }}
                  />
                </div>

                {/* 5. Direct Optional Message (live on WhatsApp preview as you type) */}
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <label className="clean-label" style={{ marginBottom: 4 }}>
                      Mensagem (opcional)
                    </label>
                    <button
                      type="button"
                      onClick={() =>
                        setPersonalMessage(
                          personalMessage.trim()
                            ? ''
                            : (selectedChurchOption?.suggestedMessage ?? selectedArtwork.defaultMessage),
                        )
                      }
                      style={{
                        border: 'none',
                        background: 'transparent',
                        color: '#059669',
                        fontSize: 11.5,
                        fontWeight: 700,
                        cursor: 'pointer',
                        padding: 0,
                        marginBottom: 4,
                      }}
                    >
                      {personalMessage.trim() ? 'Limpar' : 'Usar sugestão'}
                    </button>
                  </div>
                  <input
                    maxLength={240}
                    placeholder="Escreva uma frase para aparecer no WhatsApp..."
                    value={personalMessage}
                    onChange={(e) => setPersonalMessage(e.target.value)}
                    className="clean-input"
                    style={{ fontSize: 14 }}
                  />
                </div>

                {/* 6. Direct 1-Tap Photo or Logo Upload (no checkbox friction) */}
                <div style={{ display: 'grid', gap: 8 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <label
                      style={{
                        flex: 1,
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: 7,
                        padding: '10px 12px',
                        borderRadius: 12,
                        border: mediaDataUrl ? '1.5px solid #059669' : '1.5px dashed #9fb8b0',
                        background: mediaDataUrl ? '#e6f7f1' : '#f8faf9',
                        fontSize: 13,
                        fontWeight: 700,
                        color: '#065f46',
                        cursor: 'pointer',
                      }}
                    >
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
                        <rect x="3" y="5" width="18" height="14" rx="2" />
                        <circle cx="8.5" cy="10.5" r="1.5" />
                        <path d="m21 15-5-5L5 21" />
                      </svg>
                      <span>
                        {mediaUploading
                          ? 'Otimizando foto...'
                          : mediaDataUrl
                            ? 'Trocar foto ou logo'
                            : 'Adicionar foto ou logo (opcional)'}
                      </span>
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
                    {mediaDataUrl && (
                      <button
                        type="button"
                        onClick={() => {
                          setMediaDataUrl(null);
                          setMediaCaption('');
                        }}
                        style={{
                          padding: '10px 12px',
                          borderRadius: 12,
                          border: '1px solid #fecdd3',
                          background: '#fff1f2',
                          color: '#be123c',
                          fontSize: 12.5,
                          fontWeight: 700,
                          cursor: 'pointer',
                        }}
                      >
                        Remover
                      </button>
                    )}
                  </div>
                  {mediaDataUrl && (
                    <input
                      maxLength={120}
                      placeholder="Legenda da foto ou logo (opcional)"
                      value={mediaCaption}
                      onChange={(e) => setMediaCaption(e.target.value)}
                      className="clean-input"
                      style={{ fontSize: 13.5 }}
                    />
                  )}
                </div>
              </div>

              {/* Smart, Specific Church Filter (when Igrejas) */}
              {activeSection === 'igrejas' && (
                <div
                  style={{
                    display: 'grid',
                    gap: 10,
                    padding: 12,
                    borderRadius: 15,
                    background: '#f3f6f5',
                    border: '1px solid #d7e3de',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <strong style={{ fontSize: 13, color: '#0b2e2a' }}>Para quem é a premiação?</strong>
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
                            const art = sectionArtworks.find((a) => a.id === first.artworkId);
                            if (art) {
                              setCustomCardColor(null);
                              setCustomCardTitle(art.title);
                              setCustomCardBadge(art.badge);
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
                            const art = sectionArtworks.find((a) => a.id === opt.artworkId);
                            if (art) {
                              setCustomCardColor(null);
                              setCustomCardTitle(art.title);
                              setCustomCardBadge(art.badge);
                            }
                          }}
                          style={{
                            padding: '8px 10px',
                            borderRadius: 11,
                            border: active ? '1.5px solid #059669' : '1px solid #d5e0dc',
                            background: active ? '#e6f7f1' : '#ffffff',
                            color: active ? '#065f46' : '#0f1f1d',
                            textAlign: 'left',
                            cursor: 'pointer',
                          }}
                        >
                          <div style={{ fontSize: 12, fontWeight: 750 }}>{opt.label}</div>
                          <div style={{ fontSize: 10, color: '#5c726d', marginTop: 1 }}>{opt.detail}</div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Ready-made Theme Presets (1-tap loads style, title & badge into live editor above!) */}
              <div>
                <label className="clean-label">Modelos prontos do tema</label>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8 }}>
                  {sectionArtworks.map((art) => {
                    const active = customCardColor === null && art.id === selectedArtworkId;
                    return (
                      <button
                        key={art.id}
                        type="button"
                        onClick={() => {
                          setSelectedArtworkId(art.id);
                          setCustomCardColor(null);
                          setCustomCardTitle(art.title);
                          setCustomCardBadge(art.badge);
                        }}
                        style={{
                          padding: 11,
                          borderRadius: 14,
                          background: art.background,
                          color: '#ffffff',
                          border: active ? '2.5px solid #059669' : '2px solid transparent',
                          textAlign: 'left',
                          cursor: 'pointer',
                          minHeight: 74,
                          display: 'flex',
                          flexDirection: 'column',
                          justifyContent: 'space-between',
                          boxShadow: active ? '0 0 0 2px #d1fae5' : 'none',
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 4 }}>
                          <span style={{ fontSize: 9.5, color: art.accent, fontWeight: 700 }}>{art.badge}</span>
                          {active && <span style={{ fontSize: 11, fontWeight: 800 }}>✓</span>}
                        </div>
                        <div>
                          <div style={{ fontSize: 12.5, fontWeight: 800 }}>{art.title}</div>
                          <div style={{ fontSize: 10, opacity: 0.86, marginTop: 1 }}>{art.subtitle}</div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {errorMessage && <div className="error-box">{errorMessage}</div>}

              <button
                type="button"
                className="btn-primary"
                onClick={() => {
                  const defaultReais = String(Math.round(netAmountCents / 100));
                  setBatchRecipients((prev) =>
                    prev.map((r) => (r.name.trim() || r.cpf.trim() ? r : { ...r, amountReais: defaultReais })),
                  );
                  setErrorMessage(null);
                  setWizardStep(2);
                }}
              >
                Continuar →
              </button>
            </>
          )}

          {wizardStep === 2 && (
            <>
              {/* Secondary delivery environment inside Cartões Temáticos: Individual vs Envio em Lote */}
              <div style={{ display: 'grid', gap: 8 }}>
                <div style={{ fontSize: 13.5, fontWeight: 750, color: '#0f1f1d' }}>Como você deseja enviar este cartão?</div>
                <div className="seg-control">
                  <button
                    type="button"
                    className="seg-btn"
                    data-active={deliveryMode === 'individual'}
                    onClick={() => {
                      setDeliveryMode('individual');
                      setErrorMessage(null);
                    }}
                  >
                    1 Pessoa (Individual)
                  </button>
                  <button
                    type="button"
                    className="seg-btn"
                    data-active={deliveryMode === 'batch'}
                    onClick={() => switchToBatchMode(false)}
                  >
                    Envio em Lote
                  </button>
                </div>
              </div>

              {deliveryMode === 'individual' ? (
                <>
                  {/* Primary Security Validation via Recipient Pix Key (DICT) */}
                  {!manualRecipientMode ? (
                    <div style={{ display: 'grid', gap: 11 }}>
                      <div>
                        <label className="clean-label">Chave Pix de quem vai receber</label>
                        <div style={{ display: 'flex', gap: 8 }}>
                          <input
                            placeholder="CPF, celular, e-mail ou chave aleatória"
                            value={recipientPixKey}
                            onChange={(e) => {
                              setRecipientPixKey(e.target.value);
                              if (recipientDictValidation && e.target.value.trim() !== recipientDictValidation.pixKey) {
                                setRecipientDictValidation(null);
                              }
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                void handleLookupIndividualPixKey();
                              }
                            }}
                            className="clean-input"
                            style={{ flex: 1 }}
                          />
                          <button
                            type="button"
                            disabled={validatingRecipientPix}
                            onClick={() => void handleLookupIndividualPixKey()}
                            style={{
                              padding: '0 15px',
                              borderRadius: 14,
                              border: 'none',
                              background: 'linear-gradient(135deg, #0b2e2a 0%, #059669 100%)',
                              color: '#ffffff',
                              fontSize: 13.5,
                              fontWeight: 750,
                              cursor: 'pointer',
                              whiteSpace: 'nowrap',
                              opacity: validatingRecipientPix ? 0.65 : 1,
                            }}
                          >
                            {validatingRecipientPix ? '...' : 'Validar'}
                          </button>
                        </div>
                        <div style={{ fontSize: 11.5, color: '#6c827d', marginTop: 5 }}>
                          Puxamos o titular e travamos o CPF automaticamente pela chave Pix (DICT).
                        </div>
                      </div>

                      {recipientDictValidation && (
                        <div
                          style={{
                            padding: 13,
                            borderRadius: 15,
                            background: '#ecfdf5',
                            border: '1.5px solid #6ee7b7',
                            display: 'grid',
                            gap: 4,
                          }}
                        >
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                            <span style={{ fontSize: 11, fontWeight: 800, color: '#065f46', textTransform: 'uppercase', letterSpacing: 0.3 }}>
                              ✓ Recebedor validado via Pix
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                setRecipientDictValidation(null);
                                setRecipientPixKey('');
                              }}
                              style={{
                                border: 'none',
                                background: 'transparent',
                                color: '#047857',
                                fontSize: 11.5,
                                fontWeight: 700,
                                cursor: 'pointer',
                                padding: 0,
                              }}
                            >
                              Trocar chave
                            </button>
                          </div>
                          <div style={{ fontSize: 15.5, fontWeight: 800, color: '#0b2e2a' }}>
                            {recipientDictValidation.holderName}
                          </div>
                          <div style={{ fontSize: 12.5, color: '#335c50' }}>
                            CPF {recipientDictValidation.cpfMasked} • {recipientDictValidation.bankName}
                          </div>
                        </div>
                      )}

                      <div>
                        <label className="clean-label">WhatsApp de quem recebe (para entrega do cartão)</label>
                        <input
                          required
                          inputMode="tel"
                          placeholder="(11) 98765-4321"
                          value={recipientWhatsapp}
                          onChange={(e) => setRecipientWhatsapp(maskPhoneInput(e.target.value))}
                          className="clean-input"
                        />
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          setManualRecipientMode(true);
                          setRecipientDictValidation(null);
                          setErrorMessage(null);
                        }}
                        style={{
                          border: 'none',
                          background: 'transparent',
                          color: '#425955',
                          fontSize: 12.5,
                          fontWeight: 700,
                          textAlign: 'left',
                          cursor: 'pointer',
                          padding: 0,
                          textDecoration: 'underline',
                        }}
                      >
                        Não sei a chave Pix (informar nome e CPF manualmente)
                      </button>
                    </div>
                  ) : (
                    <>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <span style={{ fontSize: 12.5, fontWeight: 700, color: '#425955' }}>Cadastro manual do recebedor</span>
                        <button
                          type="button"
                          onClick={() => {
                            setManualRecipientMode(false);
                            setErrorMessage(null);
                          }}
                          style={{
                            border: 'none',
                            background: 'transparent',
                            color: '#059669',
                            fontSize: 12,
                            fontWeight: 750,
                            cursor: 'pointer',
                            padding: 0,
                          }}
                        >
                          Usar chave Pix (recomendado)
                        </button>
                      </div>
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
                    </>
                  )}

                  <label style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 14, color: '#425955', cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={scheduleEnabled}
                      onChange={(e) => setScheduleEnabled(e.target.checked)}
                      style={{ width: 18, height: 18, accentColor: '#059669' }}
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

                  <button
                    type="button"
                    className="btn-secondary"
                    style={{ borderStyle: 'dashed' }}
                    onClick={() => switchToBatchMode(true)}
                  >
                    + Adicionar mais pessoas (Envio em Lote)
                  </button>

                  {errorMessage && <div className="error-box">{errorMessage}</div>}
                  <button
                    type="button"
                    className="btn-primary"
                    onClick={() => {
                      if (!manualRecipientMode) {
                        if (!recipientDictValidation) {
                          setErrorMessage('Informe a chave Pix de quem vai receber e toque em Validar (ou mude para cadastro manual).');
                          return;
                        }
                        if (recipientWhatsapp.replace(/\D/g, '').length < 10) {
                          setErrorMessage('Informe o WhatsApp do presenteado para envio do cartão.');
                          return;
                        }
                      } else if (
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
                    Continuar para cadastro →
                  </button>
                </>
              ) : (
                <>
                  {/* Batch recipients list inheriting the personalized card from Step 1 */}
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                    <div>
                      <div style={{ fontSize: 15, fontWeight: 750, color: '#0f1f1d' }}>Quem vai receber em lote</div>
                      <div style={{ fontSize: 12, color: '#6c827d', marginTop: 2 }}>
                        Todos receberão o cartão <strong>{selectedArtwork.title}</strong> personalizado
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowCsvImport((v) => !v)}
                      style={{
                        border: '1px solid #cdd9d4',
                        background: '#ffffff',
                        color: '#065f46',
                        borderRadius: 10,
                        padding: '6px 10px',
                        fontSize: 11.5,
                        fontWeight: 700,
                        cursor: 'pointer',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {showCsvImport ? 'Fechar CSV' : 'Importar CSV'}
                    </button>
                  </div>

                  {showCsvImport && (
                    <div
                      style={{
                        padding: 12,
                        borderRadius: 14,
                        background: '#f5f8f7',
                        border: '1px solid #dce6e2',
                        display: 'grid',
                        gap: 8,
                      }}
                    >
                      <label className="clean-label" style={{ marginBottom: 0 }}>
                        Subir arquivo .CSV ou colar linhas (opcional)
                      </label>
                      <input
                        type="file"
                        accept=".csv,text/csv,text/plain"
                        onChange={async (e) => {
                          const file = e.target.files?.[0];
                          if (!file) return;
                          const txt = await file.text();
                          handleImportCsvText(txt);
                        }}
                        style={{ fontSize: 12.5 }}
                      />
                      <textarea
                        rows={3}
                        placeholder="nome;cpf;whatsapp;valor_reais"
                        value={rawCsvImport}
                        onChange={(e) => setRawCsvImport(e.target.value)}
                        className="clean-input"
                        style={{ fontSize: 12 }}
                      />
                      <button
                        type="button"
                        className="btn-secondary"
                        onClick={() => handleImportCsvText(rawCsvImport)}
                      >
                        Preencher campos com este CSV
                      </button>
                    </div>
                  )}

                  <div style={{ display: 'grid', gap: 12 }}>
                    {batchRecipients.map((rec, idx) => (
                      <div
                        key={rec.id}
                        style={{
                          padding: 13,
                          borderRadius: 16,
                          background: '#f8faf9',
                          border: '1px solid #dfe8e4',
                          display: 'grid',
                          gap: 10,
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <strong style={{ fontSize: 13.5, color: '#0b2e2a' }}>Presenteado {idx + 1}</strong>
                          {batchRecipients.length > 1 && (
                            <button
                              type="button"
                              onClick={() => removeBatchRecipient(rec.id)}
                              style={{
                                border: 'none',
                                background: 'transparent',
                                color: '#be123c',
                                fontSize: 12,
                                fontWeight: 700,
                                cursor: 'pointer',
                              }}
                            >
                              Remover
                            </button>
                          )}
                        </div>

                        {/* Fast Pix Key DICT validation right inside each batch recipient card */}
                        <div>
                          <label className="clean-label">Chave Pix (valida titular e CPF automaticamente)</label>
                          <div style={{ display: 'flex', gap: 7 }}>
                            <input
                              placeholder="CPF, celular, e-mail ou chave aleatória"
                              value={rec.pixKey}
                              onChange={(e) =>
                                updateBatchRecipient(rec.id, {
                                  pixKey: e.target.value,
                                  dictValidation:
                                    rec.dictValidation && e.target.value.trim() !== rec.dictValidation.pixKey
                                      ? null
                                      : rec.dictValidation,
                                })
                              }
                              className="clean-input"
                              style={{ flex: 1, fontSize: 14 }}
                            />
                            <button
                              type="button"
                              disabled={rec.validatingPixKey}
                              onClick={() => void handleLookupBatchPixKey(rec.id, rec.pixKey)}
                              style={{
                                padding: '0 12px',
                                borderRadius: 12,
                                border: 'none',
                                background: '#065f46',
                                color: '#ffffff',
                                fontSize: 12.5,
                                fontWeight: 750,
                                cursor: 'pointer',
                                whiteSpace: 'nowrap',
                              }}
                            >
                              {rec.validatingPixKey ? '...' : 'Validar'}
                            </button>
                          </div>
                        </div>

                        {rec.dictValidation ? (
                          <div
                            style={{
                              padding: '9px 11px',
                              borderRadius: 12,
                              background: '#ecfdf5',
                              border: '1px solid #6ee7b7',
                              display: 'grid',
                              gap: 2,
                            }}
                          >
                            <div style={{ fontSize: 11, fontWeight: 800, color: '#065f46' }}>
                              ✓ {rec.dictValidation.holderName}
                            </div>
                            <div style={{ fontSize: 11.5, color: '#335c50' }}>
                              CPF {rec.dictValidation.cpfMasked} • {rec.dictValidation.bankName}
                            </div>
                          </div>
                        ) : (
                          <>
                            <div>
                              <label className="clean-label">Ou preencha Nome completo manualmente</label>
                              <input
                                placeholder="Ex.: Maria Oliveira"
                                value={rec.name}
                                onChange={(e) => updateBatchRecipient(rec.id, { name: e.target.value })}
                                className="clean-input"
                              />
                            </div>
                          </>
                        )}

                        <div style={{ display: 'grid', gridTemplateColumns: rec.dictValidation ? '1fr' : '1fr 1fr', gap: 9 }}>
                          {!rec.dictValidation && (
                            <div>
                              <label className="clean-label">CPF (trava DICT)</label>
                              <input
                                inputMode="numeric"
                                placeholder="000.000.000-00"
                                value={rec.cpf}
                                onChange={(e) => updateBatchRecipient(rec.id, { cpf: maskCpfInput(e.target.value) })}
                                className="clean-input"
                              />
                            </div>
                          )}
                          <div>
                            <label className="clean-label">WhatsApp</label>
                            <input
                              required
                              inputMode="tel"
                              placeholder="(11) 98765-4321"
                              value={rec.whatsapp}
                              onChange={(e) => updateBatchRecipient(rec.id, { whatsapp: maskPhoneInput(e.target.value) })}
                              className="clean-input"
                            />
                          </div>
                        </div>

                        <div style={{ display: 'grid', gridTemplateColumns: '120px 1fr', gap: 9 }}>
                          <div>
                            <label className="clean-label">Valor (R$)</label>
                            <input
                              required
                              inputMode="decimal"
                              placeholder="100"
                              value={rec.amountReais}
                              onChange={(e) => updateBatchRecipient(rec.id, { amountReais: e.target.value })}
                              className="clean-input"
                            />
                          </div>
                          <div>
                            <label className="clean-label">Mensagem individual (opc.)</label>
                            <input
                              placeholder="Usa a do cartão se vazio"
                              maxLength={180}
                              value={rec.message}
                              onChange={(e) => updateBatchRecipient(rec.id, { message: e.target.value })}
                              className="clean-input"
                            />
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={addBatchRecipient}
                    className="btn-secondary"
                    style={{ borderStyle: 'dashed' }}
                  >
                    + Adicionar outro presenteado
                  </button>

                  <div className="summary-list">
                    <div className="summary-row" style={{ padding: '10px 14px' }}>
                      <span style={{ fontSize: 13.5, color: '#425955' }}>Presenteados ({batchTotals.count})</span>
                      <strong>{formatBrl(batchTotals.totalNetCents)}</strong>
                    </div>
                    <div className="summary-row" style={{ padding: '10px 14px' }}>
                      <span style={{ fontSize: 13.5, color: '#425955' }}>Taxas por fora (NFS-e)</span>
                      <strong style={{ color: '#425955' }}>{formatBrl(batchTotals.totalFeeCents)}</strong>
                    </div>
                    <div className="summary-row" style={{ padding: '10px 14px', background: '#f5fbf8' }}>
                      <strong>Total Pix consolidado</strong>
                      <strong style={{ color: '#059669' }}>{formatBrl(batchTotals.totalGrossCents)}</strong>
                    </div>
                  </div>

                  {batchDryRun && (
                    <div className="summary-list">
                      <div className="summary-row" style={{ padding: '11px 14px' }}>
                        <span style={{ fontSize: 13.5, color: '#425955' }}>Validação do lote</span>
                        <strong style={{ color: batchDryRun.invalidCount === 0 ? '#059669' : '#be123c' }}>
                          {batchDryRun.validCount} ok{' '}
                          {batchDryRun.invalidCount > 0 ? `• ${batchDryRun.invalidCount} erro(s)` : ''}
                        </strong>
                      </div>
                      {batchDryRun.invalidRows.length > 0 && (
                        <div style={{ padding: '10px 14px', fontSize: 12.5, color: '#be123c', background: '#fff1f2' }}>
                          {batchDryRun.invalidRows.map((r) => (
                            <div key={r.lineNumber}>
                              Presenteado {Math.max(1, r.lineNumber - 1)}: {r.errors.join(', ')}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {errorMessage && <div className="error-box">{errorMessage}</div>}

                  <div style={{ display: 'grid', gap: 8 }}>
                    <button
                      type="button"
                      disabled={validatingBatch}
                      onClick={handleBatchDryRun}
                      className="btn-secondary"
                    >
                      {validatingBatch ? 'Validando...' : 'Validar presenteados antes'}
                    </button>
                    <button
                      type="button"
                      className="btn-primary"
                      onClick={() => {
                        const invalidIdx = batchRecipients.findIndex((r) => {
                          const hasValidIdentity =
                            Boolean(r.dictValidation) ||
                            (r.name.trim().length >= 3 && r.cpf.replace(/\D/g, '').length === 11);
                          return (
                            !hasValidIdentity ||
                            r.whatsapp.replace(/\D/g, '').length < 10 ||
                            Number(r.amountReais.replace(',', '.')) < 20
                          );
                        });
                        if (invalidIdx !== -1) {
                          setErrorMessage(
                            `Valide a chave Pix (ou informe nome e CPF), WhatsApp e valor (mín. R$ 20) do Presenteado ${invalidIdx + 1}.`,
                          );
                          return;
                        }
                        setErrorMessage(null);
                        setWizardStep(3);
                      }}
                    >
                      Continuar para cadastro →
                    </button>
                  </div>
                </>
              )}
            </>
          )}

          {wizardStep === 3 && (
            <>
              <div style={{ fontSize: 15, fontWeight: 750, color: '#0f1f1d' }}>Quem está enviando (Cadastro)</div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 7 }}>
                {(
                  [
                    { id: 'INDIVIDUAL', label: 'Pessoa Física' },
                    { id: 'COMPANY', label: 'Empresa' },
                    { id: 'CHURCH', label: 'Igreja' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    className="pill-choice"
                    data-active={payerProfile === opt.id}
                    style={{ padding: '10px 4px', fontSize: 12.5 }}
                    onClick={() => {
                      setPayerProfile(opt.id);
                      setBuyerDocument('');
                    }}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              <div>
                <label className="clean-label">
                  {payerProfile === 'COMPANY'
                    ? 'Razão social / Responsável da empresa'
                    : payerProfile === 'CHURCH'
                      ? 'Nome da igreja / Responsável'
                      : 'Seu nome completo'}
                </label>
                <input
                  required
                  placeholder={
                    payerProfile === 'COMPANY'
                      ? 'Ex.: Connect Tecnologia Ltda'
                      : payerProfile === 'CHURCH'
                        ? 'Ex.: Igreja Adventista Central'
                        : 'Ex.: Eduardo Montanha'
                  }
                  value={buyerName}
                  onChange={(e) => setBuyerName(e.target.value)}
                  className="clean-input"
                />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                <div>
                  <label className="clean-label">{isJuridica ? 'CNPJ (ou CPF do responsável)' : 'Seu CPF'}</label>
                  <input
                    required
                    inputMode="numeric"
                    placeholder={isJuridica ? '00.000.000/0001-00' : '000.000.000-00'}
                    value={buyerDocument}
                    onChange={(e) =>
                      setBuyerDocument(isJuridica ? maskCpfOrCnpjInput(e.target.value) : maskCpfInput(e.target.value))
                    }
                    className="clean-input"
                  />
                </div>
                <div>
                  <label className="clean-label">WhatsApp</label>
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

              {/* Nota Fiscal (NFS-e) toggle */}
              <div
                style={{
                  padding: 12,
                  borderRadius: 14,
                  background: '#f5f8f7',
                  border: '1px solid #dce6e2',
                  display: 'grid',
                  gap: 10,
                }}
              >
                <label style={{ display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={useSameDataForInvoice}
                    onChange={(e) => setUseSameDataForInvoice(e.target.checked)}
                    style={{ width: 18, height: 18, accentColor: '#059669' }}
                  />
                  <div>
                    <div style={{ fontSize: 13.5, fontWeight: 700, color: '#0f1f1d' }}>
                      Usar estes dados para Nota Fiscal (NFS-e)
                    </div>
                    <div style={{ fontSize: 11.5, color: '#6c827d' }}>
                      Nota emitida automaticamente apenas sobre a taxa do serviço
                    </div>
                  </div>
                </label>

                {!useSameDataForInvoice && (
                  <div style={{ display: 'grid', gap: 10, paddingTop: 4 }}>
                    <div>
                      <label className="clean-label">Nome ou Razão Social para a Nota Fiscal</label>
                      <input
                        required
                        placeholder="Nome/Razão Social na NFS-e"
                        value={invoiceName}
                        onChange={(e) => setInvoiceName(e.target.value)}
                        className="clean-input"
                      />
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                      <div>
                        <label className="clean-label">CNPJ ou CPF na Nota</label>
                        <input
                          required
                          inputMode="numeric"
                          placeholder="CNPJ ou CPF"
                          value={invoiceDocument}
                          onChange={(e) => setInvoiceDocument(maskCpfOrCnpjInput(e.target.value))}
                          className="clean-input"
                        />
                      </div>
                      <div>
                        <label className="clean-label">E-mail p/ NFS-e (opc.)</label>
                        <input
                          type="email"
                          placeholder="financeiro@..."
                          value={invoiceEmail}
                          onChange={(e) => setInvoiceEmail(e.target.value)}
                          className="clean-input"
                        />
                      </div>
                    </div>
                  </div>
                )}
              </div>

              <div className="summary-list">
                <div className="summary-row" style={{ padding: '12px 14px' }}>
                  <span style={{ fontSize: 14, color: '#425955' }}>Cartão escolhido</span>
                  <strong style={{ fontSize: 13.5 }}>{selectedArtwork.title}</strong>
                </div>
                <div className="summary-row" style={{ padding: '12px 14px' }}>
                  <span style={{ fontSize: 14, color: '#425955' }}>Envio</span>
                  <strong style={{ fontSize: 13.5 }}>
                    {deliveryMode === 'batch' ? `Em lote (${batchTotals.count} presenteados)` : 'Individual (1 presenteado)'}
                  </strong>
                </div>
                <div className="summary-row" style={{ padding: '12px 14px' }}>
                  <span style={{ fontSize: 14, color: '#425955' }}>Presente líquido</span>
                  <strong>
                    {formatBrl(deliveryMode === 'batch' ? batchTotals.totalNetCents : netAmountCents)}
                  </strong>
                </div>
                <div className="summary-row" style={{ padding: '12px 14px' }}>
                  <span style={{ fontSize: 14, color: '#425955' }}>Taxa por fora (NFS-e)</span>
                  <strong style={{ color: '#425955' }}>
                    {formatBrl(deliveryMode === 'batch' ? batchTotals.totalFeeCents : feeCents)}
                  </strong>
                </div>
                <div className="summary-row" style={{ padding: '12px 14px', background: '#f5fbf8' }}>
                  <strong>{deliveryMode === 'batch' ? 'Total Pix consolidado' : 'Total no Pix'}</strong>
                  <strong style={{ color: '#059669' }}>
                    {formatBrl(deliveryMode === 'batch' ? batchTotals.totalGrossCents : grossAmountCents)}
                  </strong>
                </div>
              </div>

              <label style={{ display: 'flex', alignItems: 'flex-start', gap: 9, fontSize: 12, color: '#425955', cursor: 'pointer', lineHeight: 1.4 }}>
                <input
                  type="checkbox"
                  required
                  checked={lgpdAccepted}
                  onChange={(e) => setLgpdAccepted(e.target.checked)}
                  style={{ width: 17, height: 17, marginTop: 1, accentColor: '#059669', flexShrink: 0 }}
                />
                <span>
                  Concordo com os Termos de Uso do PixCard, trava de titularidade DICT no CPF e tratamento LGPD dos dados para envio do presente.
                </span>
              </label>

              {errorMessage && <div className="error-box">{errorMessage}</div>}

              <button type="submit" disabled={submitting || !lgpdAccepted} className="btn-primary">
                {submitting
                  ? 'Gerando Pix...'
                  : deliveryMode === 'batch'
                    ? `Gerar Pix único de ${formatBrl(batchTotals.totalGrossCents)}`
                    : `Gerar Pix de ${formatBrl(grossAmountCents)}`}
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
        <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
          <Link
            href="/loja"
            style={{
              padding: '8px 11px',
              borderRadius: 999,
              border: '1px solid #d5e2dd',
              background: '#ffffff',
              color: '#065f46',
              fontSize: 12,
              fontWeight: 750,
              textDecoration: 'none',
            }}
          >
            Loja Web
          </Link>
          <button
            type="button"
            onClick={() => setGuideOpen(true)}
            aria-label="Como funciona e segurança"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              padding: '8px 11px',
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
            <span>Ajuda</span>
          </button>
        </div>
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
            src="/pixcard-hero.jpg?v=4"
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
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, minmax(0, 1fr))', gap: 6 }}>
        {GIFT_NET_PRESETS_CENTS.map((preset) => (
          <button
            key={preset}
            type="button"
            className="pill-choice"
            style={{ padding: '11px 2px', fontSize: 13 }}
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
