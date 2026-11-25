'use client';

import Link from 'next/link';
import { useState } from 'react';
import { IASD_DEPARTMENTS, IASD_ROLES } from '@pixcard/core/browser';

const IASD_SAMPLE_CSV = [
  'nome;cpf;whatsapp;valor_reais;tema;mensagem',
  'Maria Oliveira;52998224725;(11) 98765-4321;150,00;bencao;Destaque Escola Sabatina - Professora de Adultos. Obrigado pela dedicacao!',
  'Carlos Santos;11144477735;(21) 99988-7766;150,00;bencao;Premiacao de Lideranca - Diretor de Desbravadores. Deus abencoe seu ministerio!',
  'Ana Souza;52998224725;(11) 97777-2222;100,00;bencao;Homenagem do Departamento - Lider do Ministerio da Mulher.',
].join('\n');

const COMPANY_SAMPLE_CSV = [
  'nome;cpf;whatsapp;valor_reais;tema;mensagem',
  'Maria Oliveira;52998224725;(11) 98765-4321;200,00;metas;Premiacao por meta atingida no mes!',
  'Carlos Santos;11144477735;(21) 99988-7766;150,00;metas;Reconhecimento pelo excelente resultado!',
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

export default function IgrejaAndBatchesPage() {
  const [tab, setTab] = useState<'iasd' | 'lotes'>('iasd');
  const [selectedCategory, setSelectedCategory] = useState<string>('todos');
  const [organizationType, setOrganizationType] = useState<'CHURCH' | 'COMPANY'>('CHURCH');
  const [buyerName, setBuyerName] = useState('');
  const [buyerCpf, setBuyerCpf] = useState('');
  const [buyerWhatsapp, setBuyerWhatsapp] = useState('');
  const [csvContent, setCsvContent] = useState(IASD_SAMPLE_CSV);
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

  const filteredDepartments =
    selectedCategory === 'todos'
      ? IASD_DEPARTMENTS
      : IASD_DEPARTMENTS.filter((d) => d.category === selectedCategory);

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
          fileName: organizationType === 'CHURCH' ? 'lote-iasd.csv' : 'lote-empresa.csv',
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
      <h1 className="page-title">Igreja Adventista &amp; Lotes</h1>
      <p style={{ margin: '6px 0 16px', fontSize: 13.5, color: '#71717a', lineHeight: 1.45 }}>
        Premie líderes de departamentos, professores da Escola Sabatina ou envie lotes em um único Pix.
      </p>

      <div className="seg-control" style={{ marginBottom: 16 }}>
        <button type="button" className="seg-btn" data-active={tab === 'iasd'} onClick={() => setTab('iasd')}>
          Departamentos IASD
        </button>
        <button type="button" className="seg-btn" data-active={tab === 'lotes'} onClick={() => setTab('lotes')}>
          Envio em Lote (CSV)
        </button>
      </div>

      {tab === 'iasd' ? (
        <div style={{ display: 'grid', gap: 14 }}>
          {/* Highlight: Sabbath School Teachers Awards */}
          <section className="surface-card" style={{ display: 'grid', gap: 10 }}>
            <div style={{ fontSize: 14.5, fontWeight: 700 }}>Professores da Escola Sabatina</div>
            <div style={{ fontSize: 12.5, color: '#71717a' }}>
              Selecione a classe para premiar o professor diretamente via PixCard:
            </div>
            <div style={{ display: 'grid', gap: 8 }}>
              {IASD_ROLES.filter((r) => r.group === 'escola_sabatina').map((role) => (
                <Link
                  key={role.id}
                  href={`/?modo=iasd&depto=escola_sabatina&cargo=${role.id}`}
                  className="action-tile"
                  style={{ padding: '12px 13px' }}
                >
                  <span style={{ fontSize: 13.5, fontWeight: 600 }}>{role.name}</span>
                  <span style={{ fontSize: 12.5, fontWeight: 700, color: '#1b3b2f' }}>Premiar →</span>
                </Link>
              ))}
            </div>
          </section>

          {/* All 22 IASD Departments */}
          <section className="surface-card" style={{ display: 'grid', gap: 10 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <span style={{ fontSize: 14.5, fontWeight: 700 }}>Departamentos e Oficiais ({filteredDepartments.length})</span>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 6 }}>
              {[
                { id: 'todos', label: 'Todos' },
                { id: 'lideranca', label: 'Oficiais' },
                { id: 'ensino', label: 'Ensino' },
                { id: 'ministerios', label: 'Ministérios' },
                { id: 'jovens_clubes', label: 'Clubes/JA' },
                { id: 'servico', label: 'Serviço' },
              ].map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  className="pill-choice"
                  data-active={selectedCategory === cat.id}
                  style={{ padding: '8px 4px', fontSize: 12 }}
                  onClick={() => setSelectedCategory(cat.id)}
                >
                  {cat.label}
                </button>
              ))}
            </div>

            <div className="summary-list">
              {filteredDepartments.map((dept) => {
                const defaultRole =
                  dept.id === 'ancionato'
                    ? 'anciao'
                    : dept.id === 'diaconato'
                      ? 'diacono_diaconisa'
                      : dept.id === 'secretaria_tesouraria'
                        ? 'tesoureiro'
                        : dept.id === 'escola_sabatina'
                          ? 'diretor_es'
                          : 'lider_depto';
                return (
                  <Link
                    key={dept.id}
                    href={`/?modo=iasd&depto=${dept.id}&cargo=${defaultRole}`}
                    className="summary-row"
                    style={{ textDecoration: 'none', color: '#18181b' }}
                  >
                    <span style={{ fontSize: 14, fontWeight: 600 }}>{dept.name}</span>
                    <span style={{ fontSize: 12.5, fontWeight: 700, color: '#1b3b2f', whiteSpace: 'nowrap' }}>
                      Premiar →
                    </span>
                  </Link>
                );
              })}
            </div>
          </section>
        </div>
      ) : (
        <form onSubmit={handleCreateBatch} className="surface-card" style={{ display: 'grid', gap: 14 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            <button
              type="button"
              className="pill-choice"
              data-active={organizationType === 'CHURCH'}
              onClick={() => {
                setOrganizationType('CHURCH');
                setCsvContent(IASD_SAMPLE_CSV);
              }}
            >
              Igreja (IASD)
            </button>
            <button
              type="button"
              className="pill-choice"
              data-active={organizationType === 'COMPANY'}
              onClick={() => {
                setOrganizationType('COMPANY');
                setCsvContent(COMPANY_SAMPLE_CSV);
              }}
            >
              Empresa
            </button>
          </div>

          <div>
            <label className="clean-label">Responsável pelo envio (Pastor / Tesoureiro / Gestor)</label>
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
              style={{ fontFamily: 'ui-monospace, SFMono-Regular, monospace', fontSize: 12 }}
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
            <div className="summary-list">
              <div className="summary-row" style={{ padding: '12px 14px' }}>
                <span style={{ fontSize: 14, color: '#3f3f46' }}>Linhas válidas</span>
                <strong style={{ color: '#1b3b2f' }}>
                  {dryRun.validCount} ok {dryRun.invalidCount > 0 ? `• ${dryRun.invalidCount} erro(s)` : ''}
                </strong>
              </div>
              <div className="summary-row" style={{ padding: '12px 14px' }}>
                <span style={{ fontSize: 14, color: '#3f3f46' }}>Total Pix consolidado</span>
                <strong>{formatBrl(dryRun.consolidatedPricing.totalGrossCents)}</strong>
              </div>
              {dryRun.invalidRows.length > 0 && (
                <div style={{ padding: '10px 14px', fontSize: 12.5, color: '#991b1b', background: '#fef2f2' }}>
                  {dryRun.invalidRows.map((r) => (
                    <div key={r.lineNumber}>Linha {r.lineNumber}: {r.errors.join(', ')}</div>
                  ))}
                </div>
              )}
            </div>
          )}

          {createdOrder && (
            <div className="summary-list">
              <div className="summary-row" style={{ background: '#eef3f0' }}>
                <div>
                  <div style={{ fontWeight: 700, color: '#1b3b2f' }}>Lote criado ({createdOrder.giftCardCount} cartões)</div>
                  <div style={{ fontSize: 12.5, color: '#3f3f46', marginTop: 2 }}>
                    {createdOrder.status === 'PAID' ? 'Pago e liberado para envio' : 'Aguardando pagamento do Pix'}
                  </div>
                </div>
                <strong style={{ color: '#1b3b2f' }}>{formatBrl(createdOrder.pricing.totalGrossCents)}</strong>
              </div>
              {createdOrder.status === 'PENDING_PAYMENT' && (
                <div style={{ padding: 12 }}>
                  <button type="button" onClick={handleSimulateConsolidatedPayment} className="btn-accent">
                    Simular pagamento do lote
                  </button>
                </div>
              )}
            </div>
          )}
        </form>
      )}
    </main>
  );
}
