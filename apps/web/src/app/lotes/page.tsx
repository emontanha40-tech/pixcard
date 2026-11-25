'use client';

import Link from 'next/link';
import { useState } from 'react';
import { GIFT_CARD_THEMES } from '@pixcard/core/browser';

const SAMPLE_CSV = [
  'nome;cpf;whatsapp;valor_reais;tema;mensagem',
  'Maria Oliveira;52998224725;(11) 98765-4321;100,00;metas;Parabens pelo resultado!',
  'Carlos Santos;11144477735;(21) 99988-7766;150,00;bencao;Gratidao por caminhar conosco!',
].join('\n');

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

export default function ShopAndBatchesPage() {
  const [tab, setTab] = useState<'shop' | 'lotes'>('shop');
  const [organizationType, setOrganizationType] = useState<'COMPANY' | 'CHURCH'>('COMPANY');
  const [buyerName, setBuyerName] = useState('');
  const [buyerCpf, setBuyerCpf] = useState('');
  const [buyerWhatsapp, setBuyerWhatsapp] = useState('');
  const [csvContent, setCsvContent] = useState(SAMPLE_CSV);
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

  async function handleDryRun() {
    setError(null);
    setLoading(true);
    try {
      const res = await fetch('/api/batches/dry-run', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ csvContent }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.message ?? 'Erro ao validar planilha.');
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
      const res = await fetch('/api/batches', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'idempotency-key': `web-batch-${crypto.randomUUID()}`,
        },
        body: JSON.stringify({
          organizationType,
          fileName: 'lote-web.csv',
          csvContent,
          buyer: { name: buyerName, cpf: buyerCpf, whatsapp: buyerWhatsapp },
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.message ?? data.error ?? 'Erro ao criar lote consolidado.');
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
      <h1 className="brand-greeting">Shop</h1>

      <div className="swile-seg" style={{ margin: '18px 0 18px' }}>
        <button
          type="button"
          className="swile-seg-btn"
          data-active={tab === 'shop'}
          onClick={() => setTab('shop')}
        >
          Cartões-Presente
        </button>
        <button
          type="button"
          className="swile-seg-btn"
          data-active={tab === 'lotes'}
          onClick={() => setTab('lotes')}
        >
          Empresas &amp; Igrejas
        </button>
      </div>

      {tab === 'shop' ? (
        <div style={{ display: 'grid', gap: 12 }}>
          <p style={{ margin: '0 0 4px', fontSize: 14, color: '#6b7280' }}>
            Escolha uma ocasião e envie um PixCard personalizado em segundos.
          </p>
          {GIFT_CARD_THEMES.map((theme) => (
            <Link
              key={theme.id}
              href={`/?tema=${theme.id}&novo=1`}
              className="action-tile"
              style={{ padding: 14 }}
            >
              <div className="wallet-row-left">
                <div
                  style={{
                    width: 54,
                    height: 38,
                    borderRadius: 11,
                    background: theme.gradient,
                    flexShrink: 0,
                    display: 'flex',
                    alignItems: 'flex-end',
                    justifyContent: 'flex-start',
                    padding: '4px 6px',
                    color: '#fff',
                    fontSize: 9,
                    fontWeight: 800,
                    boxShadow: '0 4px 10px rgba(18,20,24,0.12)',
                  }}
                >
                  PIX
                </div>
                <div>
                  <div style={{ fontSize: 15.5, fontWeight: 700 }}>{theme.name}</div>
                  <div style={{ fontSize: 12.5, color: '#6b7280', marginTop: 2 }}>{theme.tagline}</div>
                </div>
              </div>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#121418" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
                <path d="m9 18 6-6-6-6" />
              </svg>
            </Link>
          ))}
        </div>
      ) : (
        <form onSubmit={handleCreateBatch} className="wallet-card">
          <div className="wallet-card-header">
            <span>Envio em Lote CSV</span>
            <span className="wallet-card-meta">Pix único</span>
          </div>

          <div className="wallet-card-body" style={{ padding: 18, gap: 14 }}>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <button
                type="button"
                className="pill-choice"
                data-active={organizationType === 'COMPANY'}
                onClick={() => setOrganizationType('COMPANY')}
              >
                Empresa
              </button>
              <button
                type="button"
                className="pill-choice"
                data-active={organizationType === 'CHURCH'}
                onClick={() => setOrganizationType('CHURCH')}
              >
                Igreja
              </button>
            </div>

            <div>
              <label className="clean-label">Responsável pelo envio</label>
              <input
                required
                placeholder="Nome completo"
                value={buyerName}
                onChange={(e) => setBuyerName(e.target.value)}
                className="clean-input"
              />
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <div>
                <label className="clean-label">CPF</label>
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

            <div>
              <label className="clean-label">Lista CSV (nome;cpf;whatsapp;valor_reais;tema;mensagem)</label>
              <textarea
                rows={5}
                value={csvContent}
                onChange={(e) => setCsvContent(e.target.value)}
                className="clean-input"
                style={{ fontFamily: 'ui-monospace, SFMono-Regular, monospace', fontSize: 12.5 }}
              />
            </div>

            {error && <div className="error-box">{error}</div>}

            <div style={{ display: 'grid', gap: 8 }}>
              <button type="button" disabled={loading} onClick={handleDryRun} className="btn-secondary">
                Validar lista antes
              </button>
              <button type="submit" disabled={loading} className="btn-primary">
                {loading ? 'Processando...' : 'Gerar Pix consolidado'}
              </button>
            </div>

            {dryRun && (
              <div className="wallet-group">
                <div className="wallet-row" style={{ padding: '12px 14px', cursor: 'default' }}>
                  <span className="row-label" style={{ fontSize: 14 }}>Linhas válidas</span>
                  <span className="row-value" style={{ fontSize: 14.5, color: '#059669' }}>
                    {dryRun.validCount} ok {dryRun.invalidCount > 0 ? `• ${dryRun.invalidCount} erro(s)` : ''}
                  </span>
                </div>
                <div className="wallet-row" style={{ padding: '12px 14px', cursor: 'default' }}>
                  <span className="row-label" style={{ fontSize: 14 }}>Total Pix consolidado</span>
                  <span className="row-value" style={{ fontSize: 15 }}>
                    {formatBrl(dryRun.consolidatedPricing.totalGrossCents)}
                  </span>
                </div>
                {dryRun.invalidRows.length > 0 && (
                  <div style={{ padding: '10px 14px', fontSize: 12.5, color: '#be123c', background: '#fff1f2' }}>
                    {dryRun.invalidRows.map((r) => (
                      <div key={r.lineNumber}>Linha {r.lineNumber}: {r.errors.join(', ')}</div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {createdOrder && (
              <div className="wallet-group" style={{ borderColor: '#a7f3d0' }}>
                <div className="wallet-row" style={{ background: '#ecfdf5', cursor: 'default' }}>
                  <div>
                    <div className="row-label" style={{ fontWeight: 700, color: '#065f46' }}>
                      Lote criado ({createdOrder.giftCardCount} cartões)
                    </div>
                    <div className="row-sublabel" style={{ color: '#047857' }}>
                      {createdOrder.status === 'PAID' ? 'Pago e liberado para envio' : 'Aguardando pagamento do Pix'}
                    </div>
                  </div>
                  <span className="row-value" style={{ color: '#065f46' }}>
                    {formatBrl(createdOrder.pricing.totalGrossCents)}
                  </span>
                </div>
                {createdOrder.status === 'PENDING_PAYMENT' && (
                  <div style={{ padding: 12 }}>
                    <button type="button" onClick={handleSimulateConsolidatedPayment} className="btn-emerald">
                      Simular pagamento do lote
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </form>
      )}
    </main>
  );
}
