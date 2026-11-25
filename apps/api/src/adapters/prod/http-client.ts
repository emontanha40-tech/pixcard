import { createHmac, timingSafeEqual } from 'node:crypto';
import type { Cents } from '@pixcard/core';

/**
 * Converts integer cents to an exact decimal string ("100.00") without
 * ever using floating-point division or Number.toFixed.
 */
export function centsToDecimalString(cents: Cents): string {
  const whole = Math.trunc(cents / 100);
  const frac = Math.abs(cents % 100)
    .toString()
    .padStart(2, '0');
  return `${whole}.${frac}`;
}

/**
 * Parses a BRL decimal string or numeric provider amount into integer cents
 * using string splitting to avoid IEEE-754 float drift.
 */
export function decimalStringToCents(raw: string | number): number {
  const normalized = String(raw).trim().replace(',', '.');
  const match = /^(-?\d+)(?:\.(\d+))?$/.exec(normalized);
  if (!match) {
    throw new Error('Invalid monetary amount received from provider');
  }
  const whole = Number.parseInt(match[1]!, 10);
  const fracRaw = (match[2] ?? '').padEnd(2, '0').slice(0, 2);
  const frac = Number.parseInt(fracRaw, 10);
  return whole >= 0 ? whole * 100 + frac : whole * 100 - frac;
}

export function timingSafeEqualsString(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

export function verifyHmacSha256Hex(rawBody: string, secret: string, receivedSignature: string): boolean {
  const cleaned = receivedSignature.trim().replace(/^sha256=/i, '');
  if (!cleaned) return false;
  const expected = createHmac('sha256', secret).update(rawBody, 'utf8').digest('hex');
  return timingSafeEqualsString(expected, cleaned);
}

export interface ProviderRequestOptions {
  url: string;
  method?: 'GET' | 'POST' | 'PUT';
  headers?: Record<string, string>;
  body?: unknown;
  timeoutMs?: number;
  providerName: string;
}

export async function providerJsonRequest<T>(options: ProviderRequestOptions): Promise<T> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), options.timeoutMs ?? 15_000);

  try {
    const response = await fetch(options.url, {
      method: options.method ?? 'POST',
      headers: {
        accept: 'application/json',
        ...(options.body !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(options.headers ?? {}),
      },
      ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
      signal: controller.signal,
    });

    const text = await response.text();
    if (!response.ok) {
      // Never include raw provider response bodies containing potential PII in thrown errors
      throw new Error(`${options.providerName} HTTP ${response.status}`);
    }

    if (!text.trim()) {
      return {} as T;
    }

    return JSON.parse(text) as T;
  } catch (err) {
    if ((err as Error).name === 'AbortError') {
      throw new Error(`${options.providerName} request timeout`);
    }
    throw err;
  } finally {
    clearTimeout(timeout);
  }
}

export function requireEnv(env: NodeJS.ProcessEnv, key: string): string {
  const value = env[key]?.trim();
  if (!value) {
    throw new Error(`Missing required production environment variable: ${key}`);
  }
  return value;
}
