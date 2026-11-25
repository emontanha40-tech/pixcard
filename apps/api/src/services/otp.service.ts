import { generateOtpCode, hashOtpCode, verifyOtpHash, type WhatsAppPort } from '@pixcard/core';
import type { Redis } from 'ioredis';

const OTP_TTL_SECONDS = 600; // 10 minutes
const MAX_OTP_ATTEMPTS = 5;

interface StoredOtpRecord {
  hash: string;
  attempts: number;
  issuedAt: number;
}

export class OtpService {
  constructor(
    private readonly redis: Redis,
    private readonly whatsapp: WhatsAppPort,
    private readonly keyPrefix = 'pixcard',
  ) {}

  private otpKey(giftCardId: string): string {
    return `${this.keyPrefix}:otp:${giftCardId}`;
  }

  async issueOtp(giftCardId: string, recipientWhatsapp: string): Promise<{ expiresInMinutes: number }> {
    const code = generateOtpCode();
    const record: StoredOtpRecord = {
      hash: hashOtpCode(giftCardId, code),
      attempts: 0,
      issuedAt: Date.now(),
    };

    await this.redis.set(this.otpKey(giftCardId), JSON.stringify(record), 'EX', OTP_TTL_SECONDS);

    await this.whatsapp.sendOtpCode({
      recipientWhatsapp,
      otpCode: code,
      expiresInMinutes: Math.floor(OTP_TTL_SECONDS / 60),
    });

    return { expiresInMinutes: Math.floor(OTP_TTL_SECONDS / 60) };
  }

  async verifyAndConsumeOtp(
    giftCardId: string,
    candidateOtp: string,
  ): Promise<{ valid: true } | { valid: false; reason: 'EXPIRED_OR_MISSING' | 'MAX_ATTEMPTS' | 'INVALID_CODE' }> {
    const key = this.otpKey(giftCardId);
    const raw = await this.redis.get(key);
    if (!raw) {
      return { valid: false, reason: 'EXPIRED_OR_MISSING' };
    }

    const record = JSON.parse(raw) as StoredOtpRecord;
    if (record.attempts >= MAX_OTP_ATTEMPTS) {
      await this.redis.del(key);
      return { valid: false, reason: 'MAX_ATTEMPTS' };
    }

    const isMatch = verifyOtpHash(giftCardId, candidateOtp, record.hash);
    if (!isMatch) {
      const nextAttempts = record.attempts + 1;
      if (nextAttempts >= MAX_OTP_ATTEMPTS) {
        await this.redis.del(key);
        return { valid: false, reason: 'MAX_ATTEMPTS' };
      }
      const ttl = await this.redis.ttl(key);
      await this.redis.set(
        key,
        JSON.stringify({ ...record, attempts: nextAttempts }),
        'EX',
        ttl > 0 ? ttl : OTP_TTL_SECONDS,
      );
      return { valid: false, reason: 'INVALID_CODE' };
    }

    await this.redis.del(key);
    return { valid: true };
  }
}
