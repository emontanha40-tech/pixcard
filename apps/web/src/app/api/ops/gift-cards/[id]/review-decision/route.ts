import { NextResponse } from 'next/server';

const API_BASE = process.env.API_INTERNAL_URL ?? 'http://127.0.0.1:3100';

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const token = request.headers.get('x-ops-token') ?? '';
  const body = await request.text();
  const res = await fetch(`${API_BASE}/api/v1/ops/gift-cards/${encodeURIComponent(id)}/review-decision`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(token ? { 'x-ops-token': token } : {}),
    },
    body,
    cache: 'no-store',
  });
  return NextResponse.json(await res.json(), { status: res.status });
}
