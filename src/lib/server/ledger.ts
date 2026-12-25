import type { PoolClient } from "@neondatabase/serverless";
import {
  type DepositAddresses,
  getNetworksForCoin,
  isNetworkSupportedForCoin,
  validateAddressForNetwork,
} from "@/lib/deposit-networks";
import {
  BITDECK_SPOT_FEE_RATE,
  BITRATE_LIMIT_MAKER_FEE_RATE,
  BRT_REFERRAL_BONUS,
  BRT_FIRST_TRADE_BONUS,
  BRT_PER_TRADE_BONUS,
  BRT_SIGNUP_BONUS,
  computeFixedWithdrawFee,
  DIRECT_COLD_SWEEP_THRESHOLD_USD,
  HOT_HIGH_WATERMARK_USD,
  HOT_LOW_WATERMARK_USD,
  HOT_MPC_AUTO_LIMIT_USD,
  HOT_TARGET_FLOAT_USD,
  MIN_DEPOSIT_USD,
  WITHDRAW_NETWORK_FEES,
} from "@/lib/fees";
import type { ExperienceLevel, LimitOrder, TradeRecord } from "@/lib/types";
import { deriveDepositIdentity } from "./addresses";
import { isAlchemyAutoWatchConfigured, registerAddressesWithAlchemy } from "./alchemy";
import { bridgeToChainForWithdrawal } from "./bridge";
import { ensureSchema, getPool, withTransaction } from "./db";
import { computeExposureReport } from "./hedger";
import { fetchServerLivePrices } from "./prices";
import { verifySignedSwapQuote, verifySignedWithdrawQuote } from "./quote-signer";
import { calculateLiveWithdrawQuote } from "./withdraw-quote";
import {
  discoverBtcDeposits,
  discoverSolanaDeposits,
  discoverTronDeposits,
  discoverXrpDeposits,
  executeTurnkeyBtcTransfer,
  executeTurnkeySolanaTransfer,
  executeTurnkeyTronTransfer,
  executeTurnkeyXrpTransfer,
  getBtcBalance,
  getNonEvmHotVaultAddresses,
  getSolanaTokenBalance,
  getTronTokenBalance,
  getXrpSpendableBalance,
  rebalanceSolanaWithJupiter,
} from "./non-evm";
import {
  ensureNativeGasForErc20Transfer,
  executeTurnkeyEvmTransfer,
  getAllActiveEvmSnapshots,
  getChainMode,
  getColdVaultSafeAddress,
  getEvmHotWalletTokenBalance,
  getEvmRuntimeConfig,
  isTurnkeyConfigured,
  isTurnkeyHotSignerReady,
  provisionTurnkeyDepositAddresses,
  rebalanceHotWalletWithZeroX,
} from "./turnkey";

export const FEE_TREASURY_UID = "BITRATE_TREASURY";

export function getOwnerProfitWallet(): `0x${string}` | null {
  const addr = process.env.OWNER_PROFIT_WALLET_ADDRESS?.trim();
  if (!addr || !addr.startsWith("0x") || addr === "0x0000000000000000000000000000000000000000") {
    return null;
  }
  return addr as `0x${string}`;
}

export interface DbUserProfile {
  uid: string;
  email: string;
  name: string;
  age?: number;
  experienceLevel: ExperienceLevel;
  picture?: string;
  depositAddress: `0x${string}`;
  depositAddresses: DepositAddresses;
  signedInAt: number;
}

async function applyBalanceDelta(
  client: PoolClient,
  params: {
    uid: string;
    symbol: string;
    delta: number;
    entryType: string;
    referenceId: string;
    note?: string;
  }
): Promise<number> {
  if (!Number.isFinite(params.delta)) {
    throw new Error("Invalid ledger amount.");
  }
  const debitTypes = new Set([
    "LIMIT_LOCK",
    "WITHDRAW_DEBIT",
    "TREASURY_PROFIT_SWEEP",
    "TRADE_BUY_SELL",
    "TRADE_SELL_SELL",
    "TRADE_SWAP_SELL",
  ]);
  const creditTypes = new Set([
    "DEPOSIT",
    "SIGNUP_BONUS",
    "REFERRAL_BONUS",
    "LIMIT_UNLOCK",
    "WITHDRAW_FEE",
    "WITHDRAW_REFUND",
    "FEE_TREASURY",
    "TRADE_BUY_BUY",
    "TRADE_SELL_BUY",
    "TRADE_SWAP_BUY",
  ]);
  if (debitTypes.has(params.entryType) && params.delta >= 0) {
    throw new Error(`Invalid debit delta for ${params.entryType}.`);
  }
  if (creditTypes.has(params.entryType) && params.delta < 0) {
    throw new Error(`Invalid credit delta for ${params.entryType}.`);
  }

  const sym = params.symbol.toUpperCase();

  await client.query(
    `INSERT INTO spot_balances (uid, symbol, balance, locked)
     VALUES ($1, $2, 0, 0)
     ON CONFLICT (uid, symbol) DO NOTHING`,
    [params.uid, sym]
  );

  const res = await client.query<{ balance: string }>(
    `SELECT balance FROM spot_balances WHERE uid = $1 AND symbol = $2 FOR UPDATE`,
    [params.uid, sym]
  );
  const current = Number(res.rows[0]?.balance ?? "0");
  const next = Number((current + params.delta).toFixed(10));

  if (next < -1e-9) {
    throw new Error(`Insufficient ${sym} balance (available: ${Math.max(0, current).toFixed(4)} ${sym}).`);
  }

  const safeNext = Math.max(0, next);
  await client.query(
    `UPDATE spot_balances SET balance = $1, updated_at = NOW() WHERE uid = $2 AND symbol = $3`,
    [safeNext, params.uid, sym]
  );

  await client.query(
    `INSERT INTO ledger_entries (uid, symbol, delta, balance_after, entry_type, reference_id, note)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [params.uid, sym, params.delta, safeNext, params.entryType, params.referenceId, params.note ?? null]
  );

  return safeNext;
}

export async function findExistingExchangeUserUid(email: string): Promise<string | null> {
  await ensureSchema();
  const pool = getPool();
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail) return null;
  const res = await pool.query<{ uid: string }>(
    `SELECT uid FROM users WHERE LOWER(email) = LOWER($1) LIMIT 1`,
    [cleanEmail]
  );
  return res.rows[0]?.uid ?? null;
}

export async function grantSignupBrtBonusOnce(uid: string): Promise<boolean> {
  return withTransaction(async (client) => {
    const existing = await client.query<{ id: number }>(
      `SELECT id FROM ledger_entries WHERE uid = $1 AND entry_type = 'SIGNUP_BONUS' LIMIT 1`,
      [uid]
    );
    if (existing.rows.length > 0) {
      return false;
    }
    await applyBalanceDelta(client, {
      uid,
      symbol: "BRT",
      delta: BRT_SIGNUP_BONUS,
      entryType: "SIGNUP_BONUS",
      referenceId: `signup_brt_${uid}`,
      note: "Welcome bonus: 2,000 BRT pre-launch Bitrate Tokens",
    });
    return true;
  });
}

export async function grantReferralBrtBonusOnce(params: {
  referrerUid: string;
  referredUid: string;
}): Promise<boolean> {
  const refUid = params.referrerUid.trim();
  const newUid = params.referredUid.trim();
  if (!refUid || !newUid || refUid === newUid) return false;

  return withTransaction(async (client) => {
    const referrerExists = await client.query<{ uid: string }>(
      `SELECT uid FROM users WHERE uid = $1 LIMIT 1`,
      [refUid]
    );
    if (referrerExists.rows.length === 0) return false;

    const inserted = await client.query<{ id: number }>(
      `INSERT INTO referrals (referrer_uid, referred_uid, reward_brt)
       VALUES ($1, $2, $3)
       ON CONFLICT (referred_uid) DO NOTHING
       RETURNING id`,
      [refUid, newUid, BRT_REFERRAL_BONUS]
    );
    if (inserted.rows.length === 0) return false;

    await client.query(
      `UPDATE users SET referred_by_uid = $1 WHERE uid = $2 AND referred_by_uid IS NULL`,
      [refUid, newUid]
    );

    await applyBalanceDelta(client, {
      uid: refUid,
      symbol: "BRT",
      delta: BRT_REFERRAL_BONUS,
      entryType: "REFERRAL_BONUS",
      referenceId: `ref_brt_${newUid}`,
      note: `Referral reward: +${BRT_REFERRAL_BONUS.toLocaleString()} BRT for inviting user ${newUid}`,
    });
    return true;
  });
}

export async function upsertExchangeUser(params: {
  email: string;
  name?: string;
  age?: number;
  experienceLevel?: ExperienceLevel;
  picture?: string;
  referredByUid?: string;
}): Promise<DbUserProfile & { brtBonusAwarded: boolean; referralBonusAwarded: boolean }> {
  await ensureSchema();
  const pool = getPool();
  const email = params.email.trim().toLowerCase();
  const { uid, depositAddresses } = deriveDepositIdentity(email);
  const cleanName = (params.name || email.split("@")[0]).trim();
  const expLevel: ExperienceLevel =
    params.experienceLevel === "intermediate" || params.experienceLevel === "advanced"
      ? params.experienceLevel
      : "beginner";

  const res = await pool.query<{
    uid: string;
    email: string;
    name: string;
    age: number | null;
    experience_level: string;
    picture: string | null;
    hd_index: number;
    evm_address: string;
    btc_address: string;
    sol_address: string;
    tron_address: string;
    xrp_address: string;
    xrp_tag: string;
    custody_source: string;
    created_at: Date;
  }>(
    `INSERT INTO users (
       uid, email, name, age, experience_level, picture,
       evm_address, btc_address, sol_address, tron_address, xrp_address, xrp_tag
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
     ON CONFLICT (email) DO UPDATE SET
       name = COALESCE(NULLIF($3, ''), users.name),
       age = COALESCE($4, users.age),
       experience_level = COALESCE($5, users.experience_level),
       picture = COALESCE($6, users.picture),
       updated_at = NOW()
     RETURNING *`,
    [
      uid,
      email,
      cleanName,
      params.age ?? null,
      expLevel,
      params.picture ?? null,
      depositAddresses.evm,
      depositAddresses.btc,
      depositAddresses.sol,
      depositAddresses.tron,
      depositAddresses.xrp,
      depositAddresses.xrpTag,
    ]
  );

  let row = res.rows[0];
  if (row.custody_source !== "turnkey-mpc" && isTurnkeyConfigured()) {
    try {
      const mpc = await provisionTurnkeyDepositAddresses(row.hd_index);
      const updated = await pool.query<typeof row>(
        `UPDATE users
         SET evm_address = COALESCE(NULLIF($1, ''), evm_address),
             btc_address = COALESCE(NULLIF($2, ''), btc_address),
             sol_address = COALESCE(NULLIF($3, ''), sol_address),
             tron_address = COALESCE(NULLIF($4, ''), tron_address),
             xrp_address = COALESCE(NULLIF($5, ''), xrp_address),
             custody_source = 'turnkey-mpc',
             turnkey_wallet_id = $6,
             updated_at = NOW()
         WHERE uid = $7
         RETURNING *`,
        [mpc.evm, mpc.btc, mpc.sol, mpc.tron, mpc.xrp, mpc.walletId, row.uid]
      );
      if (updated.rows[0]) row = updated.rows[0];
    } catch {
      // Keep deterministic dev addresses if Turnkey MPC call fails temporarily
    }
  }

  if (isAlchemyAutoWatchConfigured() && row.evm_address) {
    void registerAddressesWithAlchemy([row.evm_address]);
  }

  const brtBonusAwarded = await grantSignupBrtBonusOnce(row.uid);
  const referralBonusAwarded =
    brtBonusAwarded && params.referredByUid
      ? await grantReferralBrtBonusOnce({
          referrerUid: params.referredByUid,
          referredUid: row.uid,
        }).catch(() => false)
      : false;

  return {
    uid: row.uid,
    email: row.email,
    name: row.name,
    age: row.age ?? undefined,
    experienceLevel: row.experience_level as ExperienceLevel,
    picture: row.picture ?? undefined,
    depositAddress: row.evm_address as `0x${string}`,
    depositAddresses: {
      evm: row.evm_address as `0x${string}`,
      btc: row.btc_address,
      sol: row.sol_address,
      tron: row.tron_address,
      xrp: row.xrp_address,
      xrpTag: row.xrp_tag,
    },
    signedInAt: new Date(row.created_at).getTime(),
    brtBonusAwarded,
    referralBonusAwarded,
  };
}

export async function getUserSnapshotByUid(uid: string): Promise<{
  user: DbUserProfile | null;
  balances: Record<string, number>;
  trades: TradeRecord[];
  limitOrders: LimitOrder[];
  transfers: import("@/lib/types").TransferRecord[];
  referralStats: {
    referralCount: number;
    totalEarnedBrt: number;
    referredUsers?: Array<{ uid: string; name: string; rewardBrt: number; joinedAt: number }>;
  };
}> {
  await ensureSchema();
  const pool = getPool();

  const userRes = await pool.query<{
    uid: string;
    email: string;
    name: string;
    age: number | null;
    experience_level: string;
    picture: string | null;
    evm_address: string;
    btc_address: string;
    sol_address: string;
    tron_address: string;
    xrp_address: string;
    xrp_tag: string;
    created_at: Date;
  }>(`SELECT * FROM users WHERE uid = $1`, [uid]);

  if (userRes.rows.length === 0) {
    return {
      user: null,
      balances: {},
      trades: [],
      limitOrders: [],
      transfers: [],
      referralStats: { referralCount: 0, totalEarnedBrt: 0 },
    };
  }

  const row = userRes.rows[0];
  const [balRes, tradeRes, orderRes, depRes, wdRes, refRes, refListRes] = await Promise.all([
    pool.query<{ symbol: string; balance: string }>(
      `SELECT symbol, balance FROM spot_balances WHERE uid = $1 AND balance > 0`,
      [uid]
    ),
    pool.query<{
      id: string;
      side: "BUY" | "SELL" | "SWAP";
      sell_symbol: string;
      sell_amount: string;
      buy_symbol: string;
      buy_amount: string;
      price_usd: string;
      fee_usd: string;
      chain_name: string;
      status: "confirmed" | "pending" | "failed";
      created_at: Date;
    }>(`SELECT * FROM trades WHERE uid = $1 ORDER BY created_at DESC LIMIT 50`, [uid]),
    pool.query<{
      id: string;
      coin_id: string;
      symbol: string;
      side: "BUY" | "SELL";
      limit_price_usd: string;
      amount_usdt: string;
      token_amount: string;
      status: "open" | "filled" | "cancelled";
      created_at: Date;
    }>(`SELECT * FROM limit_orders WHERE uid = $1 ORDER BY created_at DESC LIMIT 50`, [uid]),
    pool.query<{
      id: number;
      tx_hash: string;
      network_id: string;
      symbol: string;
      amount: string;
      usd_value: string;
      deposit_address: string;
      from_address: string | null;
      status: string;
      created_at: Date;
    }>(`SELECT id, tx_hash, network_id, symbol, amount, usd_value, deposit_address, from_address, status, created_at FROM deposits WHERE uid = $1 ORDER BY created_at DESC LIMIT 50`, [uid]),
    pool.query<{
      id: string;
      symbol: string;
      network_id: string;
      to_address: string;
      amount: string;
      fee_amount: string;
      fee_usd: string;
      custody_tier: string;
      tx_hash: string | null;
      status: string;
      created_at: Date;
    }>(`SELECT id, symbol, network_id, to_address, amount, fee_amount, fee_usd, custody_tier, tx_hash, status, created_at FROM withdrawals WHERE uid = $1 ORDER BY created_at DESC LIMIT 50`, [uid]),
    pool.query<{ ref_count: string; total_brt: string }>(
      `SELECT COUNT(*)::text AS ref_count, COALESCE(SUM(reward_brt), 0)::text AS total_brt
       FROM referrals
       WHERE referrer_uid = $1`,
      [uid]
    ),
    pool.query<{ referred_uid: string; name: string; reward_brt: string; created_at: Date }>(
      `SELECT r.referred_uid, u.name, r.reward_brt, r.created_at
       FROM referrals r
       JOIN users u ON u.uid = r.referred_uid
       WHERE r.referrer_uid = $1
       ORDER BY r.created_at DESC
       LIMIT 100`,
      [uid]
    ),
  ]);

  const getOriginAddressForNetwork = (networkId: string) => {
    const id = networkId.toLowerCase();
    if (id === "btc" || id === "bitcoin") return row.btc_address;
    if (id === "sol" || id === "solana") return row.sol_address;
    if (id === "trc20" || id === "tron") return row.tron_address;
    if (id === "xrp") return row.xrp_address;
    return process.env.TURNKEY_HOT_WALLET_ADDRESS?.trim() || row.evm_address;
  };

  const transfers: import("@/lib/types").TransferRecord[] = [
    ...depRes.rows.map((d) => ({
      id: `dep_${d.id}`,
      direction: "RECEIVE" as const,
      symbol: d.symbol,
      amount: Number(d.amount),
      usdValue: Number(d.usd_value),
      networkId: d.network_id,
      fromAddress: d.from_address ?? undefined,
      toAddress: d.deposit_address,
      txHash: d.tx_hash,
      status: d.status,
      timestamp: new Date(d.created_at).getTime(),
    })),
    ...wdRes.rows.map((w) => ({
      id: w.id,
      direction: "SEND" as const,
      symbol: w.symbol,
      amount: Number(w.amount),
      feeAmount: Number(w.fee_amount),
      usdValue: 0,
      networkId: w.network_id,
      fromAddress: getOriginAddressForNetwork(w.network_id),
      toAddress: w.to_address,
      txHash: w.tx_hash ?? undefined,
      status: w.status,
      timestamp: new Date(w.created_at).getTime(),
    })),
  ].sort((a, b) => b.timestamp - a.timestamp);

  const balances: Record<string, number> = {};
  for (const b of balRes.rows) {
    balances[b.symbol] = Number(Number(b.balance).toFixed(8));
  }

  return {
    user: {
      uid: row.uid,
      email: row.email,
      name: row.name,
      age: row.age ?? undefined,
      experienceLevel: row.experience_level as ExperienceLevel,
      picture: row.picture ?? undefined,
      depositAddress: row.evm_address as `0x${string}`,
      depositAddresses: {
        evm: row.evm_address as `0x${string}`,
        btc: row.btc_address,
        sol: row.sol_address,
        tron: row.tron_address,
        xrp: row.xrp_address,
        xrpTag: row.xrp_tag,
      },
      signedInAt: new Date(row.created_at).getTime(),
    },
    balances,
    trades: tradeRes.rows.map((t) => ({
      id: t.id,
      timestamp: new Date(t.created_at).getTime(),
      side: t.side,
      sellSymbol: t.sell_symbol,
      sellAmount: Number(t.sell_amount),
      buySymbol: t.buy_symbol,
      buyAmount: Number(t.buy_amount),
      priceUsd: Number(t.price_usd),
      feeUsd: Number(t.fee_usd),
      mode: "sandbox",
      chainName: t.chain_name,
      status: t.status,
    })),
    limitOrders: orderRes.rows.map((o) => ({
      id: o.id,
      createdAt: new Date(o.created_at).getTime(),
      coinId: o.coin_id,
      symbol: o.symbol,
      side: o.side,
      limitPriceUsd: Number(o.limit_price_usd),
      amountUsdt: Number(o.amount_usdt),
      tokenAmount: Number(o.token_amount),
      status: o.status,
    })),
    transfers,
    referralStats: {
      referralCount: Number(refRes.rows[0]?.ref_count ?? 0),
      totalEarnedBrt: Number(refRes.rows[0]?.total_brt ?? 0),
      referredUsers: refListRes.rows.map((r) => ({
        uid: r.referred_uid,
        name: r.name,
        rewardBrt: Number(r.reward_brt),
        joinedAt: new Date(r.created_at).getTime(),
      })),
    },
  };
}

export async function executeAtomicSpotTrade(params: {
  uid: string;
  side: "BUY" | "SELL" | "SWAP";
  sellSymbol: string;
  sellAmount: number;
  buySymbol: string;
  buyAmount: number;
  priceUsd: number;
  feeUsd?: number;
  chainName?: string;
  quoteToken?: string;
  coinId?: string;
  sellContractAddress?: string;
  buyContractAddress?: string;
  dexChainId?: string;
}): Promise<{ record: TradeRecord; balances: Record<string, number> }> {
  const sellKey = params.sellSymbol.toUpperCase();
  const buyKey = params.buySymbol.toUpperCase();
  if (sellKey === "BRT" || buyKey === "BRT") {
    throw new Error("BRT (Bitrate Token) is a pre-launch reward ($0.00). Trading opens at official TGE launch.");
  }
  if (!Number.isFinite(params.sellAmount) || params.sellAmount <= 0) {
    throw new Error("Enter a valid positive amount.");
  }

  let authoritativeBuyAmount = params.buyAmount;
  let authoritativePriceUsd = params.priceUsd;
  let authoritativeFeeUsd = 0;
  let dexCostUsd = 0;
  let quoteId: string | null = null;

  if (params.quoteToken) {
    const signed = verifySignedSwapQuote(params.quoteToken);
    if (!signed) {
      throw new Error("Signed quote expired or invalid. Refresh quote and try again.");
    }
    if (
      signed.sellSymbol.toUpperCase() !== sellKey ||
      signed.buySymbol.toUpperCase() !== buyKey ||
      Math.abs(signed.sellAmount - params.sellAmount) > 1e-6
    ) {
      throw new Error("Quote parameters do not match trade order.");
    }
    authoritativeBuyAmount = signed.netBuyAmount;
    authoritativePriceUsd = signed.priceUsd;
    authoritativeFeeUsd = signed.bitrateFeeUsd;
    dexCostUsd = signed.dexCostUsd;
    quoteId = signed.quoteId;
  } else {
    // Recompute server-side from authoritative market prices (NEVER trust client buyAmount or priceUsd)
    const livePrices = await fetchServerLivePrices([
      {
        symbol: sellKey,
        coinId: params.side !== "BUY" ? params.coinId : undefined,
        contractAddress: params.sellContractAddress,
        dexChainId: params.dexChainId,
      },
      {
        symbol: buyKey,
        coinId: params.side === "BUY" ? params.coinId : undefined,
        contractAddress: params.buyContractAddress,
        dexChainId: params.dexChainId,
      },
    ]);
    const sellPx =
      livePrices[sellKey] ?? (["USDT", "USDC", "DAI", "FDUSD"].includes(sellKey) ? 1 : 0);
    const buyPx =
      livePrices[buyKey] ?? (["USDT", "USDC", "DAI", "FDUSD"].includes(buyKey) ? 1 : 0);

    if (!(sellPx > 0 && buyPx > 0)) {
      throw new Error("Live market price unavailable for this pair. Fetch a signed quote and retry.");
    }
    const notionalUsd = params.sellAmount * sellPx;
    authoritativeFeeUsd = Number((notionalUsd * BITDECK_SPOT_FEE_RATE).toFixed(6));
    const netUsd = Math.max(0, notionalUsd - authoritativeFeeUsd);
    authoritativeBuyAmount = Number((netUsd / buyPx).toFixed(8));
    authoritativePriceUsd = sellPx;
  }

  if (!Number.isFinite(authoritativeBuyAmount) || authoritativeBuyAmount <= 0) {
    throw new Error("Invalid output amount.");
  }

  const tradeId = `tr_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const feeSymbol = sellKey === "USDT" || params.side === "BUY" ? "USDT" : buyKey === "USDT" ? "USDT" : sellKey;
  const feeInFeeSymbol =
    feeSymbol === "USDT"
      ? authoritativeFeeUsd
      : Number((params.sellAmount * BITDECK_SPOT_FEE_RATE).toFixed(8));

  return withTransaction(async (client) => {
    if (quoteId) {
      const dupQ = await client.query(`SELECT 1 FROM trades WHERE quote_id = $1 LIMIT 1`, [quoteId]);
      if ((dupQ.rowCount ?? 0) > 0) {
        throw new Error("Signed quote already redeemed. Please fetch a fresh quote.");
      }
    }

    await applyBalanceDelta(client, {
      uid: params.uid,
      symbol: sellKey,
      delta: -params.sellAmount,
      entryType: `TRADE_${params.side}_SELL`,
      referenceId: tradeId,
    });

    await applyBalanceDelta(client, {
      uid: params.uid,
      symbol: buyKey,
      delta: authoritativeBuyAmount,
      entryType: `TRADE_${params.side}_BUY`,
      referenceId: tradeId,
    });

    if (feeInFeeSymbol > 0) {
      await applyBalanceDelta(client, {
        uid: FEE_TREASURY_UID,
        symbol: feeSymbol,
        delta: feeInFeeSymbol,
        entryType: "FEE_TREASURY",
        referenceId: tradeId,
        note: `0.08% spot fee from uid ${params.uid}`,
      });
    }

    const priorTradesRes = await client.query<{ cnt: number }>(
      `SELECT COUNT(*)::int AS cnt FROM trades WHERE uid = $1`,
      [params.uid]
    );
    const isFirstTrade = (priorTradesRes.rows[0]?.cnt ?? 0) === 0;
    const tradeNotionalUsd = Number((params.sellAmount * authoritativePriceUsd).toFixed(4));

    await client.query(
      `INSERT INTO trades (
         id, uid, side, sell_symbol, sell_amount, buy_symbol, buy_amount,
         price_usd, fee_usd, fee_symbol, fee_amount, chain_name, status, dex_cost_usd, quote_id
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, 'confirmed', $13, $14)`,
      [
        tradeId,
        params.uid,
        params.side,
        sellKey,
        params.sellAmount,
        buyKey,
        authoritativeBuyAmount,
        authoritativePriceUsd,
        authoritativeFeeUsd,
        feeSymbol,
        feeInFeeSymbol,
        params.chainName || "Bitrate Spot",
        dexCostUsd,
        quoteId,
      ]
    );

    if (tradeNotionalUsd >= MIN_DEPOSIT_USD) {
      const tradeRewardBrt = isFirstTrade ? BRT_FIRST_TRADE_BONUS : BRT_PER_TRADE_BONUS;
      await applyBalanceDelta(client, {
        uid: params.uid,
        symbol: "BRT",
        delta: tradeRewardBrt,
        entryType: isFirstTrade ? "FIRST_TRADE_BONUS" : "TRADE_REWARD",
        referenceId: tradeId,
        note: isFirstTrade
          ? `First trade reward (+${BRT_FIRST_TRADE_BONUS} BRT)`
          : `Trade reward (+${BRT_PER_TRADE_BONUS} BRT)`,
      });
    }

    const balRes = await client.query<{ symbol: string; balance: string }>(
      `SELECT symbol, balance FROM spot_balances WHERE uid = $1 AND balance > 0`,
      [params.uid]
    );
    const balances: Record<string, number> = {};
    for (const r of balRes.rows) {
      balances[r.symbol] = Number(Number(r.balance).toFixed(8));
    }

    return {
      record: {
        id: tradeId,
        timestamp: Date.now(),
        side: params.side,
        sellSymbol: sellKey,
        sellAmount: params.sellAmount,
        buySymbol: buyKey,
        buyAmount: authoritativeBuyAmount,
        priceUsd: authoritativePriceUsd,
        feeUsd: authoritativeFeeUsd,
        mode: "sandbox",
        chainName: params.chainName || "Bitrate Spot",
        status: "confirmed",
      },
      balances,
    };
  });
}

export async function placeAtomicLimitOrder(params: {
  uid: string;
  coinId: string;
  symbol: string;
  side: "BUY" | "SELL";
  limitPriceUsd: number;
  amountUsdt: number;
  tokenAmount: number;
}): Promise<{ order: LimitOrder; balances: Record<string, number> }> {
  const sym = params.symbol.toUpperCase();
  if (sym === "BRT") {
    throw new Error("BRT (Bitrate Token) is a pre-launch reward ($0.00). Limit orders open at official TGE launch.");
  }
  if (params.side !== "BUY" && params.side !== "SELL") {
    throw new Error("Invalid limit order side.");
  }
  if (
    !Number.isFinite(params.limitPriceUsd) ||
    params.limitPriceUsd <= 0 ||
    !Number.isFinite(params.amountUsdt) ||
    params.amountUsdt <= 0 ||
    !Number.isFinite(params.tokenAmount) ||
    params.tokenAmount <= 0
  ) {
    throw new Error("Limit order price and amounts must be positive numbers.");
  }
  if (params.amountUsdt < MIN_DEPOSIT_USD) {
    throw new Error(`Minimum limit order size is $${MIN_DEPOSIT_USD}.00 USD.`);
  }
  const orderId = `lim_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

  return withTransaction(async (client) => {
    const openCountRes = await client.query<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt FROM limit_orders WHERE uid = $1 AND status = 'open'`,
      [params.uid]
    );
    if (Number(openCountRes.rows[0]?.cnt ?? 0) >= 50) {
      throw new Error("Maximum of 50 open limit orders reached. Cancel an existing order first.");
    }

    const lockSym = params.side === "BUY" ? "USDT" : sym;
    const lockAmt = params.side === "BUY" ? params.amountUsdt : params.tokenAmount;

    await applyBalanceDelta(client, {
      uid: params.uid,
      symbol: lockSym,
      delta: -lockAmt,
      entryType: "LIMIT_LOCK",
      referenceId: orderId,
    });

    await client.query(
      `INSERT INTO limit_orders (
         id, uid, coin_id, symbol, side, limit_price_usd, amount_usdt, token_amount, status
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'open')`,
      [
        orderId,
        params.uid,
        params.coinId,
        sym,
        params.side,
        params.limitPriceUsd,
        params.amountUsdt,
        params.tokenAmount,
      ]
    );

    const balRes = await client.query<{ symbol: string; balance: string }>(
      `SELECT symbol, balance FROM spot_balances WHERE uid = $1 AND balance > 0`,
      [params.uid]
    );
    const balances: Record<string, number> = {};
    for (const r of balRes.rows) balances[r.symbol] = Number(Number(r.balance).toFixed(8));

    return {
      order: {
        id: orderId,
        createdAt: Date.now(),
        coinId: params.coinId,
        symbol: sym,
        side: params.side,
        limitPriceUsd: params.limitPriceUsd,
        amountUsdt: params.amountUsdt,
        tokenAmount: params.tokenAmount,
        status: "open",
      },
      balances,
    };
  });
}

export async function cancelAtomicLimitOrder(uid: string, orderId: string): Promise<Record<string, number>> {
  return withTransaction(async (client) => {
    const orderRes = await client.query<{
      id: string;
      symbol: string;
      side: "BUY" | "SELL";
      amount_usdt: string;
      token_amount: string;
      status: string;
    }>(`SELECT * FROM limit_orders WHERE id = $1 AND uid = $2 FOR UPDATE`, [orderId, uid]);

    const ord = orderRes.rows[0];
    if (!ord || ord.status !== "open") {
      throw new Error("Open limit order not found.");
    }

    const unlockSym = ord.side === "BUY" ? "USDT" : ord.symbol;
    const unlockAmt = ord.side === "BUY" ? Number(ord.amount_usdt) : Number(ord.token_amount);

    await applyBalanceDelta(client, {
      uid,
      symbol: unlockSym,
      delta: unlockAmt,
      entryType: "LIMIT_UNLOCK",
      referenceId: orderId,
    });

    await client.query(
      `UPDATE limit_orders SET status = 'cancelled', updated_at = NOW() WHERE id = $1`,
      [orderId]
    );

    const balRes = await client.query<{ symbol: string; balance: string }>(
      `SELECT symbol, balance FROM spot_balances WHERE uid = $1 AND balance > 0`,
      [uid]
    );
    const balances: Record<string, number> = {};
    for (const r of balRes.rows) balances[r.symbol] = Number(Number(r.balance).toFixed(8));
    return balances;
  });
}

/**
 * Records a verified blockchain deposit ($5+ minimum) and queues sweep to Hot MPC / 2-of-3 Safe Cold Vault.
 */
export async function recordVerifiedDeposit(params: {
  txHash: string;
  networkId: string;
  depositAddress: string;
  fromAddress?: string;
  symbol: string;
  amount: number;
  usdValue: number;
  confirmations: number;
  xrpTag?: string;
}): Promise<{ credited: boolean; uid?: string; reason?: string }> {
  const minUsd = getChainMode() === "testnet" ? 0.01 : MIN_DEPOSIT_USD;
  const effectiveMinUsd = Math.max(0.01, minUsd - 0.05);
  if (params.usdValue < effectiveMinUsd) {
    return {
      credited: false,
      reason: `Deposit ($${params.usdValue.toFixed(2)}) is below the $${minUsd} anti-dust minimum.`,
    };
  }

  return withTransaction(async (client) => {
    const addrLower = params.depositAddress.trim();
    const userRes = params.xrpTag
      ? await client.query<{ uid: string }>(
          `SELECT uid FROM users WHERE xrp_address = $1 AND xrp_tag = $2 LIMIT 1`,
          [addrLower, params.xrpTag]
        )
      : await client.query<{ uid: string }>(
          `SELECT uid FROM users WHERE LOWER(evm_address) = LOWER($1) OR btc_address = $1 OR sol_address = $1 OR tron_address = $1 LIMIT 1`,
          [addrLower]
        );

    const uid = userRes.rows[0]?.uid;
    if (!uid) {
      return { credited: false, reason: "Deposit address not mapped to any Bitrate user." };
    }

    const dup = await client.query(
      `INSERT INTO deposits (
         uid, tx_hash, network_id, symbol, amount, usd_value, deposit_address, from_address, confirmations, sweep_status, status
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'confirmed')
       ON CONFLICT (tx_hash, network_id) DO NOTHING
       RETURNING id`,
      [
        uid,
        params.txHash,
        params.networkId,
        params.symbol.toUpperCase(),
        params.amount,
        params.usdValue,
        addrLower,
        params.fromAddress?.trim() || null,
        params.confirmations,
        params.usdValue >= DIRECT_COLD_SWEEP_THRESHOLD_USD
          ? "pending_cold_safe_sweep"
          : "pending_hot_mpc_sweep",
      ]
    );

    if (dup.rowCount === 0) {
      return { credited: false, uid, reason: "Deposit already processed (idempotent replay)." };
    }

    await applyBalanceDelta(client, {
      uid,
      symbol: params.symbol,
      delta: params.amount,
      entryType: "DEPOSIT",
      referenceId: params.txHash,
      note: `Verified ${params.networkId.toUpperCase()} deposit`,
    });

    return { credited: true, uid };
  });
}

export async function requestAtomicWithdrawal(params: {
  uid: string;
  symbol: string;
  networkId: string;
  toAddress: string;
  amount: number;
  assetPriceUsd?: number;
  withdrawQuoteToken?: string;
}): Promise<{
  withdrawalId: string;
  feeAmount: number;
  feeUsd: number;
  netSendAmount: number;
  custodyTier: "hot_mpc" | "cold_safe_review";
  autoStatus?: "confirmed_onchain" | "queued_for_rebalance" | "cold_safe_review";
  txHash?: string;
  statusNote?: string;
  balances: Record<string, number>;
}> {
  const sym = params.symbol.toUpperCase();
  if (sym === "BRT") {
    throw new Error("BRT (Bitrate Token) is a pre-launch reward ($0.00). On-chain withdrawals unlock after token launch.");
  }
  if (!Number.isFinite(params.amount) || params.amount <= 0) {
    throw new Error("Enter a valid positive withdrawal amount.");
  }

  if (!WITHDRAW_NETWORK_FEES[params.networkId]) {
    throw new Error(`Unsupported withdrawal network '${params.networkId}'.`);
  }
  if (!isNetworkSupportedForCoin(sym, params.networkId)) {
    const allowed = getNetworksForCoin(sym)
      .map((n) => n.shortName)
      .join(", ");
    throw new Error(
      `${sym} withdrawals are not supported on ${WITHDRAW_NETWORK_FEES[params.networkId].shortName}. Supported networks: ${allowed}.`
    );
  }
  const trimmedTo = params.toAddress.trim();
  const addrCheck = validateAddressForNetwork(trimmedTo, params.networkId);
  if (!addrCheck.valid) {
    throw new Error(addrCheck.error || "Enter a valid destination blockchain address.");
  }

  const isEvmNet = ["bep20", "erc20", "base", "arbitrum", "polygon"].includes(params.networkId);
  const runtime = getEvmRuntimeConfig(params.networkId);

  let authoritativePriceUsd = 0;
  let effectiveFeeToken = 0;
  let effectiveFeeUsd = 0;
  let effectiveProfitUsd = 0;
  let effectiveGasAndRouteUsd = 0;
  let quoteId: string | null = null;
  let feeNote = "";
  let shortNetName = WITHDRAW_NETWORK_FEES[params.networkId].shortName;

  if (params.withdrawQuoteToken) {
    const signed = verifySignedWithdrawQuote(params.withdrawQuoteToken);
    if (
      signed &&
      signed.symbol.toUpperCase() === sym &&
      signed.networkId === params.networkId &&
      Math.abs(signed.amount - params.amount) <= 1e-6
    ) {
      authoritativePriceUsd = signed.priceUsd;
      effectiveFeeToken = signed.feeToken;
      effectiveFeeUsd = signed.totalFeeUsd;
      effectiveProfitUsd = signed.profitUsd;
      effectiveGasAndRouteUsd = Number((signed.gasUsd + signed.routeFeeUsd).toFixed(4));
      quoteId = signed.quoteId;
      feeNote = `Live ${shortNetName} gas+route ($${effectiveGasAndRouteUsd.toFixed(4)}) + 0.08% Bitrate margin ($${effectiveProfitUsd.toFixed(4)})`;
    }
  }

  const prices = await fetchServerLivePrices([
    { symbol: runtime.nativeSymbol },
    { symbol: sym },
    { symbol: "USDT" },
    { symbol: "USDC" },
  ]);

  if (!quoteId) {
    const liveQ = await calculateLiveWithdrawQuote({
      symbol: sym,
      networkId: params.networkId,
      amount: params.amount,
      clientAssetPriceUsd: params.assetPriceUsd,
    });
    authoritativePriceUsd = liveQ.priceUsd;
    effectiveFeeToken = liveQ.feeToken;
    effectiveFeeUsd = liveQ.totalFeeUsd;
    effectiveProfitUsd = liveQ.profitUsd;
    effectiveGasAndRouteUsd = Number((liveQ.gasUsd + liveQ.routeFeeUsd).toFixed(4));
    shortNetName = liveQ.shortName;
    feeNote = `Live ${shortNetName} gas+route ($${effectiveGasAndRouteUsd.toFixed(4)}) + 0.05% Bitrate margin ($${effectiveProfitUsd.toFixed(4)})`;
  }

  const baselineFee = computeFixedWithdrawFee({
    symbol: sym,
    networkId: params.networkId,
    assetPriceUsd: authoritativePriceUsd,
  });

  if (params.amount < baselineFee.minWithdrawToken) {
    throw new Error(
      `Minimum withdrawal on ${shortNetName} is $${baselineFee.minWithdrawUsd} (~${baselineFee.minWithdrawToken.toFixed(6)} ${sym}).`
    );
  }

  const totalDebit = Number(params.amount.toFixed(8));
  const netSendAmount = Number((totalDebit - effectiveFeeToken).toFixed(8));
  if (netSendAmount <= 0) {
    throw new Error(
      `Withdrawal amount (${totalDebit} ${sym}) must exceed the live network fee (${effectiveFeeToken} ${sym}).`
    );
  }

  const withdrawalId = `wd_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const approxUsd = authoritativePriceUsd > 0 ? netSendAmount * authoritativePriceUsd : netSendAmount;
  const custodyTier: "hot_mpc" | "cold_safe_review" =
    approxUsd >= HOT_MPC_AUTO_LIMIT_USD ? "cold_safe_review" : "hot_mpc";

  const wdResult = await withTransaction(async (client) => {
    if (quoteId) {
      const dupQ = await client.query(`SELECT 1 FROM withdrawals WHERE quote_id = $1 LIMIT 1`, [quoteId]);
      if ((dupQ.rowCount ?? 0) > 0) {
        throw new Error("Withdrawal fee quote already used. Please refresh and submit again.");
      }
    }

    await applyBalanceDelta(client, {
      uid: params.uid,
      symbol: sym,
      delta: -totalDebit,
      entryType: "WITHDRAW_DEBIT",
      referenceId: withdrawalId,
      note: `Send ${netSendAmount} ${sym} + ${effectiveFeeToken} ${sym} (${feeNote})`,
    });

    await applyBalanceDelta(client, {
      uid: FEE_TREASURY_UID,
      symbol: sym,
      delta: effectiveFeeToken,
      entryType: "WITHDRAW_FEE",
      referenceId: withdrawalId,
      note: feeNote,
    });

    await client.query(
      `INSERT INTO withdrawals (
         id, uid, symbol, network_id, to_address, amount, fee_amount, fee_usd, total_debited, custody_tier, status, quote_id
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'pending_mpc', $11)`,
      [
        withdrawalId,
        params.uid,
        sym,
        params.networkId,
        trimmedTo,
        netSendAmount,
        effectiveFeeToken,
        effectiveFeeUsd,
        totalDebit,
        custodyTier,
        quoteId,
      ]
    );

    const balRes = await client.query<{ symbol: string; balance: string }>(
      `SELECT symbol, balance FROM spot_balances WHERE uid = $1 AND balance > 0`,
      [params.uid]
    );
    const balances: Record<string, number> = {};
    for (const r of balRes.rows) balances[r.symbol] = Number(Number(r.balance).toFixed(8));

    return {
      withdrawalId,
      feeAmount: effectiveFeeToken,
      feeUsd: effectiveFeeUsd,
      netSendAmount,
      custodyTier,
      balances,
    };
  });

  if (
    custodyTier === "hot_mpc" &&
    isEvmNet &&
    isTurnkeyHotSignerReady() &&
    params.toAddress.trim().startsWith("0x")
  ) {
    const hotAddress = process.env.TURNKEY_HOT_WALLET_ADDRESS!.trim() as `0x${string}`;

    let balCheck = await getEvmHotWalletTokenBalance({
      networkId: params.networkId,
      symbol: sym,
      address: hotAddress,
    });

    const pool = getPool();
    if (balCheck.tokenMapped && balCheck.balance < netSendAmount) {
      try {
        const rebal = await rebalanceHotWalletWithZeroX({
          networkId: params.networkId,
          targetSymbol: sym,
          neededAmount: netSendAmount,
          targetPriceUsd: authoritativePriceUsd,
          pricesBySymbol: prices,
          hotAddress,
        });
        if (rebal.rebalanced && rebal.txHash) {
          await pool.query(
            `INSERT INTO custody_gas_logs (action_type, network_id, tx_hash, gas_paid_native, gas_paid_usd, reference_id)
             VALUES ('dex_rebalance', $1, $2, $3, $4, $5)`,
            [
              params.networkId,
              rebal.txHash,
              rebal.gasPaidNative ?? 0,
              rebal.gasPaidUsd ?? 0,
              `${withdrawalId}_${rebal.soldSymbol}_to_${sym}`,
            ]
          );
          balCheck = await getEvmHotWalletTokenBalance({
            networkId: params.networkId,
            symbol: sym,
            address: hotAddress,
          });
        }
      } catch {
        // Fall through cleanly to cross-chain bridge / pending_mpc queue
      }
    }

    // Phase 5 on-demand cross-chain bridge refill when same-chain & 0x DEX swap are short
    if (balCheck.tokenMapped && balCheck.balance < netSendAmount) {
      try {
        const bridged = await bridgeToChainForWithdrawal({
          targetNetworkId: params.networkId,
          symbol: sym,
          neededAmount: netSendAmount - balCheck.balance,
          hotAddress,
          withdrawalId,
        });
        if (bridged.ok) {
          balCheck = await getEvmHotWalletTokenBalance({
            networkId: params.networkId,
            symbol: sym,
            address: hotAddress,
          });
        }
      } catch {
        // Queue safely if cross-chain route isn't settled yet
      }
    }

    if (!balCheck.tokenMapped || balCheck.balance < netSendAmount) {
      return {
        ...wdResult,
        autoStatus: "queued_for_rebalance",
        statusNote: `Hot MPC currently holds ${balCheck.balance.toFixed(6)} ${sym} on ${runtime.chain.name}. Queued safely for admin/DEX liquidity rebalance.`,
      };
    }

    try {
      const txOut = await executeTurnkeyEvmTransfer({
        fromAddress: hotAddress,
        toAddress: params.toAddress.trim() as `0x${string}`,
        networkId: params.networkId,
        symbol: sym,
        amount: netSendAmount,
        nativePriceUsd: prices[runtime.nativeSymbol] ?? 0,
      });

      const netMargin = Number((effectiveFeeUsd - txOut.gasPaidUsd).toFixed(8));
      await pool.query(
        `UPDATE withdrawals
         SET status = 'confirmed', tx_hash = $1, gas_paid_usd = $2, net_gas_profit_usd = $3
         WHERE id = $4`,
        [txOut.txHash, txOut.gasPaidUsd, netMargin, withdrawalId]
      );
      await pool.query(
        `INSERT INTO custody_gas_logs (action_type, network_id, tx_hash, gas_paid_native, gas_paid_usd, reference_id)
         VALUES ('hot_withdrawal', $1, $2, $3, $4, $5)`,
        [params.networkId, txOut.txHash, txOut.gasPaidNative, txOut.gasPaidUsd, withdrawalId]
      );

      return {
        ...wdResult,
        autoStatus: "confirmed_onchain",
        txHash: txOut.txHash,
      };
    } catch (err) {
      console.error("[withdraw] On-chain MPC payout failed:", withdrawalId, params.networkId, err);
      await updateWithdrawalStatus({ withdrawalId, status: "failed" });
      throw new Error(
        "Withdrawal could not be completed on-chain and your balance has been refunded automatically. Please try again shortly."
      );
    }
  }

  // Non-EVM automated Turnkey Hot Vault payout (< $10,000) for Solana, TRON, Bitcoin & XRP
  if (
    custodyTier === "hot_mpc" &&
    ["sol", "trc20", "btc", "xrp"].includes(params.networkId) &&
    isTurnkeyConfigured() &&
    getChainMode() === "mainnet"
  ) {
    const pool = getPool();
    try {
      const vaults = await getNonEvmHotVaultAddresses();
      let txHash: string | undefined;
      let gasPaidNative = 0;

      if (params.networkId === "sol" && vaults.sol) {
        let solCheck = await getSolanaTokenBalance({ address: vaults.sol, symbol: sym });
        if (solCheck.mapped && solCheck.balance < netSendAmount) {
          const jup = await rebalanceSolanaWithJupiter({
            targetSymbol: sym,
            neededAmount: netSendAmount - solCheck.balance,
            targetPriceUsd: authoritativePriceUsd,
            hotAddress: vaults.sol,
          }).catch(() => ({ rebalanced: false }));
          if (jup.rebalanced) {
            solCheck = await getSolanaTokenBalance({ address: vaults.sol, symbol: sym });
          }
        }
        if (solCheck.mapped && solCheck.balance >= netSendAmount) {
          const out = await executeTurnkeySolanaTransfer({
            fromAddress: vaults.sol,
            toAddress: trimmedTo,
            symbol: sym,
            amount: netSendAmount,
          });
          txHash = out.txHash;
          gasPaidNative = out.gasPaidNative;
        }
      } else if (params.networkId === "trc20" && vaults.tron) {
        const tronCheck = await getTronTokenBalance({ address: vaults.tron, symbol: sym });
        if (tronCheck.balance >= netSendAmount) {
          const out = await executeTurnkeyTronTransfer({
            fromAddress: vaults.tron,
            toAddress: trimmedTo,
            symbol: sym,
            amount: netSendAmount,
          });
          txHash = out.txHash;
          gasPaidNative = out.gasPaidNative;
        }
      } else if (params.networkId === "btc" && vaults.btc) {
        const btcBal = await getBtcBalance(vaults.btc);
        if (btcBal >= netSendAmount + 0.00003) {
          const out = await executeTurnkeyBtcTransfer({
            fromAddress: vaults.btc,
            toAddress: trimmedTo,
            amount: netSendAmount,
          });
          txHash = out.txHash;
          gasPaidNative = out.gasPaidNative;
        }
      } else if (params.networkId === "xrp" && vaults.xrp) {
        const xrpBal = await getXrpSpendableBalance(vaults.xrp);
        if (xrpBal >= netSendAmount) {
          const out = await executeTurnkeyXrpTransfer({
            fromAddress: vaults.xrp,
            toAddress: trimmedTo,
            amount: netSendAmount,
          });
          txHash = out.txHash;
          gasPaidNative = out.gasPaidNative;
        }
      }

      if (txHash) {
        const gasPaidUsd = Number((gasPaidNative * (prices[runtime.nativeSymbol] ?? 0)).toFixed(8));
        const netMargin = Number((effectiveFeeUsd - gasPaidUsd).toFixed(8));
        await pool.query(
          `UPDATE withdrawals
           SET status = 'confirmed', tx_hash = $1, gas_paid_usd = $2, net_gas_profit_usd = $3
           WHERE id = $4`,
          [txHash, gasPaidUsd, netMargin, withdrawalId]
        );
        await pool.query(
          `INSERT INTO custody_gas_logs (action_type, network_id, tx_hash, gas_paid_native, gas_paid_usd, reference_id)
           VALUES ('hot_withdrawal', $1, $2, $3, $4, $5)`,
          [params.networkId, txHash, gasPaidNative, gasPaidUsd, withdrawalId]
        );
        return {
          ...wdResult,
          autoStatus: "confirmed_onchain",
          txHash,
        };
      }
    } catch {
      // If Hot Vault lacks gas/liquidity, keep safely in pending_mpc queue for /admin
    }
  }

  return {
    ...wdResult,
    autoStatus: custodyTier === "cold_safe_review" ? "cold_safe_review" : "queued_for_rebalance",
  };
}

export async function listOpenLimitOrdersForMatch(uid?: string): Promise<
  Array<{ id: string; uid: string; coinId: string; symbol: string; side: "BUY" | "SELL"; limitPriceUsd: number }>
> {
  await ensureSchema();
  const pool = getPool();
  const res = uid
    ? await pool.query<{
        id: string;
        uid: string;
        coin_id: string;
        symbol: string;
        side: "BUY" | "SELL";
        limit_price_usd: string;
      }>(
        `SELECT id, uid, coin_id, symbol, side, limit_price_usd
         FROM limit_orders
         WHERE status = 'open' AND uid = $1
         ORDER BY created_at ASC
         LIMIT 50`,
        [uid]
      )
    : await pool.query<{
        id: string;
        uid: string;
        coin_id: string;
        symbol: string;
        side: "BUY" | "SELL";
        limit_price_usd: string;
      }>(
        `SELECT id, uid, coin_id, symbol, side, limit_price_usd
         FROM limit_orders
         WHERE status = 'open'
         ORDER BY created_at ASC
         LIMIT 100`
      );

  return res.rows.map((r) => ({
    id: r.id,
    uid: r.uid,
    coinId: r.coin_id,
    symbol: r.symbol,
    side: r.side,
    limitPriceUsd: Number(r.limit_price_usd),
  }));
}

export async function matchOpenLimitOrders(params: {
  uid?: string;
  livePricesBySymbol: Record<string, number>;
}): Promise<{ filledOrders: LimitOrder[]; tradesCreated: TradeRecord[] }> {
  const candidates = await listOpenLimitOrdersForMatch(params.uid);
  const filledOrders: LimitOrder[] = [];
  const tradesCreated: TradeRecord[] = [];

  for (const cand of candidates) {
    const marketPrice = params.livePricesBySymbol[cand.symbol.toUpperCase()];
    if (!marketPrice || !Number.isFinite(marketPrice) || marketPrice <= 0) continue;

    const shouldFill =
      cand.side === "BUY" ? marketPrice <= cand.limitPriceUsd : marketPrice >= cand.limitPriceUsd;
    if (!shouldFill) continue;

    const filled = await withTransaction(async (client) => {
      const ordRes = await client.query<{
        id: string;
        uid: string;
        coin_id: string;
        symbol: string;
        side: "BUY" | "SELL";
        limit_price_usd: string;
        amount_usdt: string;
        token_amount: string;
        status: string;
        created_at: Date;
      }>(`SELECT * FROM limit_orders WHERE id = $1 AND status = 'open' FOR UPDATE`, [cand.id]);

      const ord = ordRes.rows[0];
      if (!ord) return null;

      const limitPrice = Number(ord.limit_price_usd);
      const execPrice =
        ord.side === "BUY" ? Math.min(limitPrice, marketPrice) : Math.max(limitPrice, marketPrice);
      const tradeId = `tr_lim_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

      let sellSymbol: string;
      let sellAmount: number;
      let buySymbol: string;
      let buyAmount: number;
      let feeUsd: number;

      if (ord.side === "BUY") {
        // Locked USDT was already deducted on placeAtomicLimitOrder
        const lockedUsdt = Number(ord.amount_usdt);
        feeUsd = Number((lockedUsdt * BITRATE_LIMIT_MAKER_FEE_RATE).toFixed(6));
        const netUsdt = Math.max(0, lockedUsdt - feeUsd);
        buyAmount = Number((netUsdt / execPrice).toFixed(8));
        sellSymbol = "USDT";
        sellAmount = lockedUsdt;
        buySymbol = ord.symbol;

        await applyBalanceDelta(client, {
          uid: ord.uid,
          symbol: buySymbol,
          delta: buyAmount,
          entryType: "TRADE_BUY",
          referenceId: tradeId,
          note: `Limit Buy fill @ $${execPrice.toFixed(4)}`,
        });
      } else {
        // Locked tokens were already deducted on placeAtomicLimitOrder
        const lockedToken = Number(ord.token_amount);
        const grossUsdt = lockedToken * execPrice;
        feeUsd = Number((grossUsdt * BITRATE_LIMIT_MAKER_FEE_RATE).toFixed(6));
        const netUsdt = Number(Math.max(0, grossUsdt - feeUsd).toFixed(8));
        sellSymbol = ord.symbol;
        sellAmount = lockedToken;
        buySymbol = "USDT";
        buyAmount = netUsdt;

        await applyBalanceDelta(client, {
          uid: ord.uid,
          symbol: "USDT",
          delta: buyAmount,
          entryType: "TRADE_SELL",
          referenceId: tradeId,
          note: `Limit Sell fill @ $${execPrice.toFixed(4)}`,
        });
      }

      if (feeUsd > 0) {
        await applyBalanceDelta(client, {
          uid: FEE_TREASURY_UID,
          symbol: "USDT",
          delta: feeUsd,
          entryType: "FEE_TREASURY",
          referenceId: tradeId,
          note: `0.05% limit maker fee from uid ${ord.uid}`,
        });
      }

      await client.query(
        `UPDATE limit_orders SET status = 'filled', updated_at = NOW() WHERE id = $1`,
        [ord.id]
      );

      await client.query(
        `INSERT INTO trades (
           id, uid, side, sell_symbol, sell_amount, buy_symbol, buy_amount,
           price_usd, fee_usd, fee_symbol, fee_amount, chain_name, status
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'USDT', $9, 'Bitrate Limit Engine', 'confirmed')`,
        [tradeId, ord.uid, ord.side, sellSymbol, sellAmount, buySymbol, buyAmount, execPrice, feeUsd]
      );

      return {
        order: {
          id: ord.id,
          createdAt: new Date(ord.created_at).getTime(),
          coinId: ord.coin_id,
          symbol: ord.symbol,
          side: ord.side,
          limitPriceUsd: limitPrice,
          amountUsdt: Number(ord.amount_usdt),
          tokenAmount: Number(ord.token_amount),
          status: "filled" as const,
        },
        trade: {
          id: tradeId,
          timestamp: Date.now(),
          side: ord.side,
          sellSymbol,
          sellAmount,
          buySymbol,
          buyAmount,
          priceUsd: execPrice,
          feeUsd,
          mode: "sandbox" as const,
          chainName: "Bitrate Limit Engine",
          status: "confirmed" as const,
        },
      };
    });

    if (filled) {
      filledOrders.push(filled.order);
      tradesCreated.push(filled.trade);
    }
  }

  return { filledOrders, tradesCreated };
}

export async function markDepositSwept(params: {
  depositId: number;
  sweepStatus: "swept_to_hot" | "swept_to_cold_safe";
  sweepTxHash?: string;
}) {
  await ensureSchema();
  const pool = getPool();
  await pool.query(
    `UPDATE deposits SET sweep_status = $1, sweep_tx_hash = COALESCE($2, sweep_tx_hash) WHERE id = $3`,
    [params.sweepStatus, params.sweepTxHash?.trim() || null, params.depositId]
  );
}

export async function updateWithdrawalStatus(params: {
  withdrawalId: string;
  status: "broadcasted" | "confirmed" | "failed";
  txHash?: string;
}) {
  return withTransaction(async (client) => {
    const res = await client.query<{
      id: string;
      uid: string;
      symbol: string;
      total_debited: string;
      fee_amount: string;
      status: string;
    }>(`SELECT * FROM withdrawals WHERE id = $1 FOR UPDATE`, [params.withdrawalId]);

    const wd = res.rows[0];
    if (!wd) throw new Error("Withdrawal record not found.");
    if (wd.status === "failed" || wd.status === "confirmed") {
      throw new Error(`Withdrawal is already ${wd.status}.`);
    }

    if (params.status === "failed") {
      await applyBalanceDelta(client, {
        uid: wd.uid,
        symbol: wd.symbol,
        delta: Number(wd.total_debited),
        entryType: "WITHDRAW_REFUND",
        referenceId: wd.id,
        note: "Refund failed withdrawal",
      });
      await applyBalanceDelta(client, {
        uid: FEE_TREASURY_UID,
        symbol: wd.symbol,
        delta: -Number(wd.fee_amount),
        entryType: "WITHDRAW_FEE_REVERSAL",
        referenceId: wd.id,
      });
    }

    await client.query(
      `UPDATE withdrawals SET status = $1, tx_hash = COALESCE($2, tx_hash) WHERE id = $3`,
      [params.status, params.txHash?.trim() || null, wd.id]
    );
  });
}

export async function pollNonEvmDeposits(): Promise<{
  scannedUsers: number;
  creditedCount: number;
}> {
  if (getChainMode() !== "mainnet") {
    return { scannedUsers: 0, creditedCount: 0 };
  }
  await ensureSchema();
  const pool = getPool();
  const usersRes = await pool.query<{
    uid: string;
    sol_address: string;
    tron_address: string;
    btc_address: string;
    xrp_address: string;
    xrp_tag: string;
  }>(
    `SELECT uid, sol_address, tron_address, btc_address, xrp_address, xrp_tag
     FROM users
     ORDER BY created_at DESC
     LIMIT 20`
  );

  let creditedCount = 0;
  const livePrices = await fetchServerLivePrices([
    { symbol: "SOL" },
    { symbol: "TRX" },
    { symbol: "BTC" },
    { symbol: "XRP" },
    { symbol: "USDT" },
    { symbol: "USDC" },
  ]);

  for (const u of usersRes.rows) {
    const checks = [
      { net: "sol", addr: u.sol_address, fn: () => discoverSolanaDeposits(u.sol_address) },
      { net: "trc20", addr: u.tron_address, fn: () => discoverTronDeposits(u.tron_address) },
      { net: "btc", addr: u.btc_address, fn: () => discoverBtcDeposits(u.btc_address) },
      { net: "xrp", addr: u.xrp_address, fn: () => discoverXrpDeposits(u.xrp_address, u.xrp_tag) },
    ];
    for (const c of checks) {
      if (!c.addr) continue;
      try {
        const deps = await c.fn();
        for (const d of deps) {
          let unitUsd = livePrices[d.symbol];
          if (!unitUsd) {
            const p = await fetchServerLivePrices([{ symbol: d.symbol }]);
            unitUsd = p[d.symbol] ?? (["USDT", "USDC", "FDUSD"].includes(d.symbol) ? 1 : 0);
          }
          const res = await recordVerifiedDeposit({
            txHash: d.txHash,
            networkId: c.net,
            depositAddress: c.addr,
            fromAddress: d.fromAddress,
            symbol: d.symbol,
            amount: d.amount,
            usdValue: Number((d.amount * unitUsd).toFixed(4)),
            confirmations: d.confirmations,
            xrpTag: c.net === "xrp" ? u.xrp_tag : undefined,
          });
          if (res.credited) creditedCount++;
        }
      } catch {
        // Non-EVM public RPC error should not halt other chains
      }
    }
  }

  return { scannedUsers: usersRes.rows.length, creditedCount };
}

export async function autoSweepPendingDeposits(): Promise<{
  sweptCount: number;
  skippedReason?: string;
}> {
  if (!isTurnkeyHotSignerReady()) {
    return {
      sweptCount: 0,
      skippedReason: "Turnkey MPC credentials / TURNKEY_HOT_WALLET_ADDRESS not configured yet.",
    };
  }
  await ensureSchema();
  const pool = getPool();
  const pendingRes = await pool.query<{
    id: number;
    network_id: string;
    symbol: string;
    amount: string;
    deposit_address: string;
    sweep_status: string;
  }>(
    `SELECT id, network_id, symbol, amount, deposit_address, sweep_status
     FROM deposits
     WHERE sweep_status LIKE 'pending_%'
       AND network_id IN ('bep20','erc20','base','arbitrum','polygon','sol','trc20','btc','xrp')
     ORDER BY created_at ASC
     LIMIT 15`
  );

  let sweptCount = 0;
  let lastError: string | undefined;
  const coldSafe = getColdVaultSafeAddress();
  const hotVault = process.env.TURNKEY_HOT_WALLET_ADDRESS!.trim();
  const nonEvmVaults = await getNonEvmHotVaultAddresses().catch(() => ({} as Awaited<ReturnType<typeof getNonEvmHotVaultAddresses>>));

  for (const dep of pendingRes.rows) {
    const isEvmDep = ["bep20", "erc20", "base", "arbitrum", "polygon"].includes(dep.network_id);

    if (!isEvmDep) {
      try {
        let txHash = "";
        let destAddr = "";
        let gasNative = 0;

        if (dep.network_id === "sol" && nonEvmVaults.sol) {
          destAddr = nonEvmVaults.sol;
          const isNative = dep.symbol.toUpperCase() === "SOL";
          if (!isNative) {
            const boxSol = await getSolanaTokenBalance({
              address: dep.deposit_address,
              symbol: "SOL",
            });
            if (boxSol.balance < 0.0025) {
              await executeTurnkeySolanaTransfer({
                fromAddress: nonEvmVaults.sol,
                toAddress: dep.deposit_address,
                symbol: "SOL",
                amount: 0.0025,
              });
            }
          }
          const out = await executeTurnkeySolanaTransfer({
            fromAddress: dep.deposit_address,
            toAddress: destAddr,
            symbol: dep.symbol,
            amount: Number(dep.amount),
            sweepMaxNative: isNative,
          });
          txHash = out.txHash;
          gasNative = out.gasPaidNative;
        } else if (dep.network_id === "trc20" && nonEvmVaults.tron) {
          destAddr = nonEvmVaults.tron;
          const isNative = dep.symbol.toUpperCase() === "TRX";
          if (!isNative) {
            const boxTrx = await getTronTokenBalance({
              address: dep.deposit_address,
              symbol: "TRX",
            });
            if (boxTrx.balance < 18) {
              await executeTurnkeyTronTransfer({
                fromAddress: nonEvmVaults.tron,
                toAddress: dep.deposit_address,
                symbol: "TRX",
                amount: 22,
              });
            }
          }
          const out = await executeTurnkeyTronTransfer({
            fromAddress: dep.deposit_address,
            toAddress: destAddr,
            symbol: dep.symbol,
            amount: Number(dep.amount),
            sweepMaxNative: isNative,
          });
          txHash = out.txHash;
          gasNative = out.gasPaidNative;
        } else if (dep.network_id === "btc" && nonEvmVaults.btc) {
          destAddr = nonEvmVaults.btc;
          const out = await executeTurnkeyBtcTransfer({
            fromAddress: dep.deposit_address,
            toAddress: destAddr,
            amount: Number(dep.amount),
            sweepAll: true,
          });
          txHash = out.txHash;
          gasNative = out.gasPaidNative;
        } else if (dep.network_id === "xrp" && nonEvmVaults.xrp) {
          destAddr = nonEvmVaults.xrp;
          if (dep.deposit_address !== destAddr) {
            const spendable = await getXrpSpendableBalance(dep.deposit_address);
            if (spendable > 0.2) {
              const out = await executeTurnkeyXrpTransfer({
                fromAddress: dep.deposit_address,
                toAddress: destAddr,
                amount: Number(spendable.toFixed(6)),
              });
              txHash = out.txHash;
              gasNative = out.gasPaidNative;
            }
          }
        }

        if (txHash && destAddr) {
          await pool.query(
            `UPDATE deposits
             SET sweep_status = 'swept_to_hot', sweep_tx_hash = $1, custody_destination = $2
             WHERE id = $3`,
            [txHash, destAddr, dep.id]
          );
          await pool.query(
            `INSERT INTO custody_gas_logs (action_type, network_id, tx_hash, gas_paid_native, gas_paid_usd, reference_id)
             VALUES ('deposit_sweep', $1, $2, $3, 0, $4)`,
            [dep.network_id, txHash, gasNative, `dep_${dep.id}`]
          );
          sweptCount++;
        }
      } catch (err) {
        lastError = err instanceof Error ? err.message : "Non-EVM sweep skipped";
      }
      continue;
    }

    const dest =
      dep.sweep_status === "pending_cold_safe_sweep" && coldSafe
        ? coldSafe
        : (hotVault as `0x${string}`);
    const nextStatus =
      coldSafe && dest.toLowerCase() === coldSafe.toLowerCase()
        ? "swept_to_cold_safe"
        : "swept_to_hot";

    try {
      const runtime = getEvmRuntimeConfig(dep.network_id);
      const nativePrices = await fetchServerLivePrices([{ symbol: runtime.nativeSymbol }]);
      const nativePriceUsd = nativePrices[runtime.nativeSymbol] ?? 0;
      const isNative = dep.symbol.toUpperCase() === runtime.nativeSymbol;

      if (!isNative) {
        const drip = await ensureNativeGasForErc20Transfer({
          depositAddress: dep.deposit_address as `0x${string}`,
          networkId: dep.network_id,
          hotAddress: hotVault as `0x${string}`,
          nativePriceUsd,
        });
        if (drip.dripped && drip.txHash) {
          await pool.query(
            `INSERT INTO custody_gas_logs (action_type, network_id, tx_hash, gas_paid_native, gas_paid_usd, reference_id)
             VALUES ('sweep_gas_drip', $1, $2, $3, $4, $5)`,
            [dep.network_id, drip.txHash, drip.gasPaidNative, drip.gasPaidUsd, `dep_${dep.id}_gas`]
          );
        }
      }

      const txOut = await executeTurnkeyEvmTransfer({
        fromAddress: dep.deposit_address as `0x${string}`,
        toAddress: dest,
        networkId: dep.network_id,
        symbol: dep.symbol,
        amount: Number(dep.amount),
        nativePriceUsd,
        sweepMaxNative: isNative,
      });

      await pool.query(
        `UPDATE deposits
         SET sweep_status = $1, sweep_tx_hash = $2, sweep_gas_paid_usd = $3, custody_destination = $4
         WHERE id = $5`,
        [nextStatus, txOut.txHash, txOut.gasPaidUsd, dest, dep.id]
      );
      await pool.query(
        `INSERT INTO custody_gas_logs (action_type, network_id, tx_hash, gas_paid_native, gas_paid_usd, reference_id)
         VALUES ('deposit_sweep', $1, $2, $3, $4, $5)`,
        [dep.network_id, txOut.txHash, txOut.gasPaidNative, txOut.gasPaidUsd, `dep_${dep.id}`]
      );
      sweptCount++;
    } catch (err) {
      lastError = err instanceof Error ? err.message : "Sweep transaction failed";
    }
  }

  return {
    sweptCount,
    skippedReason: sweptCount === 0 && lastError ? lastError : undefined,
  };
}

/**
 * Watermark Overflow Rebalancer: inspects Hot MPC per chain vs live USD prices.
 * When any chain exceeds HOT_HIGH_WATERMARK_USD, sweeps excess down to HOT_TARGET_FLOAT_USD
 * into COLD_VAULT_SAFE_ADDRESS (sweeping stablecoins USDT/USDC first, leaving native gas reserve).
 */
export async function rebalanceHotToColdSafe(): Promise<{
  sweptCount: number;
  totalSweptUsd: number;
  skippedReason?: string;
  transfers: Array<{ networkId: string; symbol: string; amount: number; usd: number; txHash: string }>;
}> {
  if (!isTurnkeyHotSignerReady()) {
    return {
      sweptCount: 0,
      totalSweptUsd: 0,
      skippedReason: "Turnkey Hot MPC signer is not configured.",
      transfers: [],
    };
  }
  const coldSafe = getColdVaultSafeAddress();
  if (!coldSafe) {
    return {
      sweptCount: 0,
      totalSweptUsd: 0,
      skippedReason: "COLD_VAULT_SAFE_ADDRESS is not configured.",
      transfers: [],
    };
  }

  await ensureSchema();
  const pool = getPool();
  const hotVault = process.env.TURNKEY_HOT_WALLET_ADDRESS!.trim() as `0x${string}`;
  const snapshots = await getAllActiveEvmSnapshots(hotVault);
  const syms = new Set<string>(["USDT", "USDC", "ETH", "BNB", "POL"]);
  for (const snap of Object.values(snapshots)) {
    for (const s of Object.keys(snap)) syms.add(s);
  }
  const prices = await fetchServerLivePrices(Array.from(syms).map((symbol) => ({ symbol })));

  const transfers: Array<{ networkId: string; symbol: string; amount: number; usd: number; txHash: string }> = [];

  for (const [networkId, snap] of Object.entries(snapshots)) {
    let chainUsd = 0;
    for (const [sym, bal] of Object.entries(snap)) {
      const px = prices[sym] ?? (["USDT", "USDC"].includes(sym) ? 1 : 0);
      chainUsd += bal * px;
    }
    if (chainUsd <= HOT_HIGH_WATERMARK_USD) continue;

    let excessUsd = chainUsd - HOT_TARGET_FLOAT_USD;
    const rt = getEvmRuntimeConfig(networkId);
    // Sweep stablecoins first; keep native gas reserve untouched
    for (const stable of ["USDT", "USDC"] as const) {
      if (excessUsd < 50) break;
      const avail = snap[stable] ?? 0;
      if (avail < 50) continue;
      const sweepAmt = Number(Math.min(avail, excessUsd).toFixed(4));
      try {
        const txOut = await executeTurnkeyEvmTransfer({
          fromAddress: hotVault,
          toAddress: coldSafe,
          networkId,
          symbol: stable,
          amount: sweepAmt,
          nativePriceUsd: prices[rt.nativeSymbol] ?? 0,
        });
        await pool.query(
          `INSERT INTO custody_gas_logs (action_type, network_id, tx_hash, gas_paid_native, gas_paid_usd, reference_id)
           VALUES ('hot_to_cold_rebalance', $1, $2, $3, $4, $5)`,
          [networkId, txOut.txHash, txOut.gasPaidNative, txOut.gasPaidUsd, `overflow_${stable}`]
        );
        transfers.push({
          networkId,
          symbol: stable,
          amount: sweepAmt,
          usd: sweepAmt,
          txHash: txOut.txHash,
        });
        excessUsd -= sweepAmt;
      } catch {
        // Continue cleanly
      }
    }
  }

  const totalSweptUsd = Number(transfers.reduce((a, b) => a + b.usd, 0).toFixed(2));
  return {
    sweptCount: transfers.length,
    totalSweptUsd,
    transfers,
  };
}

export async function syncAllUserAddressesToAlchemy(): Promise<{
  ok: boolean;
  addedCount: number;
  error?: string;
}> {
  await ensureSchema();
  const pool = getPool();
  const usersRes = await pool.query<{ evm_address: string }>(`SELECT evm_address FROM users`);
  return registerAddressesWithAlchemy(usersRes.rows.map((u) => u.evm_address));
}

export async function sweepTreasuryProfit(params: {
  symbol: string;
  networkId?: string;
}): Promise<{ txHash: string; amount: number; symbol: string; destination: string }> {
  const profitWallet = getOwnerProfitWallet();
  if (!profitWallet) {
    throw new Error(
      "OWNER_PROFIT_WALLET_ADDRESS is not set in .env.local. Add your personal 0x Profit Wallet first."
    );
  }
  if (!isTurnkeyHotSignerReady()) {
    throw new Error("Turnkey Hot MPC signer is not configured.");
  }

  await ensureSchema();
  const pool = getPool();
  const sym = params.symbol.trim().toUpperCase();
  const networkId = params.networkId?.trim().toLowerCase() || "erc20";

  const balRes = await pool.query<{ balance: string }>(
    `SELECT balance FROM spot_balances WHERE uid = $1 AND symbol = $2`,
    [FEE_TREASURY_UID, sym]
  );
  const amount = Number(Number(balRes.rows[0]?.balance ?? "0").toFixed(8));
  if (amount <= 0) {
    throw new Error(`No ${sym} profit available inside BITRATE_TREASURY.`);
  }

  const hotAddress = process.env.TURNKEY_HOT_WALLET_ADDRESS!.trim() as `0x${string}`;
  const runtime = getEvmRuntimeConfig(networkId);
  const prices = await fetchServerLivePrices([
    { symbol: runtime.nativeSymbol },
    { symbol: sym },
    { symbol: "USDT" },
    { symbol: "USDC" },
  ]);

  let onChain = await getEvmHotWalletTokenBalance({
    networkId,
    symbol: sym,
    address: hotAddress,
  });

  if (onChain.tokenMapped && onChain.balance < amount) {
    const rebal = await rebalanceHotWalletWithZeroX({
      networkId,
      targetSymbol: sym,
      neededAmount: amount,
      targetPriceUsd: prices[sym] ?? (["USDT", "USDC"].includes(sym) ? 1 : 0),
      pricesBySymbol: prices,
      hotAddress,
    });
    if (rebal.rebalanced && rebal.txHash) {
      await pool.query(
        `INSERT INTO custody_gas_logs (action_type, network_id, tx_hash, gas_paid_native, gas_paid_usd, reference_id)
         VALUES ('dex_rebalance', $1, $2, $3, $4, $5)`,
        [
          networkId,
          rebal.txHash,
          rebal.gasPaidNative ?? 0,
          rebal.gasPaidUsd ?? 0,
          `profit_${sym}`,
        ]
      );
      onChain = await getEvmHotWalletTokenBalance({
        networkId,
        symbol: sym,
        address: hotAddress,
      });
    }
  }

  if (!onChain.tokenMapped || onChain.balance < amount) {
    throw new Error(
      `Hot MPC on ${runtime.chain.name} holds ${onChain.balance.toFixed(6)} ${sym} (needs ${amount} ${sym}). Switch to Mainnet with ZEROX_API_KEY for auto-rebalance or sweep native ${runtime.nativeSymbol}.`
    );
  }

  const txOut = await executeTurnkeyEvmTransfer({
    fromAddress: hotAddress,
    toAddress: profitWallet,
    networkId,
    symbol: sym,
    amount,
    nativePriceUsd: prices[runtime.nativeSymbol] ?? 0,
  });

  const sweepRef = `profit_${Date.now().toString(36)}_${sym}`;
  await withTransaction(async (client) => {
    await applyBalanceDelta(client, {
      uid: FEE_TREASURY_UID,
      symbol: sym,
      delta: -amount,
      entryType: "TREASURY_PROFIT_SWEEP",
      referenceId: sweepRef,
      note: `Swept ${amount} ${sym} profit to ${profitWallet}`,
    });
    await client.query(
      `INSERT INTO custody_gas_logs (action_type, network_id, tx_hash, gas_paid_native, gas_paid_usd, reference_id)
       VALUES ('profit_sweep', $1, $2, $3, $4, $5)`,
      [networkId, txOut.txHash, txOut.gasPaidNative, txOut.gasPaidUsd, sweepRef]
    );
  });

  return {
    txHash: txOut.txHash,
    amount,
    symbol: sym,
    destination: profitWallet,
  };
}

export async function getAdminTreasurySummary() {
  await ensureSchema();
  const pool = getPool();
  const [
    treasuryBal,
    userLiabilities,
    statsRes,
    depositsRes,
    withdrawalsRes,
    tradesRes,
    gasLogsRes,
    hedgesRes,
  ] = await Promise.all([
    pool.query<{ symbol: string; balance: string }>(
      `SELECT symbol, balance FROM spot_balances WHERE uid = $1`,
      [FEE_TREASURY_UID]
    ),
    pool.query<{ symbol: string; total_balance: string }>(
      `SELECT symbol, SUM(balance) AS total_balance FROM spot_balances WHERE uid <> $1 GROUP BY symbol`,
      [FEE_TREASURY_UID]
    ),
    pool.query<{
      users_count: string;
      trades_count: string;
      open_limits: string;
      filled_limits: string;
      pending_sweeps: string;
      pending_withdrawals: string;
      total_fee_usd: string;
      total_wd_fee_usd: string;
      total_gas_paid_usd: string;
    }>(
      `SELECT
         (SELECT COUNT(*) FROM users) AS users_count,
         (SELECT COUNT(*) FROM trades) AS trades_count,
         (SELECT COUNT(*) FROM limit_orders WHERE status = 'open') AS open_limits,
         (SELECT COUNT(*) FROM limit_orders WHERE status = 'filled') AS filled_limits,
         (SELECT COUNT(*) FROM deposits WHERE sweep_status LIKE 'pending_%') AS pending_sweeps,
         (SELECT COUNT(*) FROM withdrawals WHERE status = 'pending_mpc') AS pending_withdrawals,
         COALESCE((SELECT SUM(fee_usd) FROM trades), 0) AS total_fee_usd,
         COALESCE((SELECT SUM(fee_usd) FROM withdrawals WHERE status <> 'failed'), 0) AS total_wd_fee_usd,
         COALESCE((SELECT SUM(gas_paid_usd) FROM custody_gas_logs), 0) AS total_gas_paid_usd`
    ),
    pool.query<{
      id: number;
      uid: string;
      tx_hash: string;
      network_id: string;
      symbol: string;
      amount: string;
      usd_value: string;
      sweep_status: string;
      sweep_tx_hash: string | null;
      sweep_gas_paid_usd: string;
      created_at: Date;
    }>(`SELECT * FROM deposits ORDER BY created_at DESC LIMIT 15`),
    pool.query<{
      id: string;
      uid: string;
      symbol: string;
      network_id: string;
      to_address: string;
      amount: string;
      fee_amount: string;
      fee_usd: string;
      gas_paid_usd: string;
      custody_tier: string;
      tx_hash: string | null;
      status: string;
      created_at: Date;
    }>(`SELECT * FROM withdrawals ORDER BY created_at DESC LIMIT 15`),
    pool.query<{
      id: string;
      uid: string;
      side: string;
      sell_symbol: string;
      sell_amount: string;
      buy_symbol: string;
      buy_amount: string;
      price_usd: string;
      fee_usd: string;
      chain_name: string;
      created_at: Date;
    }>(`SELECT * FROM trades ORDER BY created_at DESC LIMIT 15`),
    pool.query<{
      id: number;
      action_type: string;
      network_id: string;
      tx_hash: string | null;
      gas_paid_native: string;
      gas_paid_usd: string;
      reference_id: string;
      created_at: Date;
    }>(`SELECT * FROM custody_gas_logs ORDER BY created_at DESC LIMIT 15`),
    pool.query<{
      id: string;
      asset_symbol: string;
      network_id: string;
      direction: string;
      notional_usd: string;
      sold_symbol: string;
      sold_amount: string;
      bought_symbol: string;
      bought_amount: string;
      tx_hash: string | null;
      gas_paid_usd: string;
      created_at: Date;
    }>(`SELECT * FROM hedge_executions ORDER BY created_at DESC LIMIT 15`),
  ]);

  const row = statsRes.rows[0];
  const wdFeeUsd = Number(row?.total_wd_fee_usd ?? "0");
  const totalGasUsd = Number(row?.total_gas_paid_usd ?? "0");
  const coldSafeTarget = getColdVaultSafeAddress();
  const ownerProfitWallet = getOwnerProfitWallet();
  const exposureReport = await computeExposureReport().catch(() => ({
    exposures: [] as Awaited<ReturnType<typeof computeExposureReport>>["exposures"],
    hotByChain: {} as Record<string, Record<string, number>>,
    coldByChain: {} as Record<string, Record<string, number>>,
    prices: {} as Record<string, number>,
  }));
  const hotOnChainBalances = exposureReport.hotByChain.erc20 ?? {};

  return {
    coldSafeTarget,
    ownerProfitWallet,
    hotOnChainBalances,
    hotByChain: exposureReport.hotByChain,
    coldByChain: exposureReport.coldByChain,
    exposures: exposureReport.exposures,
    watermarks: {
      lowUsd: HOT_LOW_WATERMARK_USD,
      targetUsd: HOT_TARGET_FLOAT_USD,
      highUsd: HOT_HIGH_WATERMARK_USD,
      directColdUsd: DIRECT_COLD_SWEEP_THRESHOLD_USD,
      autoWithdrawMaxUsd: HOT_MPC_AUTO_LIMIT_USD,
    },
    custodyStatus: {
      chainMode: getChainMode(),
      turnkeyConfigured: isTurnkeyConfigured(),
      turnkeyHotSignerReady: isTurnkeyHotSignerReady(),
      hotWalletAddress: process.env.TURNKEY_HOT_WALLET_ADDRESS?.trim() || null,
      alchemyWebhookConfigured: Boolean(process.env.ALCHEMY_WEBHOOK_SIGNING_KEY?.trim()),
      alchemyAutoWatchConfigured: isAlchemyAutoWatchConfigured(),
      coldSafeConfigured: Boolean(coldSafeTarget),
      ownerProfitConfigured: Boolean(ownerProfitWallet),
      zeroxConfigured: Boolean(process.env.ZEROX_API_KEY?.trim()),
    },
    treasuryBalances: Object.fromEntries(treasuryBal.rows.map((r) => [r.symbol, Number(r.balance)])),
    userLiabilities: Object.fromEntries(
      userLiabilities.rows.map((r) => [r.symbol, Number(r.total_balance)])
    ),
    metrics: {
      totalUsers: Number(row?.users_count ?? "0"),
      totalTrades: Number(row?.trades_count ?? "0"),
      openLimitOrders: Number(row?.open_limits ?? "0"),
      filledLimitOrders: Number(row?.filled_limits ?? "0"),
      pendingDepositsSweepCount: Number(row?.pending_sweeps ?? "0"),
      pendingWithdrawalsCount: Number(row?.pending_withdrawals ?? "0"),
      cumulativeSpotFeesUsd: Number(row?.total_fee_usd ?? "0"),
      cumulativeWithdrawFeesUsd: wdFeeUsd,
      totalGasPaidUsd: totalGasUsd,
      netGasMarginUsd: Number((wdFeeUsd - totalGasUsd).toFixed(6)),
    },
    recentDeposits: depositsRes.rows.map((d) => ({
      id: d.id,
      uid: d.uid,
      txHash: d.tx_hash,
      networkId: d.network_id,
      symbol: d.symbol,
      amount: Number(d.amount),
      usdValue: Number(d.usd_value),
      sweepStatus: d.sweep_status,
      sweepTxHash: d.sweep_tx_hash,
      sweepGasPaidUsd: Number(d.sweep_gas_paid_usd ?? "0"),
      createdAt: new Date(d.created_at).getTime(),
    })),
    recentWithdrawals: withdrawalsRes.rows.map((w) => ({
      id: w.id,
      uid: w.uid,
      symbol: w.symbol,
      networkId: w.network_id,
      toAddress: w.to_address,
      amount: Number(w.amount),
      feeAmount: Number(w.fee_amount),
      feeUsd: Number(w.fee_usd),
      gasPaidUsd: Number(w.gas_paid_usd ?? "0"),
      custodyTier: w.custody_tier,
      txHash: w.tx_hash,
      status: w.status,
      createdAt: new Date(w.created_at).getTime(),
    })),
    recentTrades: tradesRes.rows.map((t) => ({
      id: t.id,
      uid: t.uid,
      side: t.side,
      sellSymbol: t.sell_symbol,
      sellAmount: Number(t.sell_amount),
      buySymbol: t.buy_symbol,
      buyAmount: Number(t.buy_amount),
      priceUsd: Number(t.price_usd),
      feeUsd: Number(t.fee_usd),
      chainName: t.chain_name,
      createdAt: new Date(t.created_at).getTime(),
    })),
    recentGasLogs: gasLogsRes.rows.map((g) => ({
      id: g.id,
      actionType: g.action_type,
      networkId: g.network_id,
      txHash: g.tx_hash,
      gasPaidNative: Number(g.gas_paid_native),
      gasPaidUsd: Number(g.gas_paid_usd),
      referenceId: g.reference_id,
      createdAt: new Date(g.created_at).getTime(),
    })),
    recentHedgeExecutions: hedgesRes.rows.map((h) => ({
      id: h.id,
      assetSymbol: h.asset_symbol,
      networkId: h.network_id,
      direction: h.direction,
      notionalUsd: Number(h.notional_usd),
      soldSymbol: h.sold_symbol,
      soldAmount: Number(h.sold_amount),
      boughtSymbol: h.bought_symbol,
      boughtAmount: Number(h.bought_amount),
      txHash: h.tx_hash,
      gasPaidUsd: Number(h.gas_paid_usd ?? "0"),
      createdAt: new Date(h.created_at).getTime(),
    })),
  };
}
