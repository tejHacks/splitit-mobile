-- All money is integer kobo (₦1 = 100 kobo). No floats anywhere.

CREATE TABLE IF NOT EXISTS users (
  id            TEXT PRIMARY KEY,
  full_name     TEXT NOT NULL,
  email         TEXT NOT NULL UNIQUE,
  phone         TEXT NOT NULL UNIQUE,
  tag           TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  balance_kobo  BIGINT NOT NULL DEFAULT 0 CHECK (balance_kobo >= 0),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Every change to a balance writes one row here, in the same transaction.
-- reference is unique, so a retried webhook or double tap can't move money twice.
CREATE TABLE IF NOT EXISTS ledger (
  id            BIGSERIAL PRIMARY KEY,
  user_id       TEXT NOT NULL REFERENCES users(id),
  kind          TEXT NOT NULL CHECK (kind IN ('topup', 'share_payment', 'basket_release', 'refund', 'withdrawal', 'withdrawal_reversal')),
  amount_kobo   BIGINT NOT NULL,
  balance_after BIGINT NOT NULL,
  reference     TEXT NOT NULL UNIQUE,
  basket_id     TEXT,
  memo          TEXT NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ledger_user_idx ON ledger (user_id, id DESC);

CREATE TABLE IF NOT EXISTS topups (
  reference    TEXT PRIMARY KEY,
  user_id      TEXT NOT NULL REFERENCES users(id),
  amount_kobo  BIGINT NOT NULL CHECK (amount_kobo > 0),
  fee_kobo     BIGINT NOT NULL CHECK (fee_kobo >= 0),
  status       TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'success', 'failed')),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS withdrawals (
  reference      TEXT PRIMARY KEY,
  user_id        TEXT NOT NULL REFERENCES users(id),
  amount_kobo    BIGINT NOT NULL CHECK (amount_kobo > 0),
  fee_kobo       BIGINT NOT NULL CHECK (fee_kobo >= 0),
  bank_name      TEXT NOT NULL,
  account_number TEXT NOT NULL,
  account_name   TEXT NOT NULL,
  status         TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'success', 'failed', 'reversed')),
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at   TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS baskets (
  id           TEXT PRIMARY KEY,
  code         TEXT NOT NULL UNIQUE,
  organizer_id TEXT NOT NULL REFERENCES users(id),
  title        TEXT NOT NULL,
  items        JSONB NOT NULL,
  total_kobo   BIGINT NOT NULL CHECK (total_kobo > 0),
  -- Wallet money paid in and not yet released or refunded.
  held_kobo    BIGINT NOT NULL DEFAULT 0 CHECK (held_kobo >= 0),
  status       TEXT NOT NULL DEFAULT 'collecting' CHECK (status IN ('collecting', 'funded', 'released', 'cancelled')),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  closed_at    TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS shares (
  id          TEXT PRIMARY KEY,
  basket_id   TEXT NOT NULL REFERENCES baskets(id),
  position    INT NOT NULL,
  label       TEXT NOT NULL,
  user_id     TEXT REFERENCES users(id),
  amount_kobo BIGINT NOT NULL CHECK (amount_kobo > 0),
  status      TEXT NOT NULL DEFAULT 'unpaid' CHECK (status IN ('unpaid', 'paid', 'cash')),
  paid_at     TIMESTAMPTZ,
  UNIQUE (basket_id, user_id)
);
CREATE INDEX IF NOT EXISTS shares_user_idx ON shares (user_id);
