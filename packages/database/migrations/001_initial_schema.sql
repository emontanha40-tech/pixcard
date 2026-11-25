-- PixCard Initial Schema (Phase 1)
-- Invariants: integer cents only (BIGINT), append-only double-entry ledger, strict idempotency keys, LGPD-safe audit logs

CREATE TABLE IF NOT EXISTS schema_migrations (
  version TEXT PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 1. Chart of Accounts (Double-Entry Ledger)
CREATE TABLE IF NOT EXISTS ledger_accounts (
  code TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  account_type TEXT NOT NULL CHECK (account_type IN ('ASSET', 'LIABILITY', 'REVENUE', 'EXPENSE')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO ledger_accounts (code, name, account_type) VALUES
  ('ASSET_PIX_CLEARING', 'Conta Transitoria Liquidacao Pix', 'ASSET'),
  ('LIABILITY_GIFT_CUSTODY', 'Custodia de Valores Liquidos dos Vales', 'LIABILITY'),
  ('REVENUE_PLATFORM_FEE', 'Receita de Taxa de Intermediacao (Base NFS-e)', 'REVENUE'),
  ('LIABILITY_REFUND_PAYABLE', 'Valores Expirados a Estornar ao Comprador', 'LIABILITY')
ON CONFLICT (code) DO NOTHING;

-- 2. Immutable Ledger Header & Entries
CREATE TABLE IF NOT EXISTS ledger_transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  idempotency_key TEXT NOT NULL UNIQUE,
  reference_type TEXT NOT NULL CHECK (reference_type IN ('ORDER_CASH_IN', 'GIFT_PAYOUT', 'GIFT_EXPIRATION_REFUND', 'ADJUSTMENT')),
  reference_id TEXT NOT NULL,
  description TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS ledger_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  transaction_id UUID NOT NULL REFERENCES ledger_transactions(id) ON DELETE RESTRICT,
  account_code TEXT NOT NULL REFERENCES ledger_accounts(code) ON DELETE RESTRICT,
  direction TEXT NOT NULL CHECK (direction IN ('DEBIT', 'CREDIT')),
  amount_cents BIGINT NOT NULL CHECK (amount_cents > 0),
  memo TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ledger_entries_tx ON ledger_entries(transaction_id);
CREATE INDEX IF NOT EXISTS idx_ledger_entries_account ON ledger_entries(account_code);

CREATE OR REPLACE FUNCTION prevent_append_only_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'Table % is append-only: UPDATE and DELETE are strictly forbidden', TG_TABLE_NAME;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_ledger_transactions_immutable ON ledger_transactions;
CREATE TRIGGER trg_ledger_transactions_immutable
  BEFORE UPDATE OR DELETE ON ledger_transactions
  FOR EACH ROW EXECUTE FUNCTION prevent_append_only_mutation();

DROP TRIGGER IF EXISTS trg_ledger_entries_immutable ON ledger_entries;
CREATE TRIGGER trg_ledger_entries_immutable
  BEFORE UPDATE OR DELETE ON ledger_entries
  FOR EACH ROW EXECUTE FUNCTION prevent_append_only_mutation();

CREATE OR REPLACE FUNCTION verify_ledger_transaction_balanced()
RETURNS TRIGGER AS $$
DECLARE
  v_debit_total BIGINT;
  v_credit_total BIGINT;
  v_entry_count INTEGER;
BEGIN
  SELECT
    COALESCE(SUM(CASE WHEN direction = 'DEBIT' THEN amount_cents ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN direction = 'CREDIT' THEN amount_cents ELSE 0 END), 0),
    COUNT(*)
  INTO v_debit_total, v_credit_total, v_entry_count
  FROM ledger_entries
  WHERE transaction_id = NEW.transaction_id;

  IF v_entry_count < 2 THEN
    RAISE EXCEPTION 'Ledger transaction % must have at least 2 entries', NEW.transaction_id;
  END IF;

  IF v_debit_total <> v_credit_total THEN
    RAISE EXCEPTION 'Unbalanced ledger transaction %: debits (%) <> credits (%)',
      NEW.transaction_id, v_debit_total, v_credit_total;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_ledger_entries_balanced ON ledger_entries;
CREATE CONSTRAINT TRIGGER trg_ledger_entries_balanced
  AFTER INSERT ON ledger_entries
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION verify_ledger_transaction_balanced();

-- 3. Strict Idempotency Registry (webhooks, payouts, NFS-e, CSV lines, refunds)
CREATE TABLE IF NOT EXISTS idempotency_keys (
  scope TEXT NOT NULL,
  key TEXT NOT NULL,
  request_hash TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('IN_PROGRESS', 'COMPLETED', 'FAILED')),
  response_payload JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (scope, key)
);

-- 4. Orders (Individual B2C or Consolidated B2B/Church Batch Payment)
CREATE TABLE IF NOT EXISTS orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  idempotency_key TEXT NOT NULL UNIQUE,
  channel TEXT NOT NULL CHECK (channel IN ('B2C', 'B2B_BATCH', 'CHURCH_BATCH')),
  buyer_name TEXT NOT NULL,
  buyer_document TEXT NOT NULL,
  buyer_whatsapp TEXT NOT NULL,
  total_net_cents BIGINT NOT NULL CHECK (total_net_cents > 0),
  total_fee_cents BIGINT NOT NULL CHECK (total_fee_cents >= 0),
  total_gross_cents BIGINT NOT NULL CHECK (total_gross_cents = total_net_cents + total_fee_cents),
  status TEXT NOT NULL CHECK (status IN ('PENDING_PAYMENT', 'PAID', 'EXPIRED', 'CANCELLED', 'PARTIALLY_REFUNDED', 'REFUNDED')),
  provider_tx_id TEXT UNIQUE,
  pix_qr_payload TEXT,
  paid_at TIMESTAMPTZ,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. Batch Uploads (Companies & Churches CSV)
CREATE TABLE IF NOT EXISTS batch_uploads (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID REFERENCES orders(id) ON DELETE RESTRICT,
  organization_type TEXT NOT NULL CHECK (organization_type IN ('COMPANY', 'CHURCH')),
  file_name TEXT NOT NULL,
  total_rows INTEGER NOT NULL CHECK (total_rows >= 0),
  valid_rows INTEGER NOT NULL DEFAULT 0,
  invalid_rows INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL CHECK (status IN ('UPLOADED', 'VALIDATED', 'AWAITING_PAYMENT', 'PROCESSING', 'COMPLETED', 'FAILED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 6. Gift Cards (Vales-Presente Digitais)
CREATE TABLE IF NOT EXISTS gift_cards (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
  batch_upload_id UUID REFERENCES batch_uploads(id) ON DELETE RESTRICT,
  public_token TEXT NOT NULL UNIQUE,
  theme_id TEXT NOT NULL,
  personal_message TEXT,
  net_amount_cents BIGINT NOT NULL CHECK (net_amount_cents > 0),
  fee_cents BIGINT NOT NULL CHECK (fee_cents >= 0),
  recipient_name TEXT NOT NULL,
  recipient_cpf CHAR(11) NOT NULL CHECK (recipient_cpf ~ '^[0-9]{11}$'),
  recipient_whatsapp TEXT NOT NULL,
  scheduled_at TIMESTAMPTZ,
  dispatched_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ NOT NULL,
  redeemed_at TIMESTAMPTZ,
  refunded_at TIMESTAMPTZ,
  status TEXT NOT NULL CHECK (status IN (
    'PENDING_PAYMENT', 'PAID_SCHEDULED', 'AVAILABLE', 'REDEEMING',
    'REDEEMED', 'EXPIRED', 'REFUNDING', 'REFUNDED', 'CANCELLED'
  )),
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_gift_cards_status_expires ON gift_cards(status, expires_at);
CREATE INDEX IF NOT EXISTS idx_gift_cards_order ON gift_cards(order_id);

-- 7. Payouts (Pix Saida + Trava DICT CPF)
CREATE TABLE IF NOT EXISTS payouts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  gift_card_id UUID NOT NULL REFERENCES gift_cards(id) ON DELETE RESTRICT,
  idempotency_key TEXT NOT NULL UNIQUE,
  pix_key_masked TEXT NOT NULL,
  dict_holder_cpf_masked TEXT,
  cpf_matched BOOLEAN NOT NULL,
  net_amount_cents BIGINT NOT NULL CHECK (net_amount_cents > 0),
  status TEXT NOT NULL CHECK (status IN ('PENDING', 'DICT_VALIDATED', 'BLOCKED_CPF_MISMATCH', 'PROCESSING', 'SETTLED', 'FAILED')),
  provider_payout_id TEXT UNIQUE,
  end_to_end_id TEXT,
  failure_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_payouts_one_active_per_gift
  ON payouts(gift_card_id)
  WHERE status IN ('PENDING', 'DICT_VALIDATED', 'PROCESSING', 'SETTLED');

-- 8. NFS-e Invoices (Strictly over platform service fee only)
CREATE TABLE IF NOT EXISTS nfse_invoices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
  idempotency_key TEXT NOT NULL UNIQUE,
  service_fee_cents BIGINT NOT NULL CHECK (service_fee_cents > 0),
  status TEXT NOT NULL CHECK (status IN ('PENDING', 'ISSUING', 'ISSUED', 'FAILED')),
  provider_invoice_id TEXT UNIQUE,
  nfse_number TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 9. Append-Only LGPD-Safe Audit Logs
CREATE TABLE IF NOT EXISTS audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_type TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  redacted_metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_audit_logs_immutable ON audit_logs;
CREATE TRIGGER trg_audit_logs_immutable
  BEFORE UPDATE OR DELETE ON audit_logs
  FOR EACH ROW EXECUTE FUNCTION prevent_append_only_mutation();
