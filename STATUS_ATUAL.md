# STATUS_ATUAL — PixCard

Atualizado em: 2026-11-25
Fase atual: **TODAS AS 5 FASES CONCLUÍDAS E VALIDADAS NO DOCKER** — pronto para escolha dos provedores reais e subida em produção.

---

## 1. O que foi concluído (Fases 0 a 5)

### Fase 0 & Fase 1 (Commit `3d8aef2`)
- Governança fintech/LGPD sincronizada em `AGENTS.md`, `GEMINI.md` e `CLAUDE.md`.
- Monorepo TypeScript **PixCard** (`@pixcard/core`, `@pixcard/database`, `@pixcard/api`, `@pixcard/web`), Docker Compose saudável (`postgres`, `redis`, `api`, `web`), centavos inteiros, Ledger append-only de partidas dobradas blindado por triggers PostgreSQL, idempotência atômica e MockAdapters determinísticos.

### Fase 2 (Commit `43df3b6`)
- Fluxo de compra B2C (Web + API) com presets e Taxa por Fora, 5 artes temáticas com mensagem personalizada, webhook Pix assinado e idempotente lançando no Ledger atomicamente e worker BullMQ (`pixcard-whatsapp-dispatch`) com suporte a disparo imediato ou agendado.

### Fase 3 — Unboxing Interativo, OTP WhatsApp, Trava DICT CPF e Payout Líquido
- **Core & OTP (`packages/core`, `apps/api/src/services/otp.service.ts`):** OTP criptográfico de 6 dígitos armazenado apenas como hash SHA-256 no Redis (TTL 10 min, máximo 5 tentativas, comparação timing-safe) e validação de nome tolerante a acentos.
- **Trava de Titularidade DICT & Concorrência (`RedemptionRepository`, `redemption.routes.ts`):** Lock duplo (Redis `SET NX PX` + PostgreSQL `SELECT ... FOR UPDATE`), consulta obrigatória ao DICT via `PixPayoutDictPort` bloqueando com `403 CPF_OWNERSHIP_MISMATCH` e registrando auditoria mascarada se o CPF divergir, e payout líquido idempotente baixando a custódia no Ledger.
- **Web (`/v/[token]`):** Experiência interativa de abertura do cartão com validação em etapas (Nome + CPF -> OTP WhatsApp -> Chave Pix -> Comprovante EndToEnd).

### Fase 4 — NFS-e Exclusiva sobre a Taxa + Expiração em 30 Dias e Estorno Automático
- **Worker NFS-e (`nfse.worker.ts`):** Disparado automaticamente após liquidação de qualquer pedido pago, emitindo NFS-e via `NfsePort` com base de cálculo estritamente igual à taxa (`totalFeeCents`), nunca sobre o principal.
- **Expiração 30 Dias (`expiration-refund.worker.ts`, `FiscalExpirationRepository`):** Varredura atômica com `FOR UPDATE SKIP LOCKED` (imune a race condition com resgate simultâneo), estorno automático idempotente ao comprador via `PixCashInPort.requestRefund`, contra-lançamento imutável no Ledger e notificação WhatsApp.

### Fase 5 — Lotes CSV Empresas/Igrejas (Pix Consolidado), Painel Operacional e Endurecimento
- **Lotes CSV (`packages/core/src/csv.ts`, `BatchOperationsRepository`, `/lotes`):** Parser sem ponto flutuante (aceita `,` e `;`), validação prévia dry-run com relatório de erros linha a linha, geração de **um único Pix consolidado** e liquidação em massa disparando cartões individuais + NFS-e sobre a taxa total.
- **Painel Operacional & Conciliação (`/painel`, `GET /api/v1/ops/dashboard`):** Balancete contábil global em tempo real provando soma zero (`totalDebits === totalCredits`), saldos de custódia/receita, notas fiscais emitidas e bloqueios DICT CPF.
- **Segurança & Produção:** Headers HTTP de endurecimento (`nosniff`, `DENY`, `no-referrer`, `no-store`), auditoria LGPD automatizada em logs e tabela `audit_logs`, e guia `docs/PRODUCTION_ADAPTERS.md` para plugar os 4 provedores reais sem alterar regras de negócio.

### Validação Real no Docker
- **18/18 testes automatizados aprovados** (`8` core + `6` database real + `4` API/Workers E2E cobrindo todas as 5 fases, resgate simultâneo, bloqueio DICT 403, NFS-e sobre taxa, estorno de 30 dias, lote CSV consolidado e auditoria LGPD).
- **4/4 workspaces** com `typecheck` limpo e **4/4 containers** saudáveis (`postgres`, `redis`, `api`, `web`).
- **Smoke test ao vivo ponta a ponta** validado em todas as rotas web (`/`, `/lotes`, `/painel`, `/v/[token]`) e API.

---

## 2. O que falta fazer (Próxima Etapa: Produção)
- Escolher os provedores definitivos de **Pix Entrada/Saída + DICT**, **NFS-e** e **WhatsApp Business** e implementar os 4 adapters de produção seguindo `docs/PRODUCTION_ADAPTERS.md`.
- Configurar domínio HTTPS, segredos reais em ambiente gerenciado (`ADAPTER_MODE=production`) e publicar o repositório remoto quando autorizado.

---

## 3. Arquivos Principais Envolvidos
- Governança & Docs: `AGENTS.md`, `GEMINI.md`, `CLAUDE.md`, `STATUS_ATUAL.md`, `docs/PRODUCTION_ADAPTERS.md`
- Core: `packages/core/src/{money,cpf,phone,themes,name-match,otp,csv,pii,state-machines,ledger,browser}.ts`, `packages/core/src/ports/index.ts`, `packages/core/src/adapters/mock/index.ts`
- Database: `packages/database/migrations/001_initial_schema.sql`, `packages/database/src/repositories/{ledger,idempotency,order-gift-card,redemption,fiscal-expiration,batch-operations}.repository.ts`
- API & Workers: `apps/api/src/{index,server,queue,adapters}.ts`, `apps/api/src/services/otp.service.ts`, `apps/api/src/routes/{orders,redemption,batch-ops}.routes.ts`, `apps/api/src/workers/{whatsapp-dispatch,nfse,expiration-refund}.worker.ts`
- Web: `apps/web/src/app/{layout,page}.tsx`, `apps/web/src/app/v/[token]/page.tsx`, `apps/web/src/app/lotes/page.tsx`, `apps/web/src/app/painel/page.tsx`, `apps/web/src/components/{BuyGiftCardFlow,UnboxingRedeemFlow}.tsx`
