import { OpsDashboardView, type DashboardData } from '../../components/OpsDashboardView';

export const dynamic = 'force-dynamic';

export default async function OpsDashboardPage() {
  const apiUrl = process.env.API_INTERNAL_URL ?? 'http://127.0.0.1:3100';
  let data: DashboardData | null = null;
  let requiresAuth = false;

  try {
    const res = await fetch(`${apiUrl}/api/v1/ops/dashboard`, { cache: 'no-store' });
    if (res.status === 401) {
      requiresAuth = true;
    } else if (res.ok) {
      data = (await res.json()) as DashboardData;
    }
  } catch {
    data = null;
  }

  return (
    <main>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
        <div>
          <span
            style={{
              display: 'inline-block',
              fontSize: 10,
              fontWeight: 800,
              textTransform: 'uppercase',
              letterSpacing: 0.6,
              padding: '3px 8px',
              borderRadius: 999,
              background: '#e6f7f1',
              color: '#065f46',
              marginBottom: 6,
            }}
          >
            PixCard Business • Connect
          </span>
          <h1 className="page-title">Central de Operações</h1>
        </div>
      </div>
      <p style={{ color: '#6c827d', fontSize: 13.5, margin: '6px 0 14px', lineHeight: 1.45 }}>
        Conciliação em partidas dobradas, trava de emergência, fila de análise e simulador de rentabilidade.
      </p>
      <OpsDashboardView initialData={data} requiresAuth={requiresAuth} />
    </main>
  );
}
