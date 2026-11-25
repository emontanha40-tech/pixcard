# STATUS_ATUAL — PixCard

Atualizado em: 2026-11-25
Fase atual: **Fase 1 concluída e validada no Docker** — pronto para iniciar a **Fase 2**.

---

## 1. O que foi concluído

### Fase 0 (Fundação e Governança)
- Repositório Git inicializado na pasta `pixcard` (`main`).
- Governança fintech, LGPD e arquitetura documentadas identicamente em `AGENTS.md`, `GEMINI.md` e `CLAUDE.md` (incluindo Pix consolidado para lotes B2B/igrejas e mensagem personalizada no cartão).

### Fase 1 (Monorepo, Docker Compose, Schema Base, Ledger Imutável e MockAdapters)
- **Monorepo TypeScript (`npm` workspaces):** `packages/core`, `packages/database`, `apps/api` (Fastify + BullMQ/Redis) e `apps/web` (Next.js 15).
- **Docker Compose completo:** `postgres:16-alpine`, `redis:7-alpine`, `api` (porta local `3100`) e `web` (porta local `3101`), todos validados como `healthy`.
- **Domínio Fintech & LGPD (`packages/core`):**
  - Valores estritamente em centavos inteiros (`Cents`), bloqueio de floats e cálculo de Taxa por Fora (`10000 + 990 = 10990`).
  - Validação/normalização de CPF com dígitos verificadores, comparação para trava de titularidade e mascaramento.
  - Mascaramento/redaction centralizado de PII (CPF, WhatsApp, chave Pix, nome e OTP) aplicado também no logger estruturado Pino da API.
  - Máquinas de estado explícitas (`GiftCard`, `Order`, `Payout`, `Nfse`, `BatchUpload`) e builders de transações contábeis de partidas dobradas.
  - **Ports & MockAdapters determinísticos:** `PixCashInPort`, `PixPayoutDictPort` (com simulação de match/divergência de CPF e retry), `NfsePort` (estritamente sobre `serviceFeeCents`) e `WhatsAppPort`.
- **Banco de Dados (`packages/database`):**
  - Migration `001_initial_schema.sql` idempotente com plano de contas, `ledger_transactions`, `ledger_entries`, `idempotency_keys`, `orders`, `batch_uploads`, `gift_cards`, `payouts`, `nfse_invoices` e `audit_logs`.
  - Triggers reais no PostgreSQL proibindo `UPDATE`/`DELETE` nas tabelas append-only (`ledger_transactions`, `ledger_entries`, `audit_logs`) e `CONSTRAINT TRIGGER DEFERRABLE` impedindo commit de transações contábeis desbalanceadas.
  - `LedgerRepository` (postagem idempotente e balancete global) e `IdempotencyRepository` (claim atômico concorrente).
- **Validação real executada no Docker:**
  - `12/12` testes automatizados passando (`6` em `@pixcard/core`, `5` de integração real no PostgreSQL em `@pixcard/database`, `1` de integração API + Redis + redaction Pino em `@pixcard/api`).
  - Smoke tests reais: `GET /health` (`200 OK` com Postgres, Redis e Ledger balanceado), `GET /api/v1/system/invariants` (`200 OK`) e frontend Next.js (`200 OK`).

---

## 2. O que falta fazer (Próximo Passo Imediato: Fase 2)
- **Fase 2 — Compra B2C, Taxa por Fora, Webhook Pix Idempotente e Agendamento:**
  - Endpoints de criação de pedido B2C (valor líquido, taxa por fora, arte temática, mensagem personalizada, dados do presenteado, agendamento opcional) e cobrança Pix via `PixCashInPort`.
  - Webhook de liquidação Pix com verificação de assinatura, idempotência estrita e lançamento automático no Ledger (custódia principal + receita de taxa).
  - Worker BullMQ para disparo imediato ou agendado do link do cartão via `WhatsAppPort`.
  - Telas em `apps/web` para fluxo de compra B2C, personalização da arte e acompanhamento do pagamento Pix.
- **Fase 3:** Unboxing interativo, OTP de 6 dígitos no WhatsApp, trava obrigatória de titularidade CPF via DICT e payout líquido idempotente com lock anti-concorrência.
- **Fase 4:** Worker de NFS-e apenas sobre a taxa, expiração em 30 dias com estorno automático ao comprador e contra-lançamentos imutáveis no Ledger.
- **Fase 5:** Upload/validação CSV em lote para empresas e igrejas (com Pix consolidado), painel operacional/conciliação contábil e auditoria LGPD/E2E final.

---

## 3. Arquivos Principais Envolvidos
- Governança: `AGENTS.md`, `GEMINI.md`, `CLAUDE.md`, `STATUS_ATUAL.md`
- Infra/Monorepo: `package.json`, `tsconfig.base.json`, `docker-compose.yml`, `Dockerfile.api`, `Dockerfile.web`, `.env.example`
- Core: `packages/core/src/{money,cpf,pii,state-machines,ledger}.ts`, `packages/core/src/ports/index.ts`, `packages/core/src/adapters/mock/index.ts`, `packages/core/test/core.test.ts`
- Database: `packages/database/migrations/001_initial_schema.sql`, `packages/database/src/{pool,migrate}.ts`, `packages/database/src/repositories/{ledger,idempotency}.repository.ts`, `packages/database/test/database.integration.test.ts`
- API: `apps/api/src/{index,server,adapters,queue}.ts`, `apps/api/test/api.integration.test.ts`
- Web: `apps/web/src/app/{layout,page}.tsx`, `apps/web/next.config.ts`
