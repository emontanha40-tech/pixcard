# STATUS_ATUAL — PixCard v1.1 (Pronto para Sandbox Real + Loja Web)

Atualizado em: 2026-11-25
Versão atual: **v1.1 VALIDADA NO DOCKER — APP + LOJA WEB + CENTRAL PIXCARD BUSINESS + BLINDAGEM DE RISCO** (`ADAPTER_MODE=mock | hybrid | production`).

---

## 1. O que foi concluído
- **Experiência do App & Cartões:**
  - Cartão 3D principal com ícones flutuantes, logo oficial PixCard, nome **Tainá Montanha** e **Você recebeu**.
  - Barra inferior flutuante com vidro fosco, bordas arredondadas e ícones refinados.
  - Aba **Presentes** focada em **Cartões Temáticos**, com **editor ao vivo direto abaixo do cartão** (prévia fixa no topo), atalhos de **R$ 50 a R$ 300** e **Envio em Lote** como ambiente secundário após clicar em **Continuar**.
  - **Validação automática de recebedor pela Chave Pix (DICT)** com CPF mascarado na tela (LGPD), token temporário no servidor e rate-limit no Redis (tanto individual quanto em lote).
  - Aceite obrigatório de Termos de Uso & LGPD no checkout.
- **Website Comercial / Loja Web (`/loja`):**
  - Vitrine pública responsiva (desktop + mobile) com hero 3D, catálogo completo de ocasiões, seção PixCard Business (Empresas, Lojas & Igrejas), selos de segurança bancária e acesso direto em 1 clique ao envio.
- **Central PixCard Business & Blindagem Financeira (`/painel` + API):**
  - **Motor de Limites Financeiros & Interrupção Emergencial (Kill Switch):** pausa instantânea de compras ou saques Pix + limites configuráveis por pedido, por pagador/dia e teto global diário.
  - **Fila Antifraude ("Em análise") & Cancelamento/Estorno Administrativo:** operações acima da alçada exigem liberação de administrador; cartões não resgatados podem ser cancelados e estornados mantendo o Ledger 100% balanceado.
  - **Central de Operações:** Volume transacionado, Receita de serviços, Custódia segregada, Concluídos/Agendados, gráfico de Volume Semanal, Últimas Operações, Trilha de Auditoria em tempo real e **Simulador Financeiro de Rentabilidade** interativo.
  - **Provedores de Produção/Sandbox:** suporte completo a **Asaas**, **Celcoin**, **Woovi** e HTTP genérico, além de **Focus NFe / PlugNotas** e **WhatsApp Cloud API (Meta) / Evolution**.

---

## 2. O que falta (fora do código) para ligar dinheiro real
- Homologação comercial/contratual do modelo com **Asaas** ou **Celcoin** (custódia + liquidação Pix), validação fiscal/jurídica da Connect, aprovação dos templates na Meta Cloud API e inserção das chaves Sandbox/Produção no `.env` com domínio HTTPS definitivo + Cloudflare.

---

## 3. Arquivos Principais Envolvidos
- Risco & DICT: `apps/api/src/services/risk-control.service.ts`, `apps/api/src/services/dict-validation.service.ts`, `apps/api/src/adapters/prod/{pix-cash-in,pix-payout-dict}.adapter.ts`, `apps/api/src/adapters.ts`
- API & Banco: `apps/api/src/routes/{orders,redemption,batch-ops}.routes.ts`, `packages/database/src/repositories/{batch-operations,fiscal-expiration}.repository.ts`
- Web & Loja: `apps/web/src/app/loja/page.tsx`, `apps/web/src/components/{BuyGiftCardFlow,OpsDashboardView,BottomNav,AppShellFrame}.tsx`, `apps/web/src/app/{layout,globals.css,painel/page,lotes/page}.tsx`

- 2026-11-30: regras de engenharia sênior do Assessor de Programação aplicadas (`docs/REGRAS_ENGENHEIRO*.md` + bloco `regras-engenheiro-senior-v1` em CLAUDE.md/GEMINI.md/AGENTS.md). Fonte única: repositório Assessor-Programacao.
