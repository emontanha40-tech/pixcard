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
      <h1 className="brand-greeting">Painel &amp; Ledger</h1>
      <p style={{ color: '#6b7280', fontSize: 14, margin: '12px 0 8px', lineHeight: 1.5 }}>
        Conciliação em tempo real, notas fiscais sobre a taxa e auditoria de segurança.
      </p>
      <OpsDashboardView initialData={data} requiresAuth={requiresAuth} />
    </main>
  );
}
