# STATUS_ATUAL — PixCard

Atualizado em: 2026-11-25
Fase atual: **Fase 2 concluída e validada no Docker** — pronto para iniciar a **Fase 3**.

---

## 1. O que foi concluído

### Fase 0 & Fase 1 (Commit `3d8aef2` em `main`)
- Governança fintech/LGPD replicada identicamente em `AGENTS.md`, `GEMINI.md` e `CLAUDE.md`.
- Projeto renomeado integralmente para **PixCard** (`pixcard`), monorepo TypeScript (`@pixcard/core`, `@pixcard/database`, `@pixcard/api`, `@pixcard/web`), Docker Compose saudável (`postgres`, `redis`, `api`, `web`), Ledger imutável de partidas dobradas blindado por triggers no PostgreSQL, idempotência atômica e MockAdapters determinísticos.

### Fase 2 (Compra B2C, Taxa por Fora, Webhook Pix Idempotente, Ledger Atômico e Agendamento WhatsApp)
- **Domínio (`packages/core`):**
  - Catálogo de 5 artes temáticas (`aniversario`, `celebracao`, `gratidao`, `metas`, `bencao`), validador de WhatsApp brasileiro em E.164 (`+55DD9XXXXXXXX`) e subpath browser-safe `@pixcard/core/browser`.
- **Persistência Transacional (`packages/database`):**
  - `OrderGiftCardRepository` com criação atômica de pedido B2C + cartão-presente (`public_token` criptográfico não-enumerável, idempotência de pedido e auditoria LGPD mascarada).
  - Liquidação atômica `settleOrderCashIn` usando `SELECT ... FOR UPDATE`, verificação estrita do valor bruto pago, `idempotency_keys` (`pix_cashin_webhook`), atualização de estado (`AVAILABLE` ou `PAID_SCHEDULED`) e postagem simultânea no Ledger de partidas dobradas (custódia do líquido + receita da taxa).
- **API Fastify & Fila BullMQ (`apps/api`):**
  - Endpoints `GET /api/v1/themes`, `POST /api/v1/orders/b2c`, `GET /api/v1/orders/:orderId`, `POST /api/v1/webhooks/pix/cash-in` (validação de assinatura em rawBody + idempotência estrita) e helpers locais de simulação exclusivamente em `ADAPTER_MODE=mock`.
  - Worker BullMQ real (`pixcard-whatsapp-dispatch`) com envio imediato ou agendado com `delay` exato via `WhatsAppPort` e marcação idempotente de `dispatched_at`.
- **Frontend Next.js (`apps/web`):**
  - Fluxo interativo completo de compra B2C: presets `R$ 100/150/200/300` ou valor customizado, resumo transparente de **Taxa por Fora**, preview ao vivo da arte + mensagem personalizada, dados do presenteado/comprador, opção de agendamento, tela de Pix Copia-e-Cola com acompanhamento em tempo real e simulação de pagamento em modo mock.
- **Validação real executada no Docker:**
  - `16/16` testes automatizados passando (`7` core + `6` database real + `3` API/BullMQ E2E cobrindo envio imediato, webhook duplicado 2x, assinatura inválida 401, agendamento futuro em fila delayed e zero vazamento de PII nos logs).
  - Typecheck limpo nos 4 workspaces (`@pixcard/core`, `@pixcard/database`, `@pixcard/api`, `@pixcard/web`).
  - Smoke test ao vivo pelo proxy do Next.js (`POST /api/orders/b2c` -> pagamento Pix 2x -> worker BullMQ disparando WhatsApp -> Ledger balanceado).

---

## 2. O que falta fazer (Próximo Passo Imediato: Fase 3)
- **Fase 3 — Unboxing Interativo, OTP de 6 Dígitos no WhatsApp, Trava DICT CPF e Payout Líquido Idempotente:**
  - Tela web interativa `/v/[token]` para abertura do cartão personalizado (unboxing animado com a arte e mensagem).
  - Validação em etapas: Nome + CPF + código **OTP de 6 dígitos** enviado ao WhatsApp (hash no Redis com TTL curto e limite de tentativas).
  - Consulta obrigatória ao DICT via `PixPayoutDictPort` com **trava de titularidade CPF** (bloqueia e audita qualquer divergência).
  - Disparo do **Pix líquido** com chave de idempotência, lock anti-concorrência (`SELECT FOR UPDATE` / Redis) e baixa contábil no Ledger.
- **Fase 4:** Worker BullMQ de **NFS-e** incidindo exclusivamente sobre a taxa (`990` centavos) + job de expiração em **30 dias** com estorno automático ao comprador e contra-lançamentos imutáveis no Ledger.
- **Fase 5:** Upload/validação CSV em lote para empresas e igrejas (**Pix consolidado**), painel operacional/conciliação contábil e auditoria LGPD/E2E final.

---

## 3. Arquivos Principais Envolvidos
- Governança: `AGENTS.md`, `GEMINI.md`, `CLAUDE.md`, `STATUS_ATUAL.md`
- Core: `packages/core/src/{themes,phone,browser,money,cpf,pii,ledger}.ts`, `packages/core/test/core.test.ts`
- Database: `packages/database/src/repositories/{ledger,order-gift-card,idempotency}.repository.ts`, `packages/database/test/database.integration.test.ts`
- API & Workers: `apps/api/src/{server,queue}.ts`, `apps/api/src/routes/orders.routes.ts`, `apps/api/src/workers/whatsapp-dispatch.worker.ts`, `apps/api/test/api.integration.test.ts`
- Web: `apps/web/src/app/page.tsx`, `apps/web/src/components/BuyGiftCardFlow.tsx`, `apps/web/src/app/api/{orders/b2c,orders/[orderId],mock/simulate-payment}/route.ts`
