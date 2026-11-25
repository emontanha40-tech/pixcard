export class InvalidCpfError extends Error {
  constructor(message = 'Invalid CPF') {
    super(message);
    this.name = 'InvalidCpfError';
  }
}

export function stripNonDigits(input: string): string {
  return input.replace(/\D/g, '');
}

export function isValidCpf(input: string): boolean {
  const digits = stripNonDigits(input);
  if (digits.length !== 11) {
    return false;
  }
  if (/^(\d)\1{10}$/.test(digits)) {
    return false;
  }

  let sum = 0;
  for (let i = 0; i < 9; i++) {
    sum += Number(digits[i]) * (10 - i);
  }
  let remainder = (sum * 10) % 11;
  if (remainder === 10) remainder = 0;
  if (remainder !== Number(digits[9])) {
    return false;
  }

  sum = 0;
  for (let i = 0; i < 10; i++) {
    sum += Number(digits[i]) * (11 - i);
  }
  remainder = (sum * 10) % 11;
  if (remainder === 10) remainder = 0;
  return remainder === Number(digits[10]);
}

export function normalizeCpf(input: string): string {
  const digits = stripNonDigits(input);
  if (!isValidCpf(digits)) {
    throw new InvalidCpfError();
  }
  return digits;
}

export function cpfsMatch(expectedCpf: string, candidateCpf: string): boolean {
  try {
    return normalizeCpf(expectedCpf) === normalizeCpf(candidateCpf);
  } catch {
    return false;
  }
}

export function maskCpf(input: string): string {
  const digits = stripNonDigits(input);
  if (digits.length !== 11) {
    return '[REDACTED_CPF]';
  }
  return `***.${digits.slice(3, 6)}.${digits.slice(6, 9)}-**`;
}
