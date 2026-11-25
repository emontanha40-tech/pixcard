'use client';

import { useState } from 'react';

const SAMPLE_CSV = [
  'nome;cpf;whatsapp;valor_reais;tema;mensagem',
  'Maria Oliveira;52998224725;(11) 98765-4321;100,00;metas;Parabens pelo resultado!',
  'Carlos Santos;11144477735;(21) 99988-7766;150,00;bencao;Gratidão por caminhar conosco!',
].join('\n');

function formatBrl(cents: number): string {
  return (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

export default function BatchesPage() {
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

  const inputStyle: React.CSSProperties = {
    width: '100%',
    padding: '10px 14px',
    borderRadius: 10,
    border: '1px solid rgba(148, 163, 184, 0.28)',
    background: 'rgba(15, 23, 42, 0.78)',
    color: '#f8fafc',
    fontSize: 14,
    boxSizing: 'border-box',
  };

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
        setError(data.message ?? 'Erro ao validar CSV.');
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
    <main style={{ maxWidth: 960, margin: '0 auto', padding: '40px 20px 64px' }}>
      <h1 style={{ fontSize: 34, margin: '0 0 10px' }}>Envio em Lote — Empresas &amp; Igrejas</h1>
      <p style={{ color: '#cbd5e1', margin: '0 0 28px' }}>
        Suba ou cole sua lista CSV, valide CPF e WhatsApp antes de gerar a cobrança e pague todos os
        presentes em um <strong>único Pix consolidado</strong>.
      </p>

      <form
        onSubmit={handleCreateBatch}
        style={{
          background: 'rgba(15, 23, 42, 0.75)',
          border: '1px solid rgba(148, 163, 184, 0.22)',
          borderRadius: 20,
          padding: 24,
          display: 'grid',
          gap: 16,
        }}
      >
        <div style={{ display: 'flex', gap: 12 }}>
          {(['COMPANY', 'CHURCH'] as const).map((type) => (
            <button
              key={type}
              type="button"
              onClick={() => setOrganizationType(type)}
              style={{
                padding: '10px 16px',
                borderRadius: 10,
                border: organizationType === type ? '2px solid #34d399' : '1px solid rgba(148,163,184,0.3)',
                background: organizationType === type ? 'rgba(16,185,129,0.18)' : 'transparent',
                color: '#f8fafc',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              {type === 'COMPANY' ? 'Empresa (Premiação/Metas)' : 'Igreja (Campanhas/Ação Social)'}
            </button>
          ))}
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
          <input
            required
            placeholder="Nome do responsável"
            value={buyerName}
            onChange={(e) => setBuyerName(e.target.value)}
            style={inputStyle}
          />
          <input
            required
            placeholder="CPF do responsável"
            value={buyerCpf}
            onChange={(e) => setBuyerCpf(e.target.value)}
            style={inputStyle}
          />
          <input
            required
            placeholder="WhatsApp do responsável"
            value={buyerWhatsapp}
            onChange={(e) => setBuyerWhatsapp(e.target.value)}
            style={inputStyle}
          />
        </div>

        <div>
          <label style={{ display: 'block', fontSize: 13, color: '#cbd5e1', marginBottom: 6 }}>
            CSV (colunas: nome;cpf;whatsapp;valor_reais;tema;mensagem)
          </label>
          <textarea
            rows={6}
            value={csvContent}
            onChange={(e) => setCsvContent(e.target.value)}
            style={{ ...inputStyle, fontFamily: 'monospace' }}
          />
        </div>

        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
          <button
            type="button"
            disabled={loading}
            onClick={handleDryRun}
            style={{
              padding: '11px 18px',
              borderRadius: 12,
              border: '1px solid rgba(148,163,184,0.35)',
              background: '#1e293b',
              color: '#f8fafc',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            Validar CSV (Dry-Run)
          </button>
          <button
            type="submit"
            disabled={loading}
            style={{
              padding: '11px 22px',
              borderRadius: 12,
              border: 'none',
              background: 'linear-gradient(135deg, #10b981, #0ea5e9)',
              color: '#032016',
              fontWeight: 800,
              cursor: 'pointer',
            }}
          >
            Gerar Pix Consolidado do Lote
          </button>
        </div>

        {error && <div style={{ color: '#fda4af', fontSize: 14 }}>{error}</div>}

        {dryRun && (
          <div style={{ padding: 16, borderRadius: 14, background: 'rgba(30, 41, 59, 0.65)', fontSize: 14 }}>
            <strong>Relatório Dry-Run:</strong> {dryRun.validCount} válidas • {dryRun.invalidCount} com erro • Total Pix
            Consolidado: <strong>{formatBrl(dryRun.consolidatedPricing.totalGrossCents)}</strong> (Líquido{' '}
            {formatBrl(dryRun.consolidatedPricing.totalNetCents)} + Taxa{' '}
            {formatBrl(dryRun.consolidatedPricing.totalFeeCents)})
            {dryRun.invalidRows.length > 0 && (
              <ul style={{ margin: '8px 0 0', color: '#fda4af' }}>
                {dryRun.invalidRows.map((row) => (
                  <li key={row.lineNumber}>
                    Linha {row.lineNumber}: {row.errors.join(', ')}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {createdOrder && (
          <div style={{ padding: 18, borderRadius: 14, background: 'rgba(16, 185, 129, 0.14)', fontSize: 14 }}>
            <div style={{ fontWeight: 800, fontSize: 16, marginBottom: 6 }}>
              Lote criado ({createdOrder.giftCardCount} cartões) — Status: {createdOrder.status}
            </div>
            <div>
              Pix Consolidado: <strong>{formatBrl(createdOrder.pricing.totalGrossCents)}</strong>
            </div>
            {createdOrder.status === 'PENDING_PAYMENT' && (
              <button
                type="button"
                onClick={handleSimulateConsolidatedPayment}
                style={{
                  marginTop: 12,
                  padding: '10px 16px',
                  borderRadius: 10,
                  border: 'none',
                  background: '#10b981',
                  color: '#032016',
                  fontWeight: 800,
                  cursor: 'pointer',
                }}
              >
                Simular Pagamento Pix Consolidado (Modo Mock)
              </button>
            )}
          </div>
        )}
      </form>
    </main>
  );
}
