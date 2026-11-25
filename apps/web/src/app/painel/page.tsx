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
    <main style={{ maxWidth: 1040, margin: '0 auto', padding: '40px 20px 64px' }}>
      <h1 style={{ fontSize: 34, margin: '0 0 8px' }}>Painel Operacional &amp; Conciliação do Ledger</h1>
      <p style={{ color: '#cbd5e1', margin: '0 0 28px' }}>
        Prova contábil em tempo real (partidas dobradas em centavos inteiros), NFS-e sobre taxas e auditoria LGPD.
      </p>
      <OpsDashboardView initialData={data} requiresAuth={requiresAuth} />
    </main>
  );
}
