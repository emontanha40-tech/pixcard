import { maskCpf, stripNonDigits } from './cpf.js';

const SENSITIVE_KEY_RULES: Record<string, 'cpf' | 'phone' | 'pixKey' | 'name' | 'secret'> = {
  cpf: 'cpf',
  recipientcpf: 'cpf',
  holdercpf: 'cpf',
  buyercpf: 'cpf',
  dictholdercpf: 'cpf',
  document: 'cpf',
  phone: 'phone',
  whatsapp: 'phone',
  recipientwhatsapp: 'phone',
  buyerwhatsapp: 'phone',
  pixkey: 'pixKey',
  key: 'pixKey',
  name: 'name',
  fullname: 'name',
  recipientname: 'name',
  buyername: 'name',
  holdername: 'name',
  otp: 'secret',
  otpcode: 'secret',
  code: 'secret',
  token: 'secret',
  publictoken: 'secret',
  secret: 'secret',
  password: 'secret',
  authorization: 'secret',
  signature: 'secret',
};

export function maskPhone(input: string): string {
  const digits = stripNonDigits(input);
  if (digits.length < 8) {
    return '[REDACTED_PHONE]';
  }
  const prefix = digits.slice(0, Math.min(4, digits.length - 4));
  const suffix = digits.slice(-4);
  return `${prefix}****${suffix}`;
}

export function maskPixKey(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) {
    return '[REDACTED_PIX_KEY]';
  }
  if (trimmed.includes('@')) {
    const [user, domain] = trimmed.split('@');
    const safeUser = user ? `${user.slice(0, 2)}***` : '***';
    return `${safeUser}@${domain ?? '***'}`;
  }
  const digits = stripNonDigits(trimmed);
  if (digits.length === 11 && trimmed.replace(/[.\-\s]/g, '') === digits) {
    return maskCpf(digits);
  }
  if (trimmed.length <= 6) {
    return '***';
  }
  return `${trimmed.slice(0, 3)}***${trimmed.slice(-3)}`;
}

export function maskName(input: string): string {
  const parts = input.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) {
    return '[REDACTED_NAME]';
  }
  return parts.map((part) => `${part[0] ?? '*'}***`).join(' ');
}

function scrubInlinePatterns(text: string): string {
  return text
    .replace(/\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/g, (match) => maskCpf(match))
    .replace(/\b(?:\+?55)?\s?\(?\d{2}\)?\s?9\d{4}-?\d{4}\b/g, (match) => maskPhone(match));
}

export function redactPiiValue(value: unknown, depth = 0): unknown {
  if (depth > 8 || value === null || value === undefined) {
    return value;
  }
  if (typeof value === 'string') {
    return scrubInlinePatterns(value);
  }
  if (Array.isArray(value)) {
    return value.map((item) => redactPiiValue(item, depth + 1));
  }
  if (typeof value === 'object') {
    const output: Record<string, unknown> = {};
    for (const [rawKey, rawVal] of Object.entries(value as Record<string, unknown>)) {
      const normalizedKey = rawKey.toLowerCase().replace(/[_-]/g, '');
      const rule = SENSITIVE_KEY_RULES[normalizedKey];
      if (rule && typeof rawVal === 'string') {
        if (rule === 'cpf') output[rawKey] = maskCpf(rawVal);
        else if (rule === 'phone') output[rawKey] = maskPhone(rawVal);
        else if (rule === 'pixKey') output[rawKey] = maskPixKey(rawVal);
        else if (rule === 'name') output[rawKey] = maskName(rawVal);
        else output[rawKey] = '[REDACTED]';
      } else if (rule) {
        output[rawKey] = '[REDACTED]';
      } else {
        output[rawKey] = redactPiiValue(rawVal, depth + 1);
      }
    }
    return output;
  }
  return value;
}

export function buildPinoRedactionConfig(): { paths: string[]; censor: string } {
  const fields = [
    'cpf',
    'recipientCpf',
    'recipient_cpf',
    'holderCpf',
    'dictHolderCpf',
    'dict_holder_cpf',
    'buyerCpf',
    'phone',
    'whatsapp',
    'recipientWhatsapp',
    'recipient_whatsapp',
    'pixKey',
    'pix_key',
    'otp',
    'otpCode',
    'recipientName',
    'recipient_name',
    'fullName',
    'password',
    'authorization',
  ];

  const paths: string[] = [];
  for (const field of fields) {
    paths.push(field, `*.${field}`, `*.*.${field}`, `req.body.${field}`, `req.headers.${field}`);
  }
  paths.push('req.headers.authorization', 'req.headers.cookie');

  return {
    paths,
    censor: '[REDACTED]',
  };
}
