import { NextResponse } from 'next/server';

const API_BASE = process.env.API_INTERNAL_URL ?? 'http://127.0.0.1:3100';

export async function GET(
  _request: Request,
  context: { params: Promise<{ orderId: string }> },
) {
  const { orderId } = await context.params;
  const res = await fetch(`${API_BASE}/api/v1/orders/${encodeURIComponent(orderId)}`, {
    cache: 'no-store',
  });
  const data = await res.json();
  return NextResponse.json(data, { status: res.status });
}
