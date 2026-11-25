import { stripNonDigits } from './cpf.js';

export class InvalidWhatsappError extends Error {
  constructor(message = 'Invalid Brazilian WhatsApp number (expected DDD + 9 digits)') {
    super(message);
    this.name = 'InvalidWhatsappError';
  }
}

export function normalizeBrazilianWhatsapp(input: string): string {
  let digits = stripNonDigits(input);
  if (digits.startsWith('55') && digits.length === 13) {
    digits = digits.slice(2);
  }
  if (digits.length !== 11 || digits[2] !== '9' || digits[0] === '0' || digits[1] === '0') {
    throw new InvalidWhatsappError();
  }
  return `+55${digits}`;
}

export function extractFirstName(fullName: string): string {
  const first = fullName.trim().split(/\s+/)[0];
  return first && first.length > 0 ? first : 'Você';
}
