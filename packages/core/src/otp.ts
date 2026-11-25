import { createHash, randomInt, timingSafeEqual } from 'node:crypto';

export function generateOtpCode(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, '0');
}

export function isValidOtpFormat(code: string): boolean {
  return /^\d{6}$/.test(code.trim());
}

export function hashOtpCode(giftCardId: string, otpCode: string, pepper = process.env.OTP_PEPPER ?? 'pixcard-otp-pepper'): string {
  return createHash('sha256')
    .update(`${pepper}:${giftCardId}:${otpCode.trim()}`)
    .digest('hex');
}

export function verifyOtpHash(giftCardId: string, candidateOtp: string, expectedHashHex: string): boolean {
  if (!isValidOtpFormat(candidateOtp)) {
    return false;
  }
  const candidateHash = hashOtpCode(giftCardId, candidateOtp);
  const a = Buffer.from(candidateHash, 'hex');
  const b = Buffer.from(expectedHashHex, 'hex');
  if (a.length !== b.length) {
    return false;
  }
  return timingSafeEqual(a, b);
}
