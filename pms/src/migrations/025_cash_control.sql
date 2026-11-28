-- Phase 24: daily cash control. Cashier cash-ups, banking with deposit slips, petty cash on an imprest float,
-- US dollar cash at the day's rate, and the accounts these need.

INSERT INTO accounts (code, name, type, system, is_cash) VALUES
  ('1001', 'Cash on hand (US dollars)', 'asset', TRUE, TRUE),
  ('1005', 'Petty cash', 'asset', TRUE, TRUE),
  ('4950', 'Foreign exchange gains & losses', 'revenue', TRUE, FALSE),
  ('6950', 'Cash over & short', 'expense', TRUE, FALSE)
ON CONFLICT (code) DO NOTHING;
UPDATE accounts SET is_cash = TRUE WHERE code IN ('1001', '1005');

-- UGX for one unit of foreign currency, set each morning by the cashier or accountant
CREATE TABLE exchange_rates (
  rate_date DATE NOT NULL,
  currency  TEXT NOT NULL CHECK (currency IN ('USD')),
  rate      NUMERIC(12,4) NOT NULL CHECK (rate > 0),
  set_by    INT REFERENCES users(id),
  set_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (rate_date, currency)
);

-- a guest may pay cash in US dollars: the bill is settled in UGX at the day's rate
ALTER TABLE payments
  ADD COLUMN currency  TEXT NOT NULL DEFAULT 'UGX' CHECK (currency IN ('UGX','USD')),
  ADD COLUMN fx_amount NUMERIC(14,2) CHECK (fx_amount IS NULL OR fx_amount > 0),
  ADD COLUMN fx_rate   NUMERIC(12,4) CHECK (fx_rate IS NULL OR fx_rate > 0);

-- each cashier counts what they took at the end of the day; the difference is posted to cash over & short
CREATE TABLE cashups (
  id               SERIAL PRIMARY KEY,
  user_id          INT NOT NULL REFERENCES users(id),
  business_date    DATE NOT NULL,
  expected_ugx     BIGINT NOT NULL,
  counted_ugx      BIGINT NOT NULL CHECK (counted_ugx >= 0),
  expected_usd     NUMERIC(14,2) NOT NULL DEFAULT 0,
  counted_usd      NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (counted_usd >= 0),
  usd_rate         NUMERIC(12,4),
  card_total       BIGINT NOT NULL DEFAULT 0,
  momo_total       BIGINT NOT NULL DEFAULT 0,
  bank_total       BIGINT NOT NULL DEFAULT 0,
  denominations    JSONB NOT NULL DEFAULT '{}',
  variance_ugx     BIGINT NOT NULL DEFAULT 0,    -- UGX value of the whole difference (shillings and dollars)
  notes            TEXT,
  status           TEXT NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted','verified')),
  submitted_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  verified_by      INT REFERENCES users(id),
  verified_at      TIMESTAMPTZ,
  verify_note      TEXT,
  journal_entry_id BIGINT REFERENCES journal_entries(id),
  UNIQUE (user_id, business_date)
);

-- cash taken to the bank, with the deposit slip
CREATE TABLE bankings (
  id               SERIAL PRIMARY KEY,
  banking_date     DATE NOT NULL,
  to_account       TEXT NOT NULL REFERENCES accounts(code),
  slip_no          TEXT NOT NULL,
  ugx_amount       BIGINT NOT NULL DEFAULT 0 CHECK (ugx_amount >= 0),
  usd_amount       NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (usd_amount >= 0),
  usd_rate         NUMERIC(12,4),               -- the bank's buying rate
  usd_book_value   BIGINT NOT NULL DEFAULT 0,   -- what the dollars were worth in the books
  fx_difference    BIGINT NOT NULL DEFAULT 0,   -- gain (+) or loss (-) on the dollars
  deposited_by     TEXT,
  notes            TEXT,
  created_by       INT REFERENCES users(id),
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  journal_entry_id BIGINT REFERENCES journal_entries(id),
  CHECK (ugx_amount > 0 OR usd_amount > 0)
);

-- petty cash runs on a fixed float, topped back up by what was spent
ALTER TABLE settings ADD COLUMN petty_cash_float BIGINT NOT NULL DEFAULT 0 CHECK (petty_cash_float >= 0);
ALTER TABLE expenses ADD COLUMN voucher_no TEXT;
