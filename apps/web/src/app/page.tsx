import { BuyGiftCardFlow } from '../components/BuyGiftCardFlow';

export const dynamic = 'force-dynamic';

interface HealthPayload {
  status: string;
  phase?: number;
  dependencies?: {
    postgres: string;
    redis: string;
    ledgerBalanced: boolean;
  };
}

interface InvariantsPayload {
  adapterMode?: string;
}

async function fetchSystemStatus(): Promise<{ health: HealthPayload | null; adapterMode: string }> {
  const apiUrl = process.env.API_INTERNAL_URL ?? 'http://127.0.0.1:3100';
  try {
    const [healthRes, invRes] = await Promise.all([
      fetch(`${apiUrl}/health`, { cache: 'no-store' }),
      fetch(`${apiUrl}/api/v1/system/invariants`, { cache: 'no-store' }),
    ]);
    const health = healthRes.ok ? ((await healthRes.json()) as HealthPayload) : null;
    const inv = invRes.ok ? ((await invRes.json()) as InvariantsPayload) : null;
    return { health, adapterMode: inv?.adapterMode ?? 'mock' };
  } catch {
    return { health: null, adapterMode: 'mock' };
  }
}

export default async function HomePage() {
  const { health, adapterMode } = await fetchSystemStatus();

  return (
    <main
      style={{
        maxWidth: 1040,
        margin: '0 auto',
        padding: '40px 20px 64px',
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
          marginBottom: 18,
        }}
      >
        <span>PixCard v1.0</span>
        <span>•</span>
        <span>
          {health?.status === 'ok'
            ? adapterMode === 'production'
              ? 'Produção Ativa • Pix, DICT & NFS-e'
              : adapterMode === 'hybrid'
                ? 'Modo Híbrido Ativo'
                : 'Modo Demonstração • Fluxo Completo Ativo'
            : 'Verificando API'}
        </span>
      </div>

      <h1 style={{ fontSize: 38, lineHeight: 1.15, margin: '0 0 10px' }}>
        Presenteie em dinheiro via Pix com um cartão inesquecível
      </h1>
      <p style={{ fontSize: 16, color: '#cbd5e1', maxWidth: 680, margin: '0 0 32px' }}>
        Escolha o valor líquido do presente, personalize a arte e agende o disparo no WhatsApp.
        O presenteado recebe 100% do valor com trava de titularidade por CPF.
      </p>

      <BuyGiftCardFlow adapterMode={adapterMode} />
    </main>
  );
}
