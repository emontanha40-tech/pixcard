# STATUS_ATUAL — PixCard v1.0

Atualizado em: 2026-11-25
Versão atual: **v1.0 FINALIZADA, VALIDADA NO DOCKER E PRONTA PARA PRODUÇÃO** (`ADAPTER_MODE=mock | hybrid | production`).

---

## 1. O que foi concluído (Fases 0 a 5 + Camada de Produção v1.0)

### Fases 0 a 5 (Commits `3d8aef2`, `43df3b6`, `c626c01`)
- Governança fintech/LGPD sincronizada em `AGENTS.md`, `GEMINI.md` e `CLAUDE.md`.
- Monorepo TypeScript (`@pixcard/core`, `@pixcard/database`, `@pixcard/api`, `@pixcard/web`), centavos inteiros, Ledger append-only de partidas dobradas blindado por triggers PostgreSQL e idempotência atômica.
- Compra B2C com Taxa por Fora, 5 artes temáticas, agendamento WhatsApp (BullMQ), unboxing interativo (`/v/[token]`), OTP SHA-256 no Redis, trava DICT CPF (`403 CPF_OWNERSHIP_MISMATCH`), NFS-e exclusiva sobre a taxa, expiração em 30 dias com estorno automático, lotes CSV Empresas/Igrejas (Pix consolidado `/lotes`) e painel operacional (`/painel`).

### Finalização v1.0 — Produção Plug-and-Play & Endurecimento
- **4 Production Adapters HTTP reais (`apps/api/src/adapters/prod/`):**
  - `HttpPixCashInAdapter` (`asaas`, `woovi`, `generic_http`): criação de cobrança Pix com `Idempotency-Key`, validação de webhook em tempo constante (`x-pix-signature`, `asaas-access-token`, `x-webhook-signature`) e estorno idempotente.
  - `HttpPixPayoutDictAdapter` (`asaas`, `woovi`, `generic_http`): consulta real DICT com normalização de CPF e payout líquido idempotente em centavos inteiros (conversão decimal exata sem float).
  - `HttpNfseAdapter` (`focus_nfe`, `plugnotas`, `asaas`, `generic_http`): emissão fiscal travada estritamente em `serviceFeeCents` (nunca sobre o principal).
  - `HttpWhatsAppAdapter` (`meta_cloud` oficial da Meta e `evolution` API): envio do link do cartão, OTP de 6 dígitos e notificações de resgate/expiração.
- **Modos `mock`, `hybrid` e `production` (`apps/api/src/adapters.ts`):** validação fail-fast em `production` exigindo `OTP_PEPPER` (32+ chars), `PUBLIC_WEB_URL` HTTPS, `OPS_ADMIN_TOKEN` (24+ chars) e todas as credenciais dos 4 provedores.
- **Segurança & Operação:**
  - Proteção do painel operacional e rotas administrativas (`/api/v1/ops/dashboard`, `/api/v1/nfse`, `/api/v1/admin/jobs/run-expiration-sweep`) via `OPS_ADMIN_TOKEN` + tela de desbloqueio em `/painel`.
  - Rate-limit real em Redis no disparo de OTP (`429 RATE_LIMITED`).
  - Agendador recorrente automático (de hora em hora via BullMQ) para varredura de expiração de 30 dias e estorno automático.
- **Deploy HTTPS de Teste, UI Fintech Clean & Documentação:**
  - Layout sóbrio, fosco e 100% fixo na tela (sem brilho/espelhamento, sem cores berrantes/teor de IA, sem arrasto lateral nem movimento de ícones ao tocar): paleta fechada Grafite Chumbo + Verde Floresta Fechado + Branco Sólido.
  - Módulo completo **Igreja Adventista (IASD)** em `@pixcard/core/src/iasd.ts` e na Web: todos os 22 departamentos oficiais, cargos de oficiais e destaque para premiação de **Líderes de Departamentos** e **Professores da Escola Sabatina** (Adultos, Jovens, Adolescentes/Juvenis e Infantil), tanto no envio individual quanto em Lote CSV consolidado.
  - `README.md`, `.env.example` e `docs/PRODUCTION_ADAPTERS.md` completos.
  - PixCard Web exposto em HTTPS público via Tailscale Funnel (`https://connect-projetos.tail9dcf54.ts.net:10000/`).

### Validação Real no Docker
- **22/22 testes automatizados aprovados** (`8` core + `6` database real + `8` API/Workers/Production Adapters/Auth/Rate-limit).
- **4/4 workspaces** com `typecheck` limpo e **4/4 containers** saudáveis (`postgres`, `redis`, `api`, `web`).
- **Smoke test ao vivo** aprovado (200 OK) em `/`, `/lotes`, `/painel` e `/health` (`version: "1.0.0"`, `ledgerBalanced: true`).

---

## 2. Único Passo Restante para Dinheiro Real
- Inserir no `.env` de produção as chaves dos provedores escolhidos (ex.: Asaas ou Woovi para Pix/DICT, Focus NFe ou PlugNotas para NFS-e, Meta Cloud ou Evolution para WhatsApp), definir `ADAPTER_MODE=production` e apontar o domínio HTTPS definitivo.

---

## 3. Arquivos Principais Envolvidos
- Adapters Produção: `apps/api/src/adapters.ts`, `apps/api/src/adapters/prod/{http-client,pix-cash-in.adapter,pix-payout-dict.adapter,nfse.adapter,whatsapp.adapter}.ts`
- Segurança & API: `apps/api/src/services/rate-limit.service.ts`, `apps/api/src/server.ts`, `apps/api/src/routes/{orders,redemption,batch-ops}.routes.ts`
- Web & Painel: `apps/web/src/app/page.tsx`, `apps/web/src/app/painel/page.tsx`, `apps/web/src/components/OpsDashboardView.tsx`, `apps/web/src/app/api/ops/dashboard/route.ts`
- Testes & Docs: `apps/api/test/production-adapters.test.ts`, `README.md`, `docs/PRODUCTION_ADAPTERS.md`, `.env.example`, `docker-compose.yml`
