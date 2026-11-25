# Guia de Virada para Produção — PixCard v1.0

Os **4 Adapters de Produção** já estão implementados e testados em `apps/api/src/adapters/prod/`. Nenhuma linha de código de negócio, Ledger, trava DICT CPF ou cálculo em centavos precisa ser alterada para virar para dinheiro real.

## Modos de Operação (`ADAPTER_MODE`)

- **`mock`**: ambiente local/demonstração (simula Pix, DICT, NFS-e e WhatsApp; habilita botões de teste).
- **`hybrid`**: permite ativar provedores reais individualmente (basta preencher a `*_BASE_URL` e credenciais do provedor desejado; os demais permanecem em mock).
- **`production`**: exige **todas** as credenciais reais + segredos fortes (`fail-fast` na inicialização) e desativa automaticamente todas as rotas `/api/v1/mock/*` e `mockUnboxingPath`.

## Provedores Suportados Prontos para Plug-and-Play

1. **Pix Entrada + Webhook + Estorno (`PIX_CASHIN_PROVIDER`):**
   - `asaas` (Asaas API v3), `woovi` (OpenPix/Woovi) ou `generic_http`.
   - Webhook em `POST /api/v1/webhooks/pix/cash-in` validando assinatura `x-pix-signature`, `asaas-access-token` ou `x-webhook-signature` em tempo constante.
2. **Consulta DICT + Pix Saída Líquida (`PIX_PAYOUT_PROVIDER`):**
   - `asaas`, `woovi` ou `generic_http`.
   - Normaliza e valida CPF retornado pelo DICT antes de liberar qualquer transferência líquida idempotente.
3. **NFS-e Exclusiva sobre a Taxa (`NFSE_PROVIDER`):**
   - `focus_nfe`, `plugnotas`, `asaas` ou `generic_http`.
   - Emite estritamente sobre `serviceFeeCents` (taxa da plataforma), nunca sobre o valor do presente.
4. **WhatsApp (`WHATSAPP_PROVIDER`):**
   - `meta_cloud` (WhatsApp Business Cloud API oficial da Meta) ou `evolution` (Evolution API própria).

## Checklist Rápido para Virar para Dinheiro Real

1. Copiar `.env.example` para `.env` (permissão `chmod 600`, fora do Git).
2. Definir `ADAPTER_MODE=production`, `PUBLIC_WEB_URL=https://seu-dominio.com.br`, `OTP_PEPPER` (32+ caracteres aleatórios) e `OPS_ADMIN_TOKEN` (24+ caracteres aleatórios).
3. Preencher as credenciais dos 4 provedores escolhidos.
4. Subir com `docker compose up -d --build` e confirmar `GET /health` retornando `"status":"ok"` e `"adapterMode":"production"`.
