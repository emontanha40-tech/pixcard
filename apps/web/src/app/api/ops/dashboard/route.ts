import { NextRequest, NextResponse } from 'next/server';

const API_BASE = process.env.API_INTERNAL_URL ?? 'http://127.0.0.1:3100';

export async function GET(req: NextRequest) {
  const opsToken = req.headers.get('x-ops-token') ?? process.env.OPS_ADMIN_TOKEN ?? '';
  const res = await fetch(`${API_BASE}/api/v1/ops/dashboard`, {
    cache: 'no-store',
    headers: opsToken ? { 'x-ops-token': opsToken } : {},
  });
  return NextResponse.json(await res.json(), { status: res.status });
}
