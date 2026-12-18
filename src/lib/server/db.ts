import { Pool, type PoolClient } from "@neondatabase/serverless";

declare global {
  var __bitdeckPool: Pool | undefined;
  var __bitdeckSchemaPromise: Promise<void> | undefined;
}

export function isDatabaseConfigured(): boolean {
  const url = process.env.DATABASE_URL?.trim();
  return Boolean(url && (url.startsWith("postgres://") || url.startsWith("postgresql://")));
}

export function getPool(): Pool {
  const url = process.env.DATABASE_URL?.trim();
  if (!url) {
    throw new Error("DATABASE_URL is not configured.");
  }
  if (!globalThis.__bitdeckPool) {
    globalThis.__bitdeckPool = new Pool({ connectionString: url });
  }
  return globalThis.__bitdeckPool;
}

const SCHEMA_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS users (
    uid VARCHAR(20) PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    age INTEGER,
    experience_level VARCHAR(24) NOT NULL DEFAULT 'beginner',
    picture TEXT,
    hd_index INTEGER GENERATED ALWAYS AS IDENTITY UNIQUE,
    evm_address TEXT NOT NULL,
    btc_address TEXT NOT NULL,
    sol_address TEXT NOT NULL,
    tron_address TEXT NOT NULL,
    xrp_address TEXT NOT NULL,
    xrp_tag VARCHAR(16) NOT NULL,
    custody_model VARCHAR(32) NOT NULL DEFAULT 'centralized-pooled',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE TABLE IF NOT EXISTS spot_balances (
    uid VARCHAR(20) NOT NULL,
    symbol VARCHAR(24) NOT NULL,
    balance NUMERIC(28, 10) NOT NULL DEFAULT 0 CHECK (balance >= 0),
    locked NUMERIC(28, 10) NOT NULL DEFAULT 0 CHECK (locked >= 0),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (uid, symbol)
  )`,
  `CREATE TABLE IF NOT EXISTS ledger_entries (
    id BIGSERIAL PRIMARY KEY,
    uid VARCHAR(20) NOT NULL,
    symbol VARCHAR(24) NOT NULL,
    delta NUMERIC(28, 10) NOT NULL,
    balance_after NUMERIC(28, 10) NOT NULL,
    entry_type VARCHAR(32) NOT NULL,
    reference_id TEXT NOT NULL,
    note TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_ledger_uid_created ON ledger_entries (uid, created_at DESC)`,
  `CREATE TABLE IF NOT EXISTS trades (
    id TEXT PRIMARY KEY,
    uid VARCHAR(20) NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
    side VARCHAR(8) NOT NULL,
    sell_symbol VARCHAR(24) NOT NULL,
    sell_amount NUMERIC(28, 10) NOT NULL,
    buy_symbol VARCHAR(24) NOT NULL,
    buy_amount NUMERIC(28, 10) NOT NULL,
    price_usd NUMERIC(28, 10) NOT NULL,
    fee_usd NUMERIC(28, 10) NOT NULL,
    fee_symbol VARCHAR(24) NOT NULL,
    fee_amount NUMERIC(28, 10) NOT NULL,
    chain_name TEXT NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'confirmed',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_trades_uid_created ON trades (uid, created_at DESC)`,
  `CREATE TABLE IF NOT EXISTS limit_orders (
    id TEXT PRIMARY KEY,
    uid VARCHAR(20) NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
    coin_id TEXT NOT NULL,
    symbol VARCHAR(24) NOT NULL,
    side VARCHAR(8) NOT NULL,
    limit_price_usd NUMERIC(28, 10) NOT NULL,
    amount_usdt NUMERIC(28, 10) NOT NULL,
    token_amount NUMERIC(28, 10) NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'open',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_limit_orders_uid_created ON limit_orders (uid, created_at DESC)`,
  `CREATE TABLE IF NOT EXISTS deposits (
    id BIGSERIAL PRIMARY KEY,
    uid VARCHAR(20) NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
    tx_hash TEXT NOT NULL,
    network_id VARCHAR(24) NOT NULL,
    symbol VARCHAR(24) NOT NULL,
    amount NUMERIC(28, 10) NOT NULL,
    usd_value NUMERIC(28, 10) NOT NULL,
    deposit_address TEXT NOT NULL,
    confirmations INTEGER NOT NULL DEFAULT 0,
    sweep_status VARCHAR(24) NOT NULL DEFAULT 'pending_sweep',
    sweep_tx_hash TEXT,
    status VARCHAR(24) NOT NULL DEFAULT 'confirmed',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (tx_hash, network_id)
  )`,
  `CREATE TABLE IF NOT EXISTS withdrawals (
    id TEXT PRIMARY KEY,
    uid VARCHAR(20) NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
    symbol VARCHAR(24) NOT NULL,
    network_id VARCHAR(24) NOT NULL,
    to_address TEXT NOT NULL,
    amount NUMERIC(28, 10) NOT NULL,
    fee_amount NUMERIC(28, 10) NOT NULL,
    fee_usd NUMERIC(28, 10) NOT NULL,
    total_debited NUMERIC(28, 10) NOT NULL,
    custody_tier VARCHAR(24) NOT NULL DEFAULT 'hot_mpc',
    tx_hash TEXT,
    status VARCHAR(24) NOT NULL DEFAULT 'pending_mpc',
    gas_paid_usd NUMERIC(28, 10) NOT NULL DEFAULT 0,
    net_gas_profit_usd NUMERIC(28, 10) NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE TABLE IF NOT EXISTS custody_gas_logs (
    id BIGSERIAL PRIMARY KEY,
    action_type VARCHAR(32) NOT NULL,
    network_id VARCHAR(24) NOT NULL,
    tx_hash TEXT,
    gas_paid_native NUMERIC(28, 12) NOT NULL DEFAULT 0,
    gas_paid_usd NUMERIC(28, 10) NOT NULL DEFAULT 0,
    reference_id TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE TABLE IF NOT EXISTS hedge_executions (
    id TEXT PRIMARY KEY,
    asset_symbol VARCHAR(24) NOT NULL,
    chain_id INTEGER NOT NULL,
    network_id VARCHAR(24) NOT NULL,
    direction VARCHAR(16) NOT NULL,
    notional_usd NUMERIC(28, 10) NOT NULL,
    sold_symbol VARCHAR(24) NOT NULL,
    sold_amount NUMERIC(28, 10) NOT NULL,
    bought_symbol VARCHAR(24) NOT NULL,
    bought_amount NUMERIC(28, 10) NOT NULL,
    tx_hash TEXT,
    gas_paid_usd NUMERIC(28, 10) NOT NULL DEFAULT 0,
    status VARCHAR(24) NOT NULL DEFAULT 'confirmed',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS custody_source VARCHAR(32) NOT NULL DEFAULT 'hmac-dev'`,
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS turnkey_wallet_id TEXT`,
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS referred_by_uid VARCHAR(20)`,
  `CREATE TABLE IF NOT EXISTS referrals (
    id BIGSERIAL PRIMARY KEY,
    referrer_uid VARCHAR(20) NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
    referred_uid VARCHAR(20) NOT NULL UNIQUE REFERENCES users(uid) ON DELETE CASCADE,
    reward_brt NUMERIC(28, 10) NOT NULL DEFAULT 1000,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `ALTER TABLE deposits ADD COLUMN IF NOT EXISTS sweep_gas_paid_usd NUMERIC(28, 10) NOT NULL DEFAULT 0`,
  `ALTER TABLE deposits ADD COLUMN IF NOT EXISTS custody_destination TEXT`,
  `ALTER TABLE deposits ADD COLUMN IF NOT EXISTS from_address TEXT`,
  `ALTER TABLE withdrawals ADD COLUMN IF NOT EXISTS gas_paid_usd NUMERIC(28, 10) NOT NULL DEFAULT 0`,
  `ALTER TABLE withdrawals ADD COLUMN IF NOT EXISTS net_gas_profit_usd NUMERIC(28, 10) NOT NULL DEFAULT 0`,
  `ALTER TABLE withdrawals ADD COLUMN IF NOT EXISTS quote_id TEXT`,
  `ALTER TABLE trades ADD COLUMN IF NOT EXISTS dex_cost_usd NUMERIC(28, 10) NOT NULL DEFAULT 0`,
  `CREATE TABLE IF NOT EXISTS token_contracts_cache (
    network_id VARCHAR(24) NOT NULL,
    symbol VARCHAR(32) NOT NULL,
    contract_address TEXT NOT NULL,
    decimals INTEGER NOT NULL,
    source VARCHAR(32) NOT NULL DEFAULT 'verified',
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (network_id, symbol)
  )`,
  `CREATE TABLE IF NOT EXISTS rate_limits (
    key TEXT PRIMARY KEY,
    count INTEGER NOT NULL DEFAULT 1,
    reset_at TIMESTAMPTZ NOT NULL
  )`,
  `ALTER TABLE trades ADD COLUMN IF NOT EXISTS quote_id TEXT`,
];

export async function ensureSchema(): Promise<void> {
  if (!isDatabaseConfigured()) return;
  if (!globalThis.__bitdeckSchemaPromise) {
    globalThis.__bitdeckSchemaPromise = (async () => {
      const pool = getPool();
      for (const stmt of SCHEMA_STATEMENTS) {
        await pool.query(stmt);
      }
    })().catch((err) => {
      globalThis.__bitdeckSchemaPromise = undefined;
      throw err;
    });
  }
  await globalThis.__bitdeckSchemaPromise;
}

export async function withTransaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  await ensureSchema();
  const pool = getPool();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}
