# AGENTS.md — Governança Técnica e Regras Inegociáveis do Projeto PixCard

> Este arquivo é replicado identicamente como `GEMINI.md` e `CLAUDE.md`. Qualquer alteração de governança deve manter os três arquivos sincronizados.

---

## 1. Visão Geral do Produto: PixCard

O **PixCard** é uma plataforma de vale-presente digital em dinheiro via Pix voltada para três públicos principais: **B2C** (presentes individuais), **Empresas** (envios em lote via CSV para premiações, incentivos e datas comemorativas) e **Igrejas** (ações sociais, auxílios e homenagens em lote ou individuais).

### Fluxo Funcional de Ponta a Ponta
1. **Compra e Taxa por Fora (Individual ou em Lote):**
   - O comprador escolhe o **valor líquido** que o presenteado receberá (presets sugeridos: `R$ 100`, `R$ 150`, `R$ 200`, `R$ 300+` ou valor customizado dentro dos limites configurados).
   - Seleciona ou personaliza uma **arte temática** com mensagem, informa os dados do presenteado (**Nome completo**, **CPF** e **WhatsApp**) e, opcionalmente, define **data e hora de agendamento** do envio.
   - Para **empresas e igrejas**, há suporte a envio em lote via lista/CSV com pagamento de todos os vales em um **único Pix consolidado**.
   - A cobrança Pix gerada ao comprador soma o **valor líquido + taxa da plataforma por fora** (exemplo: `R$ 100,00` líquido + `R$ 9,90` de taxa = `R$ 109,90` cobrados no Pix).
2. **Disparo e Unboxing:**
   - Após a liquidação confirmada do Pix de entrada (ou no horário agendado, caso futuro), o sistema envia automaticamente o link seguro do cartão digital ao presenteado via **WhatsApp**.
   - O presenteado abre a experiência de **unboxing interativo** na web, visualiza o cartão temático e inicia o resgate validando:
     - **Nome**
     - **CPF**
     - **Código OTP de 6 dígitos** enviado ao seu WhatsApp cadastrado
     - **Chave Pix** de destino
3. **Liquidação, Trava de Titularidade e Fiscal:**
   - Antes de qualquer transferência, o sistema consulta o titular da chave Pix via **DICT** e **trava o resgate** caso o CPF do titular da chave Pix de destino divirja do CPF cadastrado na compra.
   - Após validação integral, o sistema dispara o **Pix líquido** (`R$ 100,00` no exemplo) com **idempotência estrita**.
   - A emissão de **NFS-e** incide **exclusivamente sobre a taxa de serviço** (`R$ 9,90` no exemplo), nunca sobre o valor principal repassado ao presenteado.
4. **Expiração e Estorno Automático:**
   - Vales não resgatados expiram automaticamente após **30 dias** corridos da emissão/disponibilização, disparando **estorno automático ao comprador** com contabilização completa no Ledger e notificação via WhatsApp.

---

## 2. Stack Tecnológica Obrigatória

- **Linguagem:** TypeScript estrito (`strict: true`, proibido `any` implícito ou explícito sem justificativa documentada).
- **Estrutura Monorepo:**
  - `apps/api`: Backend HTTP + Workers em **Fastify** (validação de schema rigorosa na borda, logs estruturados com redaction de PII).
  - `apps/web`: Frontend em **Next.js** (fluxo de compra B2C, unboxing interativo + resgate, portal/upload CSV B2B e igrejas).
  - `packages/core`: Domínio puro, regras financeiras, máquina de estados, casos de uso e interfaces (**Ports**) + **MockAdapters** determinísticos. Sem dependência de framework HTTP ou ORM.
  - `packages/database`: Schema, migrations, repositórios concretos e transações SQL para PostgreSQL.
- **Persistência e Filas:**
  - **PostgreSQL:** Banco relacional principal (ACID, constraints fortes, ledger imutável e controle de concorrência).
  - **Redis + BullMQ:** Filas assíncronas, agendamentos de disparo, retentativas com backoff, expiração de 30 dias, emissão de NFS-e, processamento de lotes CSV, cache/TTL de OTP e locks distribuídos.
- **Ambiente Local e Testes:**
  - **Docker Compose:** Todo o ecossistema (PostgreSQL, Redis, API, Worker e Web) deve subir e ser testável ponta a ponta via Docker Compose em cada fase.

---

## 3. Regras Fintech, Contábeis e LGPD (Inegociáveis)

Qualquer violação das regras abaixo é considerada defeito crítico bloqueante:

1. **Dinheiro Sempre em Centavos Inteiros:**
   - Todos os valores monetários devem ser representados e persistidos como **inteiros em centavos** (`INTEGER` / `BIGINT` no PostgreSQL; `integer` validado em TypeScript, ex.: `10000` = `R$ 100,00`, `990` = `R$ 9,90`).
   - **PROIBIDO** usar `float`, `double`, `REAL`, aritmética decimal imprecisa ou conversões implícitas de ponto flutuante em cálculos financeiros.
   - Formatação para exibição (`R$ 100,00`) ocorre exclusivamente na camada de apresentação.

2. **Ledger Imutável (Partidas Dobradas):**
   - Toda movimentação financeira (recebimento Pix, segregação de valor principal vs. taxa, reserva para resgate, liquidação de payout, estorno por expiração) deve gerar lançamentos balanceados de **débito e crédito** (`SUM(debits) === SUM(credits)` por transação contábil).
   - As tabelas do Ledger são estritamente **append-only**: é **proibido** executar `UPDATE` ou `DELETE` em lançamentos contábeis (inclusive com proteção via trigger/constraint no banco).
   - Correções, cancelamentos ou estornos sempre geram novos contra-lançamentos vinculados à transação original.

3. **Idempotência Estrita:**
   - Todos os **webhooks** de entrada (liquidação Pix, confirmação de payout, callback NFS-e), disparos de **payout**, emissão de **NFS-e**, processamento de linhas de **CSV** e jobs de **estorno** devem exigir e persistir **chaves de idempotência** únicas no banco de dados.
   - Reprocessamentos duplicados, retentativas de rede ou entregas repetidas de fila/webhook **nunca** podem gerar cobrança duplicada, payout duplo, NFS-e duplicada ou lançamento duplicado no Ledger.

4. **Trava Obrigatória de Titularidade por CPF:**
   - O CPF cadastrado na compra deve ser normalizado (11 dígitos numéricos, validação de dígitos verificadores).
   - No momento do resgate, o sistema deve consultar o titular da chave Pix via `PixPayoutDictPort` e comparar o CPF retornado com o CPF do presenteado.
   - **Se houver qualquer divergência de CPF, o resgate DEVE ser bloqueado** imediatamente, o payout não pode ser disparado e a tentativa deve ser registrada em trilha de auditoria (com dados mascarados).

5. **Segregação Fiscal (NFS-e Apenas sobre a Taxa):**
   - A base de cálculo da NFS-e é exclusivamente a **taxa da plataforma** (`feeCents`), jamais o valor principal custodiado (`netAmountCents`) ou o total pago (`grossAmountCents`).

6. **Controle de Concorrência e Máquina de Estados:**
   - Vales, cobranças, payouts, lotes CSV e notas fiscais devem seguir uma **máquina de estados explícita** com transições válidas verificadas em transação.
   - Operações concorrentes críticas (especialmente **resgate simultâneo vs. job de expiração de 30 dias** ou duplo clique no resgate) devem usar transação ACID com bloqueio pessimista (`SELECT ... FOR UPDATE`) e/ou lock distribuído no Redis.

7. **LGPD e Mascaramento de PII nos Logs:**
   - **NUNCA** registrar em logs, métricas, payloads de erro ou stack traces: CPF em texto claro, telefone/WhatsApp completo, chave Pix em texto claro, nome completo do usuário/presenteado, tokens ou códigos OTP.
   - Aplicar redaction centralizado no logger estruturado (ex.: CPF `***.456.789-**`, WhatsApp `+55119****1234`, chave Pix mascarada, OTP `[REDACTED]`).
   - Códigos OTP de 6 dígitos devem ser armazenados apenas como hash criptográfico com TTL curto (ex.: 5 a 10 minutos), limite rígido de tentativas e rate-limit por vale/IP.
   - Proibido incluir dados reais de clientes em fixtures, testes ou repositórios; proibido vazar segredos/chaves em código ou Git.

---

## 4. Arquitetura Ports & Adapters (Hexagonal)

Toda integração externa deve ficar isolada atrás de **Ports** (interfaces TypeScript em `packages/core/src/ports`) com injeção de dependência na camada de aplicação.

### Ports Obrigatórios
1. **`PixCashInPort`** (Gateway Pix de Entrada):
   - Criação de cobrança Pix (valor bruto = líquido + taxa, QR Code / Copia-e-Cola, expiração).
   - Validação/parsing de webhook de liquidação.
   - Solicitação de estorno Pix ao comprador (com chave de idempotência).
2. **`PixPayoutDictPort`** (Consulta DICT + Pix de Saída):
   - Consulta DICT de chave Pix retornando status e CPF/CNPJ do titular.
   - Execução de payout Pix líquido com `idempotencyKey` obrigatória e consulta de status.
3. **`NfsePort`** (Emissão Fiscal):
   - Emissão de NFS-e sobre `feeCents` com `idempotencyKey` e consulta de status/número da nota.
4. **`WhatsAppPort`** (Mensageria):
   - Envio do cartão-presente (link seguro de unboxing + mensagem personalizada).
   - Envio do código OTP de 6 dígitos.
   - Envio de notificações transacionais (resgate concluído, lembrete de expiração, estorno ao comprador).

### MockAdapters Determinísticos
- Cada Port deve possuir um **MockAdapter determinístico** selecionável por variável de ambiente (`ADAPTER_MODE=mock`).
- Os MockAdapters devem suportar cenários previsíveis para testes automatizados e validação local no Docker (ex.: chaves Pix/CPFs determinísticos para simular titularidade válida, CPF divergente no DICT, falha transitória com retry e disparo local de webhooks).
- A futura troca por provedores reais deve exigir apenas a criação de novos Adapters concretos sem alterar regras de negócio em `packages/core`.

---

## 5. Governança de Execução e Continuidade

1. **Desenvolvimento Incremental por Fases:**
   - Seguir estritamente o roadmap definido em `STATUS_ATUAL.md` (Fases 1 a 5).
   - Não antecipar escopo de fases futuras sem concluir, testar e validar a fase atual no Docker Compose.
2. **Regra Obrigatória de Atualização do `STATUS_ATUAL.md`:**
   - **Ao final de CADA etapa ou fase concluída**, atualizar obrigatoriamente o arquivo `STATUS_ATUAL.md` na raiz do projeto contendo:
     1. O que foi concluído e validado (incluindo testes/smoke tests executados).
     2. O que falta fazer e o próximo passo exato.
     3. Os arquivos principais criados ou alterados.
   - **Ao iniciar qualquer nova sessão/chat**, ler primeiro `AGENTS.md` (ou `GEMINI.md`/`CLAUDE.md`) e `STATUS_ATUAL.md` antes de planejar ou alterar qualquer arquivo.
3. **Qualidade, Validação e Segurança Operacional:**
   - Toda fase só é considerada pronta após passar por: typecheck (`tsc --noEmit`), testes automatizados (unitários + integração dos fluxos críticos) e validação real em containers Docker.
   - **Nunca** realizar `git commit`, `git push` ou ações destrutivas irreversíveis sem solicitação/autorização explícita do usuário.
   - **Nunca** alterar o Ledger para contornar testes; testes financeiros devem provar invariantes contábeis, idempotência e bloqueios de segurança.

<!-- constituicao-design-motion-v1 -->
## Constituição Padrão de Interface, Design & Motion (Obrigatória em Projetos Web/SaaS)

Aplicar como padrão permanente e obrigatório em 100% dos sites, landing pages, hotsites, linktrees e interfaces web/SaaS gerados pelos agentes, sem depender de pedido no briefing (especificação completa em `docs/CONSTITUICAO-DESIGN-MOTION.md`):

- **Glassmorphism:** cabeçalho fixo flutuante com `backdrop-filter: blur(16px) saturate(1.5)` (e `-webkit-`), estado compacto ao rolar e barra de progresso de scroll na cor primária.
- **Hero Cinematográfico (Stagger + Blur-to-Sharp):** entrada em cascata (`130ms`), transição de desfoque para nítido (`blur(14px)` → `blur(0)`) e parallax suave na mídia.
- **Scroll Cinematográfico (`IntersectionObserver`):** revelação progressiva (`[data-reveal]`) com `opacity`, `translateY` e `scale` sutil; hero visível sem depender de rolagem.
- **Micro-interações Táteis & Glow:** curva padrão obrigatória `cubic-bezier(0.16, 1, 0.3, 1)`, elevação/glow em CTAs e cards reativos ao ponteiro, foco visível por teclado e FAQ/drawer fluidos.
- **Contraste WCAG AA & Responsividade:** contraste mínimo WCAG AA (4.5:1 texto normal / 3:1 texto grande e controles), tipografia fluida com `clamp()` e zero overflow horizontal no mobile (ex.: `390px`).
- **Fail-safe & Honestidade:** sem JS, com `?static=true` ou `prefers-reduced-motion: reduce`, 100% do conteúdo fica visível sem bloqueios; nunca simular envio, integração ou pagamento real sem backend conectado.
<!-- /constituicao-design-motion-v1 -->

<!-- regras-engenheiro-senior-v1 -->
## Regras de Engenharia Sênior (obrigatórias)

Ao iniciar, leia `docs/REGRAS_ENGENHEIRO_SENIOR.md` e `docs/REGRAS_ENGENHEIRO.md` (cópia das regras do Assessor de Programação; a fonte é o repositório `Assessor-Programacao`) além de `MAPA.md` e `STATUS_ATUAL.md`. Resumo:

- Dúvida/ideia: responda sem alterar código. Ajuste rápido: execute, valide e atualize `STATUS_ATUAL.md`. Tarefa grande: fatias pequenas, uma etapa validada por vez.
- Bug ou serviço fora do ar: leia os logs reais antes de diagnosticar ou editar.
- Faça backup antes de alterar, teste em cópia/sandbox, valide (sintaxe, build, testes) e só reinicie serviço depois de validar, com smoke test real.
- Nunca crie `.md` solto na raiz (use `docs/`). Nunca versione nem mostre segredos (`.env`, chaves, tokens, bancos).
- Ao final, audite: sintaxe, testes e ausência de segredos; responda de forma resumida.
- Ações com efeito fora do projeto (enviar ao GitHub, juntar Pull Request, reiniciar produção) pedem confirmação do pastor Eduardo.
<!-- /regras-engenheiro-senior-v1 -->
