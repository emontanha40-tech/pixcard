import { randomBytes } from 'node:crypto';
import type { Redis } from 'ioredis';
import type { PixKeyKind } from '@pixcard/core';

export interface StoredDictValidation {
  pixKey: string;
  holderCpf: string;
  holderName: string | null;
  bankName: string | null;
  keyType: PixKeyKind;
}

const DEFAULT_TTL_SECONDS = 30 * 60; // 30 minutes

export class DictValidationService {
  constructor(
    private readonly redis: Redis,
    private readonly prefix: string,
  ) {}

  private keyFor(token: string): string {
    return `${this.prefix}:dict-val:${token}`;
  }

  async issueToken(payload: StoredDictValidation): Promise<string> {
    const token = randomBytes(18).toString('base64url');
    await this.redis.set(this.keyFor(token), JSON.stringify(payload), 'EX', DEFAULT_TTL_SECONDS);
    return token;
  }

  async resolveToken(token: string): Promise<StoredDictValidation | null> {
    const clean = token.trim();
    if (!clean || clean.length > 128) return null;
    const raw = await this.redis.get(this.keyFor(clean));
    if (!raw) return null;
    try {
      return JSON.parse(raw) as StoredDictValidation;
    } catch {
      return null;
    }
  }
}
