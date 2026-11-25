import { NextResponse } from 'next/server';

const API_BASE = process.env.API_INTERNAL_URL ?? 'http://127.0.0.1:3100';

export async function GET(
  _request: Request,
  context: { params: Promise<{ token: string }> },
) {
  const { token } = await context.params;
  const res = await fetch(`${API_BASE}/api/v1/mock/unboxing/${encodeURIComponent(token)}/latest-otp`, {
    cache: 'no-store',
  });
  return NextResponse.json(await res.json(), { status: res.status });
}
