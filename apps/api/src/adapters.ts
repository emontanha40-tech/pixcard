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

export interface ExternalAdapters {
  mode: 'mock';
  pixCashIn: PixCashInPort;
  pixPayoutDict: PixPayoutDictPort;
  nfse: NfsePort;
  whatsapp: WhatsAppPort;
}

export function createExternalAdapters(mode = process.env.ADAPTER_MODE ?? 'mock'): ExternalAdapters {
  if (mode !== 'mock') {
    throw new Error(`Unsupported ADAPTER_MODE="${mode}" in Phase 1 (only "mock" is enabled)`);
  }

  return {
    mode: 'mock',
    pixCashIn: new MockPixCashInAdapter(),
    pixPayoutDict: new MockPixPayoutDictAdapter(),
    nfse: new MockNfseAdapter(),
    whatsapp: new MockWhatsAppAdapter(),
  };
}
