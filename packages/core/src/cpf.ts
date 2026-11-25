export class InvalidCpfError extends Error {
  constructor(message = 'Invalid CPF') {
    super(message);
    this.name = 'InvalidCpfError';
  }
}

export class InvalidCnpjError extends Error {
  constructor(message = 'Invalid CNPJ') {
    super(message);
    this.name = 'InvalidCnpjError';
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

export function isValidCnpj(input: string): boolean {
  const digits = stripNonDigits(input);
  if (digits.length !== 14) {
    return false;
  }
  if (/^(\d)\1{13}$/.test(digits)) {
    return false;
  }

  const weights1 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  const weights2 = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];

  let sum = 0;
  for (let i = 0; i < 12; i++) {
    sum += Number(digits[i]) * weights1[i]!;
  }
  let remainder = sum % 11;
  const d1 = remainder < 2 ? 0 : 11 - remainder;
  if (d1 !== Number(digits[12])) {
    return false;
  }

  sum = 0;
  for (let i = 0; i < 13; i++) {
    sum += Number(digits[i]) * weights2[i]!;
  }
  remainder = sum % 11;
  const d2 = remainder < 2 ? 0 : 11 - remainder;
  return d2 === Number(digits[13]);
}

export function normalizeCpf(input: string): string {
  const digits = stripNonDigits(input);
  if (!isValidCpf(digits)) {
    throw new InvalidCpfError();
  }
  return digits;
}

export function normalizeCnpj(input: string): string {
  const digits = stripNonDigits(input);
  if (!isValidCnpj(digits)) {
    throw new InvalidCnpjError();
  }
  return digits;
}

export function normalizeCpfOrCnpj(input: string): string {
  const digits = stripNonDigits(input);
  if (digits.length === 11) {
    return normalizeCpf(digits);
  }
  if (digits.length === 14) {
    return normalizeCnpj(digits);
  }
  throw new InvalidCpfError('Informe um CPF (11 dígitos) ou CNPJ (14 dígitos) válido.');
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
  if (digits.length === 14) {
    return `**.***.${digits.slice(5, 8)}/${digits.slice(8, 12)}-**`;
  }
  if (digits.length !== 11) {
    return '[REDACTED_CPF]';
  }
  return `***.${digits.slice(3, 6)}.${digits.slice(6, 9)}-**`;
}
