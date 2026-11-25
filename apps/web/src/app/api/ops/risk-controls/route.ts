import { NextResponse } from 'next/server';

const API_BASE = process.env.API_INTERNAL_URL ?? 'http://127.0.0.1:3100';

export async function GET(request: Request) {
  const token = request.headers.get('x-ops-token') ?? '';
  const res = await fetch(`${API_BASE}/api/v1/ops/risk-controls`, {
    headers: token ? { 'x-ops-token': token } : undefined,
    cache: 'no-store',
  });
  return NextResponse.json(await res.json(), { status: res.status });
}

export async function PUT(request: Request) {
  const token = request.headers.get('x-ops-token') ?? '';
  const body = await request.text();
  const res = await fetch(`${API_BASE}/api/v1/ops/risk-controls`, {
    method: 'PUT',
    headers: {
      'content-type': 'application/json',
      ...(token ? { 'x-ops-token': token } : {}),
    },
    body,
    cache: 'no-store',
  });
  return NextResponse.json(await res.json(), { status: res.status });
}
