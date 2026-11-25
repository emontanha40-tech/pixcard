import { calculateTaxaPorFora, GIFT_NET_PRESETS_CENTS } from '@pixcard/core';

export const dynamic = 'force-dynamic';

interface HealthPayload {
  status: string;
  dependencies?: {
    postgres: string;
    redis: string;
    ledgerBalanced: boolean;
  };
}

async function fetchApiHealth(): Promise<HealthPayload | null> {
  const apiUrl = process.env.API_INTERNAL_URL ?? 'http://127.0.0.1:3100';
  try {
    const res = await fetch(`${apiUrl}/health`, { cache: 'no-store' });
    if (!res.ok) return null;
    return (await res.json()) as HealthPayload;
  } catch {
    return null;
  }
}

function formatBrl(cents: number): string {
  return (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

export default async function HomePage() {
  const health = await fetchApiHealth();
  const samplePricing = calculateTaxaPorFora(GIFT_NET_PRESETS_CENTS[0]);

  return (
    <main
      style={{
        maxWidth: 880,
        margin: '0 auto',
        padding: '48px 24px',
      }}
    >
      <div
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 8,
          padding: '6px 14px',
          borderRadius: 999,
          background: 'rgba(16, 185, 129, 0.14)',
          border: '1px solid rgba(16, 185, 129, 0.35)',
          color: '#6ee7b7',
          fontSize: 13,
          fontWeight: 600,
          marginBottom: 20,
        }}
      >
        <span>PixCard • Fase 1 Ativa</span>
        <span>•</span>
        <span>{health?.status === 'ok' ? 'API + Ledger Saudáveis' : 'Verificando API'}</span>
      </div>

      <h1 style={{ fontSize: 40, lineHeight: 1.15, margin: '0 0 12px' }}>
        Vale-presente digital em dinheiro via Pix
      </h1>
      <p style={{ fontSize: 17, color: '#cbd5e1', maxWidth: 640, margin: '0 0 32px' }}>
        Fundação operacional pronta com Ledger imutável de partidas dobradas, centavos inteiros,
        trava de titularidade por CPF via DICT e arquitetura Ports &amp; Adapters.
      </p>

      <section
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
          gap: 16,
          marginBottom: 28,
        }}
      >
        <div
          style={{
            background: 'rgba(15, 23, 42, 0.65)',
            border: '1px solid rgba(148, 163, 184, 0.2)',
            borderRadius: 16,
            padding: 20,
          }}
        >
          <div style={{ fontSize: 12, color: '#94a3b8', textTransform: 'uppercase' }}>
            Exemplo Taxa por Fora
          </div>
          <div style={{ fontSize: 24, fontWeight: 700, marginTop: 6 }}>
            {formatBrl(samplePricing.netAmountCents)} + {formatBrl(samplePricing.feeCents)}
          </div>
          <div style={{ fontSize: 14, color: '#6ee7b7', marginTop: 4 }}>
            Total no Pix: {formatBrl(samplePricing.grossAmountCents)}
          </div>
        </div>

        <div
          style={{
            background: 'rgba(15, 23, 42, 0.65)',
            border: '1px solid rgba(148, 163, 184, 0.2)',
            borderRadius: 16,
            padding: 20,
          }}
        >
          <div style={{ fontSize: 12, color: '#94a3b8', textTransform: 'uppercase' }}>
            Infraestrutura Docker
          </div>
          <div style={{ fontSize: 15, marginTop: 8, lineHeight: 1.6 }}>
            PostgreSQL: <strong>{health?.dependencies?.postgres ?? 'indisponível'}</strong>
            <br />
            Redis / BullMQ: <strong>{health?.dependencies?.redis ?? 'indisponível'}</strong>
            <br />
            Ledger Balanceado:{' '}
            <strong>{health?.dependencies?.ledgerBalanced ? 'Sim' : 'Pendente'}</strong>
          </div>
        </div>
      </section>
    </main>
  );
}
