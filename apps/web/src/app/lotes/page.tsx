'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { DEFAULT_PLATFORM_FEE_CENTS, GIFT_CARD_THEMES, type GiftCardThemeId } from '@pixcard/core/browser';

type PayerProfile = 'COMPANY' | 'CHURCH' | 'INDIVIDUAL';

interface RecipientEntry {
  id: string;
  name: string;
  cpf: string;
  whatsapp: string;
  amountReais: string;
  themeId: GiftCardThemeId;
  message: string;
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

function createEmptyRecipient(defaultTheme: GiftCardThemeId): RecipientEntry {
  return {
    id: `rec_${Math.random().toString(36).slice(2, 9)}`,
    name: '',
    cpf: '',
    whatsapp: '',
    amountReais: '100',
    themeId: defaultTheme,
    message: '',
  };
}

function sanitizeCsvField(value: string): string {
  return value.replace(/[;\r\n]+/g, ' ').trim();
}

function buildCsvFromRecipients(recipients: RecipientEntry[]): string {
  const header = 'nome;cpf;whatsapp;valor_reais;tema;mensagem';
  const rows = recipients.map((r) => {
    const cleanedReais = r.amountReais.replace(/[^\d.,]/g, '').trim() || '0';
    return [
      sanitizeCsvField(r.name),
      r.cpf.replace(/\D/g, ''),
      sanitizeCsvField(r.whatsapp),
      cleanedReais.includes(',') || cleanedReais.includes('.') ? cleanedReais.replace('.', ',') : `${cleanedReais},00`,
      r.themeId,
      sanitizeCsvField(r.message),
    ].join(';');
  });
  return [header, ...rows].join('\n');
}

function parseCsvToRecipients(rawCsv: string, fallbackTheme: GiftCardThemeId): RecipientEntry[] {
  const lines = rawCsv
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return [];
  const startIdx = lines[0]!.toLowerCase().includes('nome') && lines[0]!.toLowerCase().includes('cpf') ? 1 : 0;
  const parsed: RecipientEntry[] = [];
  for (let i = startIdx; i < lines.length; i++) {
    const sep = lines[i]!.includes(';') ? ';' : ',';
    const cols = lines[i]!.split(sep).map((c) => c.trim());
    if (cols.length < 4) continue;
    const themeRaw = (cols[4] ?? fallbackTheme) as GiftCardThemeId;
    const validTheme = GIFT_CARD_THEMES.some((t) => t.id === themeRaw) ? themeRaw : fallbackTheme;
    parsed.push({
      id: `imp_${i}_${Math.random().toString(36).slice(2, 7)}`,
      name: cols[0] ?? '',
      cpf: maskCpfInput(cols[1] ?? ''),
      whatsapp: maskPhoneInput(cols[2] ?? ''),
      amountReais: (cols[3] ?? '100').replace(',00', '').replace('.00', ''),
      themeId: validTheme,
      message: cols[5] ?? '',
    });
  }
  return parsed;
}

export default function PresentesAndBatchesPage() {
  const [tab, setTab] = useState<'temas' | 'lotes'>('temas');
  const [payerProfile, setPayerProfile] = useState<PayerProfile>('COMPANY');

  // Payer details
  const [buyerName, setBuyerName] = useState('');
  const [buyerDocument, setBuyerDocument] = useState('');
  const [buyerWhatsapp, setBuyerWhatsapp] = useState('');

  // Invoice (NFS-e) toggle & optional separate fields
  const [useSameDataForInvoice, setUseSameDataForInvoice] = useState(true);
  const [invoiceName, setInvoiceName] = useState('');
  const [invoiceDocument, setInvoiceDocument] = useState('');
  const [invoiceEmail, setInvoiceEmail] = useState('');

  // Fillable recipients list (replaces raw CSV text box!)
  const [recipients, setRecipients] = useState<RecipientEntry[]>([createEmptyRecipient('metas')]);

  // Optional CSV import drawer
  const [showCsvImport, setShowCsvImport] = useState(false);
  const [rawCsvImport, setRawCsvImport] = useState('');

  const [dryRun, setDryRun] = useState<{
    validCount: number;
    invalidCount: number;
    invalidRows: Array<{ lineNumber: number; errors: string[] }>;
    consolidatedPricing: { totalNetCents: number; totalFeeCents: number; totalGrossCents: number };
  } | null>(null);
  const [createdOrder, setCreatedOrder] = useState<{
    id: string;
    status: string;
    giftCardCount: number;
    pricing: { totalNetCents: number; totalFeeCents: number; totalGrossCents: number };
    pix: { qrCodePayload: string };
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const isJuridica = payerProfile === 'COMPANY' || payerProfile === 'CHURCH';

  const liveTotals = useMemo(() => {
    let totalNetCents = 0;
    let validValueCount = 0;
    for (const r of recipients) {
      const normalized = r.amountReais.replace(',', '.').trim();
      const parsed = Number(normalized);
      if (Number.isFinite(parsed) && parsed >= 20) {
        totalNetCents += Math.round(parsed * 100);
        validValueCount += 1;
      }
    }
    const totalFeeCents = validValueCount * DEFAULT_PLATFORM_FEE_CENTS;
    return {
      count: recipients.length,
      totalNetCents,
      totalFeeCents,
      totalGrossCents: totalNetCents + totalFeeCents,
    };
  }, [recipients]);

  function updateRecipient(id: string, patch: Partial<RecipientEntry>) {
    setRecipients((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));
    setDryRun(null);
  }

  function addRecipient() {
    const defaultTheme: GiftCardThemeId =
      payerProfile === 'CHURCH' ? 'bencao' : payerProfile === 'COMPANY' ? 'metas' : 'aniversario';
    setRecipients((prev) => [...prev, createEmptyRecipient(defaultTheme)]);
    setDryRun(null);
  }

  function removeRecipient(id: string) {
    setRecipients((prev) => (prev.length > 1 ? prev.filter((r) => r.id !== id) : prev));
    setDryRun(null);
  }

  function handleImportCsvText(text: string) {
    const defaultTheme: GiftCardThemeId =
      payerProfile === 'CHURCH' ? 'bencao' : payerProfile === 'COMPANY' ? 'metas' : 'aniversario';
    const imported = parseCsvToRecipients(text, defaultTheme);
    if (imported.length === 0) {
      setError('Nenhuma linha válida encontrada na planilha importada.');
      return;
    }
    setRecipients(imported);
    setRawCsvImport('');
    setShowCsvImport(false);
    setError(null);
    setDryRun(null);
  }

  async function handleDryRun() {
    setError(null);
    setLoading(true);
    try {
      const csvContent = buildCsvFromRecipients(recipients);
      const res = await fetch('/api/batches/dry-run', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ csvContent }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.message ?? 'Erro ao validar os presenteados.');
        return;
      }
      setDryRun(data);
    } finally {
      setLoading(false);
    }
  }

  async function handleCreateBatch(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const csvContent = buildCsvFromRecipients(recipients);
      const res = await fetch('/api/batches', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'idempotency-key': `web-batch-${crypto.randomUUID()}`,
        },
        body: JSON.stringify({
          organizationType: payerProfile,
          fileName: `lote-${payerProfile.toLowerCase()}.csv`,
          csvContent,
          buyer: {
            name: buyerName,
            document: buyerDocument,
            whatsapp: buyerWhatsapp,
          },
          invoice: useSameDataForInvoice
            ? { useBuyerData: true }
            : {
                useBuyerData: false,
                name: invoiceName,
                document: invoiceDocument,
                email: invoiceEmail,
              },
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.message ?? data.error ?? 'Verifique os dados informados e tente novamente.');
        return;
      }
      setCreatedOrder(data.order);
    } finally {
      setLoading(false);
    }
  }

  async function handleSimulateConsolidatedPayment() {
    if (!createdOrder) return;
    setLoading(true);
    try {
      const res = await fetch('/api/mock/simulate-payment', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ orderId: createdOrder.id }),
      });
      if (res.ok) {
        setCreatedOrder({ ...createdOrder, status: 'PAID' });
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <main>
      <h1 className="page-title">Presentes &amp; Lotes</h1>
      <p style={{ margin: '6px 0 16px', fontSize: 14, color: '#6c827d' }}>
        Envie um cartão individual ou presenteie várias pessoas em um único Pix.
      </p>

      <div className="seg-control" style={{ marginBottom: 18 }}>
        <button type="button" className="seg-btn" data-active={tab === 'temas'} onClick={() => setTab('temas')}>
          Cartões Temáticos
        </button>
        <button type="button" className="seg-btn" data-active={tab === 'lotes'} onClick={() => setTab('lotes')}>
          Envio em Lote
        </button>
      </div>

      {tab === 'temas' ? (
        <div style={{ display: 'grid', gap: 11 }}>
          <Link href="/?igrejas=1" className="action-tile" style={{ padding: 14 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 13 }}>
              <div
                style={{
                  width: 56,
                  height: 38,
                  borderRadius: 11,
                  background: 'linear-gradient(135deg, #1b3b36 0%, #0f5c4d 100%)',
                  flexShrink: 0,
                  display: 'flex',
                  alignItems: 'flex-end',
                  padding: '4px 7px',
                  color: '#fff',
                  fontSize: 9.5,
                  fontWeight: 800,
                }}
              >
                PIX
              </div>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                  <span style={{ fontSize: 15.5, fontWeight: 750 }}>Líderes e convidados</span>
                  <span
                    style={{
                      fontSize: 8.5,
                      fontWeight: 800,
                      textTransform: 'uppercase',
                      padding: '2px 6px',
                      borderRadius: 999,
                      background: '#e6f7f1',
                      color: '#065f46',
                    }}
                  >
                    Novo
                  </span>
                </div>
                <div style={{ fontSize: 12.5, color: '#6c827d', marginTop: 2 }}>
                  Homenagem e premiação para líderes, professores e convidados especiais.
                </div>
              </div>
            </div>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#0f1f1d" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
              <path d="m9 18 6-6-6-6" />
            </svg>
          </Link>

          {GIFT_CARD_THEMES.map((theme) => (
            <Link key={theme.id} href={`/?tema=${theme.id}&novo=1`} className="action-tile" style={{ padding: 14 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 13 }}>
                <div
                  style={{
                    width: 56,
                    height: 38,
                    borderRadius: 11,
                    background: theme.gradient,
                    flexShrink: 0,
                    display: 'flex',
                    alignItems: 'flex-end',
                    padding: '4px 7px',
                    color: '#fff',
                    fontSize: 9.5,
                    fontWeight: 800,
                  }}
                >
                  PIX
                </div>
                <div>
                  <div style={{ fontSize: 15.5, fontWeight: 750 }}>{theme.name}</div>
                  <div style={{ fontSize: 12.5, color: '#6c827d', marginTop: 2 }}>{theme.tagline}</div>
                </div>
              </div>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#0f1f1d" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
                <path d="m9 18 6-6-6-6" />
              </svg>
            </Link>
          ))}
        </div>
      ) : (
        <form onSubmit={handleCreateBatch} style={{ display: 'grid', gap: 14 }}>
          {/* 1. Quem está enviando: Empresa, Igreja ou Pessoa Física */}
          <section className="surface-card" style={{ display: 'grid', gap: 13 }}>
            <div style={{ fontSize: 15, fontWeight: 750, color: '#0f1f1d' }}>1. Quem está enviando</div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 7 }}>
              {(
                [
                  { id: 'COMPANY', label: 'Empresa' },
                  { id: 'CHURCH', label: 'Igreja' },
                  { id: 'INDIVIDUAL', label: 'Pessoa Física' },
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
                <label className="clean-label">
                  {isJuridica ? 'CNPJ (ou CPF do responsável)' : 'Seu CPF'}
                </label>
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
          </section>

          {/* 2. Quem vai receber (campos preenchíveis limpos no lugar do CSV bruto!) */}
          <section className="surface-card" style={{ display: 'grid', gap: 13 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <div>
                <div style={{ fontSize: 15, fontWeight: 750, color: '#0f1f1d' }}>2. Quem vai receber</div>
                <div style={{ fontSize: 12, color: '#6c827d', marginTop: 2 }}>
                  Preencha os dados de cada presenteado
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
                  placeholder="nome;cpf;whatsapp;valor_reais;tema;mensagem"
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

            {/* Fillable Recipient Cards */}
            <div style={{ display: 'grid', gap: 12 }}>
              {recipients.map((rec, idx) => (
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
                    {recipients.length > 1 && (
                      <button
                        type="button"
                        onClick={() => removeRecipient(rec.id)}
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

                  <div>
                    <label className="clean-label">Nome completo de quem vai receber</label>
                    <input
                      required
                      placeholder="Ex.: Maria Oliveira"
                      value={rec.name}
                      onChange={(e) => updateRecipient(rec.id, { name: e.target.value })}
                      className="clean-input"
                    />
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 9 }}>
                    <div>
                      <label className="clean-label">CPF (trava DICT)</label>
                      <input
                        required
                        inputMode="numeric"
                        placeholder="000.000.000-00"
                        value={rec.cpf}
                        onChange={(e) => updateRecipient(rec.id, { cpf: maskCpfInput(e.target.value) })}
                        className="clean-input"
                      />
                    </div>
                    <div>
                      <label className="clean-label">WhatsApp</label>
                      <input
                        required
                        inputMode="tel"
                        placeholder="(11) 98765-4321"
                        value={rec.whatsapp}
                        onChange={(e) => updateRecipient(rec.id, { whatsapp: maskPhoneInput(e.target.value) })}
                        className="clean-input"
                      />
                    </div>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 9 }}>
                    <div>
                      <label className="clean-label">Valor líquido (R$)</label>
                      <input
                        required
                        inputMode="decimal"
                        placeholder="Ex.: 100"
                        value={rec.amountReais}
                        onChange={(e) => updateRecipient(rec.id, { amountReais: e.target.value })}
                        className="clean-input"
                      />
                    </div>
                    <div>
                      <label className="clean-label">Tema do cartão</label>
                      <select
                        value={rec.themeId}
                        onChange={(e) => updateRecipient(rec.id, { themeId: e.target.value as GiftCardThemeId })}
                        className="clean-input"
                      >
                        {GIFT_CARD_THEMES.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="clean-label">Mensagem (opcional)</label>
                    <input
                      placeholder="Ex.: Parabéns pela dedicação!"
                      maxLength={180}
                      value={rec.message}
                      onChange={(e) => updateRecipient(rec.id, { message: e.target.value })}
                      className="clean-input"
                    />
                  </div>
                </div>
              ))}
            </div>

            <button type="button" onClick={addRecipient} className="btn-secondary" style={{ borderStyle: 'dashed' }}>
              + Adicionar outro presenteado
            </button>

            {/* Live Consolidated Summary */}
            <div className="summary-list">
              <div className="summary-row" style={{ padding: '11px 14px' }}>
                <span style={{ fontSize: 13.5, color: '#425955' }}>
                  Presenteados ({liveTotals.count})
                </span>
                <strong>{formatBrl(liveTotals.totalNetCents)}</strong>
              </div>
              <div className="summary-row" style={{ padding: '11px 14px' }}>
                <span style={{ fontSize: 13.5, color: '#425955' }}>Taxas por fora (NFS-e)</span>
                <strong style={{ color: '#425955' }}>{formatBrl(liveTotals.totalFeeCents)}</strong>
              </div>
              <div className="summary-row" style={{ padding: '11px 14px', background: '#f5fbf8' }}>
                <strong>Total Pix consolidado</strong>
                <strong style={{ color: '#059669' }}>{formatBrl(liveTotals.totalGrossCents)}</strong>
              </div>
            </div>

            {error && <div className="error-box">{error}</div>}

            <div style={{ display: 'grid', gap: 8 }}>
              <button type="button" disabled={loading} onClick={handleDryRun} className="btn-secondary">
                Validar presenteados antes
              </button>
              <button type="submit" disabled={loading} className="btn-primary">
                {loading ? 'Processando...' : `Gerar Pix único de ${formatBrl(liveTotals.totalGrossCents)}`}
              </button>
            </div>

            {dryRun && (
              <div className="summary-list">
                <div className="summary-row" style={{ padding: '12px 14px' }}>
                  <span style={{ fontSize: 14, color: '#425955' }}>Validação</span>
                  <strong style={{ color: dryRun.invalidCount === 0 ? '#059669' : '#be123c' }}>
                    {dryRun.validCount} ok {dryRun.invalidCount > 0 ? `• ${dryRun.invalidCount} erro(s)` : ''}
                  </strong>
                </div>
                {dryRun.invalidRows.length > 0 && (
                  <div style={{ padding: '10px 14px', fontSize: 12.5, color: '#be123c', background: '#fff1f2' }}>
                    {dryRun.invalidRows.map((r) => (
                      <div key={r.lineNumber}>
                        Presenteado {Math.max(1, r.lineNumber - 1)}: {r.errors.join(', ')}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {createdOrder && (
              <div className="summary-list" style={{ borderColor: '#a7f3d0' }}>
                <div className="summary-row" style={{ background: '#e6f7f1' }}>
                  <div>
                    <div style={{ fontWeight: 750, color: '#065f46' }}>
                      Lote criado ({createdOrder.giftCardCount} cartões)
                    </div>
                    <div style={{ fontSize: 12.5, color: '#047857', marginTop: 2 }}>
                      {createdOrder.status === 'PAID' ? 'Pago e liberado para envio' : 'Aguardando pagamento do Pix'}
                    </div>
                  </div>
                  <strong style={{ color: '#065f46' }}>{formatBrl(createdOrder.pricing.totalGrossCents)}</strong>
                </div>
                {createdOrder.status === 'PENDING_PAYMENT' && (
                  <div style={{ padding: 12 }}>
                    <button type="button" onClick={handleSimulateConsolidatedPayment} className="btn-primary">
                      Simular pagamento do lote (Demo)
                    </button>
                  </div>
                )}
              </div>
            )}
          </section>
        </form>
      )}
    </main>
  );
}
