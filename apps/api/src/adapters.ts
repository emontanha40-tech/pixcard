import {
  MockNfseAdapter,
  MockPixCashInAdapter,
  MockPixPayoutDictAdapter,
  MockWhatsAppAdapter,
  type NfsePort,
  type PixCashInPort,
  type PixPayoutDictPort,
  type WhatsAppPort,
} from '@pixcard/core';
import { requireEnv } from './adapters/prod/http-client.js';
import { HttpNfseAdapter, type NfseProviderKind } from './adapters/prod/nfse.adapter.js';
import { HttpPixCashInAdapter, type PixCashInProviderKind } from './adapters/prod/pix-cash-in.adapter.js';
import { HttpPixPayoutDictAdapter, type PixPayoutProviderKind } from './adapters/prod/pix-payout-dict.adapter.js';
import { HttpWhatsAppAdapter, type WhatsAppProviderKind } from './adapters/prod/whatsapp.adapter.js';

export type AdapterMode = 'mock' | 'hybrid' | 'production';

export interface ExternalAdapters {
  mode: AdapterMode;
  pixCashIn: PixCashInPort;
  pixPayoutDict: PixPayoutDictPort;
  nfse: NfsePort;
  whatsapp: WhatsAppPort;
}

function parsePixCashInProvider(raw: string | undefined): PixCashInProviderKind {
  const val = (raw ?? 'asaas').trim().toLowerCase();
  if (val === 'asaas' || val === 'woovi' || val === 'celcoin' || val === 'generic_http') return val;
  throw new Error(`Unsupported PIX_CASHIN_PROVIDER="${val}"`);
}

function parsePixPayoutProvider(raw: string | undefined): PixPayoutProviderKind {
  const val = (raw ?? 'asaas').trim().toLowerCase();
  if (val === 'asaas' || val === 'woovi' || val === 'celcoin' || val === 'generic_http') return val;
  throw new Error(`Unsupported PIX_PAYOUT_PROVIDER="${val}"`);
}

function parseNfseProvider(raw: string | undefined): NfseProviderKind {
  const val = (raw ?? 'focus_nfe').trim().toLowerCase();
  if (val === 'focus_nfe' || val === 'plugnotas' || val === 'asaas' || val === 'generic_http') return val;
  throw new Error(`Unsupported NFSE_PROVIDER="${val}"`);
}

function parseWhatsAppProvider(raw: string | undefined): WhatsAppProviderKind {
  const val = (raw ?? 'meta_cloud').trim().toLowerCase();
  if (val === 'meta_cloud' || val === 'evolution') return val;
  throw new Error(`Unsupported WHATSAPP_PROVIDER="${val}"`);
}

function validateProductionSecurityEnv(env: NodeJS.ProcessEnv): void {
  const otpPepper = requireEnv(env, 'OTP_PEPPER');
  if (otpPepper.length < 32) {
    throw new Error('OTP_PEPPER must have at least 32 characters in production mode');
  }
  const publicUrl = requireEnv(env, 'PUBLIC_WEB_URL');
  if (!publicUrl.startsWith('https://')) {
    throw new Error('PUBLIC_WEB_URL must start with https:// in production mode');
  }
  const opsToken = requireEnv(env, 'OPS_ADMIN_TOKEN');
  if (opsToken.length < 24) {
    throw new Error('OPS_ADMIN_TOKEN must have at least 24 characters in production mode');
  }
}

function buildProdPixCashIn(env: NodeJS.ProcessEnv): PixCashInPort {
  const provider = parsePixCashInProvider(env.PIX_CASHIN_PROVIDER);
  return new HttpPixCashInAdapter({
    provider,
    baseUrl: requireEnv(env, 'PIX_CASHIN_BASE_URL'),
    apiKey: requireEnv(env, 'PIX_CASHIN_API_KEY'),
    webhookSecret: requireEnv(env, 'PIX_CASHIN_WEBHOOK_SECRET'),
    pixAddressKey: env.PIX_CASHIN_ADDRESS_KEY?.trim(),
  });
}

function buildProdPixPayoutDict(env: NodeJS.ProcessEnv): PixPayoutDictPort {
  const provider = parsePixPayoutProvider(env.PIX_PAYOUT_PROVIDER ?? env.PIX_CASHIN_PROVIDER);
  return new HttpPixPayoutDictAdapter({
    provider,
    baseUrl: requireEnv(env, 'PIX_PAYOUT_BASE_URL'),
    apiKey: requireEnv(env, 'PIX_PAYOUT_API_KEY'),
  });
}

function buildProdNfse(env: NodeJS.ProcessEnv): NfsePort {
  const provider = parseNfseProvider(env.NFSE_PROVIDER);
  return new HttpNfseAdapter({
    provider,
    baseUrl: requireEnv(env, 'NFSE_BASE_URL'),
    apiKey: requireEnv(env, 'NFSE_API_KEY'),
    issuerCnpj: requireEnv(env, 'NFSE_ISSUER_CNPJ'),
    municipalServiceCode: requireEnv(env, 'NFSE_SERVICE_CODE'),
  });
}

function buildProdWhatsApp(env: NodeJS.ProcessEnv): WhatsAppPort {
  const provider = parseWhatsAppProvider(env.WHATSAPP_PROVIDER);
  return new HttpWhatsAppAdapter({
    provider,
    baseUrl: requireEnv(env, 'WHATSAPP_BASE_URL'),
    apiKey: requireEnv(env, 'WHATSAPP_API_KEY'),
    senderId: requireEnv(env, 'WHATSAPP_SENDER_ID'),
  });
}

export function createExternalAdapters(
  rawMode = process.env.ADAPTER_MODE ?? 'mock',
  env: NodeJS.ProcessEnv = process.env,
): ExternalAdapters {
  const mode = rawMode.trim().toLowerCase();

  if (mode === 'mock') {
    return {
      mode: 'mock',
      pixCashIn: new MockPixCashInAdapter(),
      pixPayoutDict: new MockPixPayoutDictAdapter(),
      nfse: new MockNfseAdapter(),
      whatsapp: new MockWhatsAppAdapter(),
    };
  }

  if (mode === 'production') {
    validateProductionSecurityEnv(env);
    return {
      mode: 'production',
      pixCashIn: buildProdPixCashIn(env),
      pixPayoutDict: buildProdPixPayoutDict(env),
      nfse: buildProdNfse(env),
      whatsapp: buildProdWhatsApp(env),
    };
  }

  if (mode === 'hybrid') {
    return {
      mode: 'hybrid',
      pixCashIn: env.PIX_CASHIN_BASE_URL ? buildProdPixCashIn(env) : new MockPixCashInAdapter(),
      pixPayoutDict: env.PIX_PAYOUT_BASE_URL ? buildProdPixPayoutDict(env) : new MockPixPayoutDictAdapter(),
      nfse: env.NFSE_BASE_URL ? buildProdNfse(env) : new MockNfseAdapter(),
      whatsapp: env.WHATSAPP_BASE_URL ? buildProdWhatsApp(env) : new MockWhatsAppAdapter(),
    };
  }

  throw new Error(`Unsupported ADAPTER_MODE="${rawMode}". Allowed values: mock, hybrid, production.`);
}
