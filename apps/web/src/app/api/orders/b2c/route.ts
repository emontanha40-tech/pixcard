import { NextResponse } from 'next/server';

const API_BASE = process.env.API_INTERNAL_URL ?? 'http://127.0.0.1:3100';

export async function POST(request: Request) {
  const body = await request.text();
  const idempotencyKey = request.headers.get('idempotency-key') ?? '';
  const res = await fetch(`${API_BASE}/api/v1/orders/b2c`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(idempotencyKey ? { 'idempotency-key': idempotencyKey } : {}),
    },
    body,
    cache: 'no-store',
  });
  const data = await res.json();
  return NextResponse.json(data, { status: res.status });
}
