import { NextResponse } from 'next/server';

const API_BASE = process.env.API_INTERNAL_URL ?? 'http://127.0.0.1:3100';

export async function POST(request: Request) {
  const body = await request.text();
  const forwardedFor = request.headers.get('x-forwarded-for') ?? '';
  const res = await fetch(`${API_BASE}/api/v1/dict/lookup`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(forwardedFor ? { 'x-forwarded-for': forwardedFor } : {}),
    },
    body,
    cache: 'no-store',
  });
  return NextResponse.json(await res.json(), { status: res.status });
}
