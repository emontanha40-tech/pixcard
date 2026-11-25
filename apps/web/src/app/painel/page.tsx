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
      <h1 className="page-title">Gestão &amp; Conciliação</h1>
      <p style={{ color: '#6c827d', fontSize: 14, margin: '6px 0 12px', lineHeight: 1.5 }}>
        Acompanhe o livro contábil, notas fiscais sobre a taxa e bloqueios de segurança.
      </p>
      <OpsDashboardView initialData={data} requiresAuth={requiresAuth} />
    </main>
  );
}
