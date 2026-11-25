# PixCard v1.0

Plataforma de vale-presente digital em dinheiro via **Pix** para **B2C**, **Empresas** e **Igrejas**.

## Principais Recursos

- **Compra B2C com Taxa por Fora:** o presenteado recebe 100% do valor líquido escolhido; a taxa da plataforma é cobrada à parte no Pix do comprador.
- **Artes Temáticas & Agendamento:** 5 temas prontos com mensagem personalizada e envio imediato ou agendado via WhatsApp.
- **Unboxing Interativo & Trava DICT CPF:** abertura do cartão na web (`/v/[token]`), código OTP de 6 dígitos (armazenado apenas como hash SHA-256 com TTL + rate-limit no Redis) e verificação obrigatória de titularidade do CPF via DICT antes do pagamento Pix.
- **Ledger Contábil Imutável:** partidas dobradas em **centavos inteiros**, append-only protegido por triggers PostgreSQL e conciliação em tempo real (`/painel`).
- **NFS-e Exclusiva sobre a Taxa:** emissão fiscal restrita à taxa de serviço (`feeCents`), nunca sobre o valor do presente.
- **Expiração Automática em 30 Dias:** varredura recorrente horária com estorno automático idempotente ao comprador.
- **Envio em Lote CSV (Empresas & Igrejas):** validação dry-run linha a linha e pagamento de todos os cartões em um **único Pix consolidado** (`/lotes`).
- **Produção Plug-and-Play (`ADAPTER_MODE=mock | hybrid | production`):** adapters prontos para **Asaas**, **Woovi/OpenPix**, **Focus NFe**, **PlugNotas**, **WhatsApp Business Cloud API (Meta)** e **Evolution API**.

## Como Subir Localmente (Docker)

```bash
cp .env.example .env
docker compose up -d --build
```

- **Web:** `http://localhost:3101` (`/`, `/lotes`, `/painel`, `/v/[token]`)
- **API:** `http://localhost:3100` (`/health`, `/api/v1/system/invariants`)

## Virada para Produção

Consulte [`docs/PRODUCTION_ADAPTERS.md`](docs/PRODUCTION_ADAPTERS.md) e [`STATUS_ATUAL.md`](STATUS_ATUAL.md).
