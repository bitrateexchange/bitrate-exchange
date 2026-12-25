import { HEDGE_BATCH_THRESHOLD_USD } from "@/lib/fees";
import { bridgeToChainForWithdrawal } from "./bridge";
import { ensureSchema, getPool } from "./db";
import { resolveEvmTokenContract } from "./evm-tokens";
import { fetchServerLivePrices } from "./prices";
import {
  getAllActiveEvmSnapshots,
  getChainMode,
  getColdVaultSafeAddress,
  getEvmHotWalletTokenBalance,
  getEvmRuntimeConfig,
  isTurnkeyHotSignerReady,
  rebalanceHotWalletWithZeroX,
} from "./turnkey";

const FEE_TREASURY_UID = "BITRATE_TREASURY";
const STABLE_SYMBOLS = new Set(["USDT", "USDC", "DAI", "FDUSD"]);
const LOW_GAS_CHAIN_ORDER = ["base", "arbitrum", "bep20", "polygon", "erc20"] as const;
const HOT_GAS_LOW_USD = Number(process.env.HOT_GAS_LOW_USD || "2");
const HOT_GAS_REFILL_USD = Number(process.env.HOT_GAS_REFILL_USD || "5");
const HOT_GAS_MIN_STABLE_USD = Math.max(6, HOT_GAS_REFILL_USD + 1);

export interface AssetExposureRow {
  symbol: string;
  userOwed: number;
  hotHeld: number;
  coldHeld: number;
  totalCustody: number;
  unhedgedDelta: number;
  unhedgedDeltaUsd: number;
  priceUsd: number;
}

export async function computeExposureReport(): Promise<{
  exposures: AssetExposureRow[];
  hotByChain: Record<string, Record<string, number>>;
  coldByChain: Record<string, Record<string, number>>;
  prices: Record<string, number>;
}> {
  await ensureSchema();
  const pool = getPool();
  const liabRes = await pool.query<{ symbol: string; total_balance: string }>(
    `SELECT symbol, COALESCE(SUM(balance + locked), 0) AS total_balance
     FROM spot_balances
     WHERE uid <> $1 AND symbol <> 'BRT' AND (balance + locked) > 0
     GROUP BY symbol`,
    [FEE_TREASURY_UID]
  );

  const hotAddress = process.env.TURNKEY_HOT_WALLET_ADDRESS?.trim() as `0x${string}` | undefined;
  const coldSafe = getColdVaultSafeAddress();

  const emptySnaps: Record<string, Record<string, number>> = {};
  const [hotByChain, coldByChain] = await Promise.all([
    hotAddress && hotAddress.startsWith("0x")
      ? getAllActiveEvmSnapshots(hotAddress)
      : Promise.resolve(emptySnaps),
    coldSafe ? getAllActiveEvmSnapshots(coldSafe) : Promise.resolve(emptySnaps),
  ]);

  const userOwed: Record<string, number> = {};
  for (const r of liabRes.rows) {
    userOwed[r.symbol.toUpperCase()] = Number(r.total_balance);
  }

  const hotHeld: Record<string, number> = {};
  for (const snap of Object.values(hotByChain)) {
    for (const [sym, bal] of Object.entries(snap)) {
      hotHeld[sym] = (hotHeld[sym] ?? 0) + bal;
    }
  }

  // Also check any dynamic long-tail EVM tokens held by users so unhedged random altcoins get measured
  if (hotAddress && hotAddress.startsWith("0x")) {
    const extraSyms = Object.keys(userOwed).filter(
      (s) => !STABLE_SYMBOLS.has(s) && !(s in hotHeld)
    );
    await Promise.all(
      extraSyms.slice(0, 8).map(async (sym) => {
        for (const net of LOW_GAS_CHAIN_ORDER) {
          const check = await getEvmHotWalletTokenBalance({
            networkId: net,
            symbol: sym,
            address: hotAddress,
          }).catch(() => null);
          if (check?.tokenMapped) {
            hotByChain[net] = { ...(hotByChain[net] ?? {}), [sym]: check.balance };
            hotHeld[sym] = (hotHeld[sym] ?? 0) + check.balance;
          }
        }
      })
    );
  }

  const coldHeld: Record<string, number> = {};
  for (const snap of Object.values(coldByChain)) {
    for (const [sym, bal] of Object.entries(snap)) {
      coldHeld[sym] = (coldHeld[sym] ?? 0) + bal;
    }
  }

  const allSyms = Array.from(
    new Set([...Object.keys(userOwed), ...Object.keys(hotHeld), ...Object.keys(coldHeld)])
  );
  const prices = await fetchServerLivePrices(allSyms.map((symbol) => ({ symbol })));

  const exposures: AssetExposureRow[] = allSyms
    .map((symbol) => {
      const owed = userOwed[symbol] ?? 0;
      const hot = hotHeld[symbol] ?? 0;
      const cold = coldHeld[symbol] ?? 0;
      const custody = hot + cold;
      const delta = Number((owed - custody).toFixed(8));
      const priceUsd = prices[symbol] ?? (STABLE_SYMBOLS.has(symbol) ? 1 : 0);
      return {
        symbol,
        userOwed: owed,
        hotHeld: hot,
        coldHeld: cold,
        totalCustody: custody,
        unhedgedDelta: delta,
        unhedgedDeltaUsd: Number((delta * priceUsd).toFixed(2)),
        priceUsd,
      };
    })
    .sort((a, b) => Math.abs(b.unhedgedDeltaUsd) - Math.abs(a.unhedgedDeltaUsd));

  return { exposures, hotByChain, coldByChain, prices };
}

/**
 * Delta-Neutral Auto-Hedger: checks user liabilities vs exchange custody across all chains.
 * When net unhedged exposure for any volatile asset reaches >= HEDGE_BATCH_THRESHOLD_USD ($100),
 * executes 0x swaps directly on whichever L2 chains already hold the surplus stablecoins/asset
 * (zero cross-chain bridge fee during trading!).
 */
export async function runAutoHedger(): Promise<{
  hedgedCount: number;
  totalHedgedUsd: number;
  skippedReason?: string;
  executions: Array<{
    id: string;
    assetSymbol: string;
    networkId: string;
    direction: "BUY_HEDGE" | "SELL_HEDGE";
    notionalUsd: number;
    txHash: string;
  }>;
}> {
  if (getChainMode() !== "mainnet") {
    return {
      hedgedCount: 0,
      totalHedgedUsd: 0,
      skippedReason: "Auto-Hedger swaps live DEX pools in Mainnet mode only.",
      executions: [],
    };
  }
  if (!isTurnkeyHotSignerReady()) {
    return {
      hedgedCount: 0,
      totalHedgedUsd: 0,
      skippedReason: "Turnkey Hot MPC signer is not configured.",
      executions: [],
    };
  }
  if (!process.env.ZEROX_API_KEY?.trim()) {
    return {
      hedgedCount: 0,
      totalHedgedUsd: 0,
      skippedReason: "ZEROX_API_KEY is not configured.",
      executions: [],
    };
  }

  const hotAddress = process.env.TURNKEY_HOT_WALLET_ADDRESS!.trim() as `0x${string}`;
  await ensureSchema();
  const pool = getPool();
  const lockClient = await pool.connect();
  const lockRes = await lockClient.query<{ locked: boolean }>(
    `SELECT pg_try_advisory_lock(998877) AS locked`
  );
  if (!lockRes.rows[0]?.locked) {
    lockClient.release();
    return {
      hedgedCount: 0,
      totalHedgedUsd: 0,
      skippedReason: "Another hedge run is currently in progress.",
      executions: [],
    };
  }

  try {
    const { exposures, hotByChain, prices } = await computeExposureReport();

    const executions: Array<{
      id: string;
      assetSymbol: string;
      networkId: string;
      direction: "BUY_HEDGE" | "SELL_HEDGE";
      notionalUsd: number;
      txHash: string;
    }> = [];

    // Auto-Gas Refill: before native gas (BNB/ETH/POL) hits $0 on L2s/BSC, swap a tiny slice
    // of surplus local USDT/USDC -> native gas via 0x so Hot MPC stays self-sustaining.
    for (const networkId of ["base", "arbitrum", "bep20", "polygon"] as const) {
      const rt = getEvmRuntimeConfig(networkId);
      const nativePrice = prices[rt.nativeSymbol] ?? 0;
      if (nativePrice <= 0) continue;
      const chainBalances = hotByChain[networkId] ?? {};
      const nativeBal = chainBalances[rt.nativeSymbol] ?? 0;
      const nativeUsd = nativeBal * nativePrice;
      if (!(nativeUsd > 0.05 && nativeUsd < HOT_GAS_LOW_USD)) continue;

      const stableUsd =
        (chainBalances.USDT ?? 0) * (prices.USDT ?? 1) +
        (chainBalances.USDC ?? 0) * (prices.USDC ?? 1);
      if (stableUsd < HOT_GAS_MIN_STABLE_USD) continue;

      try {
        const targetAmount = nativeBal + HOT_GAS_REFILL_USD / nativePrice;
        const refill = await rebalanceHotWalletWithZeroX({
          networkId,
          targetSymbol: rt.nativeSymbol,
          neededAmount: targetAmount,
          targetPriceUsd: nativePrice,
          pricesBySymbol: prices,
          hotAddress,
        });
        if (refill.rebalanced && refill.txHash) {
          await pool.query(
            `INSERT INTO custody_gas_logs (action_type, network_id, tx_hash, gas_paid_native, gas_paid_usd, reference_id)
             VALUES ('gas_refill', $1, $2, $3, $4, $5)`,
            [
              networkId,
              refill.txHash,
              refill.gasPaidNative ?? 0,
              refill.gasPaidUsd ?? 0,
              `auto_gas_refill_${refill.soldSymbol}_to_${rt.nativeSymbol}`,
            ]
          );
          if (chainBalances[refill.soldSymbol ?? "USDT"]) {
            chainBalances[refill.soldSymbol ?? "USDT"] = Math.max(
              0,
              chainBalances[refill.soldSymbol ?? "USDT"] - (refill.soldAmount ?? 0)
            );
          }
        }
      } catch {
        // Non-fatal: continue hedging even if gas refill quote/tx skips this cycle
      }
    }

  for (const row of exposures) {
    if (STABLE_SYMBOLS.has(row.symbol)) continue;
    if (row.priceUsd <= 0 || Math.abs(row.unhedgedDeltaUsd) < HEDGE_BATCH_THRESHOLD_USD) continue;

    // Positive delta => users owe/hold more of `row.symbol` than custody holds => buy asset using local chain stables
    if (row.unhedgedDeltaUsd >= HEDGE_BATCH_THRESHOLD_USD) {
      let remainingTokens = row.unhedgedDelta;

      for (const networkId of LOW_GAS_CHAIN_ORDER) {
        if (remainingTokens * row.priceUsd < 5) break;
        const rt = getEvmRuntimeConfig(networkId);
        const mappedToken =
          row.symbol === rt.nativeSymbol
            ? true
            : Boolean(rt.tokenContracts[row.symbol]) ||
              Boolean(await resolveEvmTokenContract(networkId, row.symbol));
        if (!mappedToken) continue;

        const snap = hotByChain[networkId] ?? {};
        const localStableUsd = (snap.USDT ?? 0) + (snap.USDC ?? 0);
        if (localStableUsd < 5) continue;

        const maxBuyUsd = Math.min(remainingTokens * row.priceUsd, localStableUsd * 0.92);
        const neededTokens = maxBuyUsd / row.priceUsd;
        if (maxBuyUsd < 5) continue;

        try {
          const out = await rebalanceHotWalletWithZeroX({
            networkId,
            targetSymbol: row.symbol,
            neededAmount: neededTokens,
            targetPriceUsd: row.priceUsd,
            pricesBySymbol: prices,
            hotAddress,
          });
          if (out.rebalanced && out.txHash) {
            const hedgeId = `hdg_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
            const boughtAmt = out.boughtAmount ?? neededTokens;
            await pool.query(
              `INSERT INTO hedge_executions (
                 id, asset_symbol, chain_id, network_id, direction, notional_usd,
                 sold_symbol, sold_amount, bought_symbol, bought_amount, tx_hash, gas_paid_usd, status
               ) VALUES ($1, $2, $3, $4, 'BUY_HEDGE', $5, $6, $7, $8, $9, $10, $11, 'confirmed')`,
              [
                hedgeId,
                row.symbol,
                rt.chain.id,
                networkId,
                Number(maxBuyUsd.toFixed(4)),
                out.soldSymbol ?? "USDT",
                out.soldAmount ?? maxBuyUsd,
                row.symbol,
                boughtAmt,
                out.txHash,
                out.gasPaidUsd ?? 0,
              ]
            );
            await pool.query(
              `INSERT INTO custody_gas_logs (action_type, network_id, tx_hash, gas_paid_native, gas_paid_usd, reference_id)
               VALUES ('auto_hedge', $1, $2, $3, $4, $5)`,
              [networkId, out.txHash, out.gasPaidNative ?? 0, out.gasPaidUsd ?? 0, hedgeId]
            );
            executions.push({
              id: hedgeId,
              assetSymbol: row.symbol,
              networkId,
              direction: "BUY_HEDGE",
              notionalUsd: Number(maxBuyUsd.toFixed(2)),
              txHash: out.txHash,
            });
            remainingTokens -= boughtAmt;
          }
        } catch {
          // Continue scanning remaining chains cleanly
        }
      }

      // 2-step cross-chain hedge fallback: if no chain where `row.symbol` lives has local stables
      // (e.g. user deposited USDT on BNB and bought ERC-20-only ENS), bridge stables from a surplus
      // hub chain to the target chain and then execute the 0x swap immediately upon arrival.
      if (remainingTokens * row.priceUsd >= 5) {
        const neededUsd = Number((remainingTokens * row.priceUsd).toFixed(4));
        for (const targetNet of LOW_GAS_CHAIN_ORDER) {
          const rt = getEvmRuntimeConfig(targetNet);
          const mappedToken =
            row.symbol === rt.nativeSymbol
              ? true
              : Boolean(rt.tokenContracts[row.symbol]) ||
                Boolean(await resolveEvmTokenContract(targetNet, row.symbol));
          if (!mappedToken) continue;

          for (const stableSym of ["USDT", "USDC"] as const) {
            if (!rt.tokenContracts[stableSym]) continue;
            const bridgeRef = `hdg_br_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
            try {
              const bridged = await bridgeToChainForWithdrawal({
                targetNetworkId: targetNet,
                symbol: stableSym,
                neededAmount: neededUsd,
                hotAddress,
                withdrawalId: bridgeRef,
              });
              if (bridged.ok) {
                const out = await rebalanceHotWalletWithZeroX({
                  networkId: targetNet,
                  targetSymbol: row.symbol,
                  neededAmount: remainingTokens,
                  targetPriceUsd: row.priceUsd,
                  pricesBySymbol: prices,
                  hotAddress,
                });
                if (out.rebalanced && out.txHash) {
                  const hedgeId = `hdg_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
                  const boughtAmt = out.boughtAmount ?? remainingTokens;
                  await pool.query(
                    `INSERT INTO hedge_executions (
                       id, asset_symbol, chain_id, network_id, direction, notional_usd,
                       sold_symbol, sold_amount, bought_symbol, bought_amount, tx_hash, gas_paid_usd, status
                     ) VALUES ($1, $2, $3, $4, 'BUY_HEDGE', $5, $6, $7, $8, $9, $10, $11, 'confirmed')`,
                    [
                      hedgeId,
                      row.symbol,
                      rt.chain.id,
                      targetNet,
                      Number((boughtAmt * row.priceUsd).toFixed(4)),
                      out.soldSymbol ?? stableSym,
                      out.soldAmount ?? neededUsd,
                      row.symbol,
                      boughtAmt,
                      out.txHash,
                      out.gasPaidUsd ?? 0,
                    ]
                  );
                  await pool.query(
                    `INSERT INTO custody_gas_logs (action_type, network_id, tx_hash, gas_paid_native, gas_paid_usd, reference_id)
                     VALUES ('auto_hedge', $1, $2, $3, $4, $5)`,
                    [targetNet, out.txHash, out.gasPaidNative ?? 0, out.gasPaidUsd ?? 0, hedgeId]
                  );
                  executions.push({
                    id: hedgeId,
                    assetSymbol: row.symbol,
                    networkId: targetNet,
                    direction: "BUY_HEDGE",
                    notionalUsd: Number((boughtAmt * row.priceUsd).toFixed(2)),
                    txHash: out.txHash,
                  });
                  remainingTokens -= boughtAmt;
                }
                break;
              }
              if (bridged.txHash) {
                // Bridge is in flight; next 5m cron cycle will execute the 0x swap once funds land
                break;
              }
            } catch {
              // Continue cleanly to next stable/target chain
            }
          }
          if (remainingTokens * row.priceUsd < 5) break;
        }
      }
    } else if (row.unhedgedDeltaUsd <= -HEDGE_BATCH_THRESHOLD_USD) {
      // Negative delta => custody holds surplus volatile tokens while users hold stables => unwind into USDC/USDT
      let excessTokens = Math.abs(row.unhedgedDelta);

      for (const networkId of LOW_GAS_CHAIN_ORDER) {
        if (excessTokens * row.priceUsd < 5) break;
        const rt = getEvmRuntimeConfig(networkId);
        const snap = hotByChain[networkId] ?? {};
        const heldHere = snap[row.symbol] ?? 0;
        const gasReserve = row.symbol === rt.nativeSymbol ? 0.006 : 0;
        const sellable = Math.min(excessTokens, Math.max(0, heldHere - gasReserve));
        const sellUsd = sellable * row.priceUsd;
        if (sellUsd < 5) continue;

        const targetStable = rt.tokenContracts.USDC ? "USDC" : rt.tokenContracts.USDT ? "USDT" : null;
        if (!targetStable) continue;

        try {
          const out = await rebalanceHotWalletWithZeroX({
            networkId,
            targetSymbol: targetStable,
            neededAmount: sellUsd * 0.96,
            targetPriceUsd: 1,
            pricesBySymbol: prices,
            hotAddress,
          });
          if (out.rebalanced && out.txHash) {
            const hedgeId = `hdg_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
            await pool.query(
              `INSERT INTO hedge_executions (
                 id, asset_symbol, chain_id, network_id, direction, notional_usd,
                 sold_symbol, sold_amount, bought_symbol, bought_amount, tx_hash, gas_paid_usd, status
               ) VALUES ($1, $2, $3, $4, 'SELL_HEDGE', $5, $6, $7, $8, $9, $10, $11, 'confirmed')`,
              [
                hedgeId,
                row.symbol,
                rt.chain.id,
                networkId,
                Number(sellUsd.toFixed(4)),
                out.soldSymbol ?? row.symbol,
                out.soldAmount ?? sellable,
                targetStable,
                out.boughtAmount ?? sellUsd,
                out.txHash,
                out.gasPaidUsd ?? 0,
              ]
            );
            await pool.query(
              `INSERT INTO custody_gas_logs (action_type, network_id, tx_hash, gas_paid_native, gas_paid_usd, reference_id)
               VALUES ('auto_hedge', $1, $2, $3, $4, $5)`,
              [networkId, out.txHash, out.gasPaidNative ?? 0, out.gasPaidUsd ?? 0, hedgeId]
            );
            executions.push({
              id: hedgeId,
              assetSymbol: row.symbol,
              networkId,
              direction: "SELL_HEDGE",
              notionalUsd: Number(sellUsd.toFixed(2)),
              txHash: out.txHash,
            });
            excessTokens -= out.soldAmount ?? sellable;
          }
        } catch {
          // Continue scanning remaining chains cleanly
        }
      }
    }
  }

    const totalHedgedUsd = Number(executions.reduce((a, b) => a + b.notionalUsd, 0).toFixed(2));
    return {
      hedgedCount: executions.length,
      totalHedgedUsd,
      executions,
    };
  } finally {
    await lockClient.query(`SELECT pg_advisory_unlock(998877)`).catch(() => {});
    lockClient.release();
  }
}
