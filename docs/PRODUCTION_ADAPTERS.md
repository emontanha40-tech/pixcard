# Guia de Migração para Provedores Reais (Production Adapters)

O **PixCard** foi construído em arquitetura **Ports & Adapters** (`packages/core/src/ports/index.ts`). Nenhuma regra de negócio, Ledger, trava DICT CPF ou cálculo em centavos precisa ser alterada ao migrar dos `MockAdapters` para produção.

## Checklist de Troca (`ADAPTER_MODE=production`)

1. **`PixCashInPort` (Gateway Pix Entrada + Estorno):**
   - Criar `apps/api/src/adapters/prod/pix-cash-in.adapter.ts` implementando `createCharge`, `verifyAndParseWebhook` (verificação criptográfica mTLS/HMAC do provedor) e `requestRefund` (repassando `idempotencyKey`).
2. **`PixPayoutDictPort` (Consulta DICT + Pix Saída):**
   - Criar `apps/api/src/adapters/prod/pix-payout-dict.adapter.ts` implementando `lookupDictKey` (retornando CPF normalizado do titular real) e `executePayout` (enviando `idempotencyKey` no cabeçalho do provedor).
3. **`NfsePort` (Emissão Fiscal Exclusiva sobre a Taxa):**
   - Criar `apps/api/src/adapters/prod/nfse.adapter.ts` emitindo NFS-e exclusivamente sobre `serviceFeeCents` (nunca sobre o valor líquido do presente).
4. **`WhatsAppPort` (WhatsApp Business Cloud API / Provedor Oficial):**
   - Criar `apps/api/src/adapters/prod/whatsapp.adapter.ts` com templates aprovados para envio do cartão, OTP de 6 dígitos e notificações de resgate/estorno.
5. **Variáveis de Ambiente Obrigatórias em Produção:**
   - `ADAPTER_MODE=production` (desativa automaticamente todas as rotas `/api/v1/mock/*` e `mockUnboxingPath`).
   - `OTP_PEPPER` (segredo criptográfico forte de 32+ bytes).
   - `PUBLIC_WEB_URL` (domínio HTTPS oficial do PixCard).
   - `DATABASE_URL` (PostgreSQL gerenciado com SSL + backup criptografado) e `REDIS_URL` (Redis com senha/TLS).
