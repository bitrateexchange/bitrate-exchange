import { parseUnits } from "viem";
import { HOT_CHAIN_FLOOR_USD, HOT_TARGET_FLOAT_USD, BITRATE_WITHDRAW_PROFIT_BPS } from "@/lib/fees";
import { getPool } from "./db";
import { fetchServerLivePrices } from "./prices";
import {
  executeTurnkeyCalldataTx,
  getAllActiveEvmSnapshots,
  getChainMode,
  getEvmHotWalletTokenBalance,
  getEvmRuntimeConfig,
  isTurnkeyHotSignerReady,
  ZEROX_NATIVE_SENTINEL,
} from "./turnkey";

const L2_HUB_CHAINS = ["base", "arbitrum", "bep20", "polygon"] as const;

interface BridgeRouteQuote {
  provider: "relay" | "lifi";
  to: `0x${string}`;
  data: `0x${string}`;
  value: string;
  approvalSpender?: `0x${string}`;
  estimatedToAmount: number;
}

async function fetchRelayOrLifiBridgeQuote(params: {
  fromNetworkId: string;
  toNetworkId: string;
  symbol: string;
  amount: number;
  hotAddress: `0x${string}`;
}): Promise<BridgeRouteQuote | null> {
  const fromRt = getEvmRuntimeConfig(params.fromNetworkId);
  const toRt = getEvmRuntimeConfig(params.toNetworkId);
  const sym = params.symbol.toUpperCase();

  const isFromNative = sym === fromRt.nativeSymbol;
  const fromToken = isFromNative
    ? { address: "0x0000000000000000000000000000000000000000", decimals: 18 }
    : fromRt.tokenContracts[sym];

  const isToNative = sym === toRt.nativeSymbol;
  const toToken = isToNative
    ? { address: "0x0000000000000000000000000000000000000000", decimals: 18 }
    : toRt.tokenContracts[sym];

  if (!fromToken || !toToken) return null;
  const amountWei = parseUnits(params.amount.toFixed(fromToken.decimals), fromToken.decimals).toString();

  // 1. Try Relay API (fast intent bridge, zero API key required)
  try {
    const relayRes = await fetch("https://api.relay.link/quote", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        user: params.hotAddress,
        recipient: params.hotAddress,
        originChainId: fromRt.chain.id,
        destinationChainId: toRt.chain.id,
        originCurrency: fromToken.address,
        destinationCurrency: toToken.address,
        amount: amountWei,
        tradeType: "EXACT_INPUT",
      }),
      signal: AbortSignal.timeout(7000),
    });
    if (relayRes.ok) {
      const relayData = (await relayRes.json()) as {
        steps?: Array<{
          id?: string;
          items?: Array<{
            data?: {
              to?: `0x${string}`;
              data?: `0x${string}`;
              value?: string;
            };
          }>;
        }>;
        details?: { currencyOut?: { amountFormatted?: string } };
      };
      const depositStep = relayData.steps?.find((s) => s.id === "deposit" || s.id === "swap");
      const approveStep = relayData.steps?.find((s) => s.id === "approve");
      const txItem = depositStep?.items?.[0]?.data;
      if (txItem?.to && txItem?.data) {
        return {
          provider: "relay",
          to: txItem.to,
          data: txItem.data,
          value: txItem.value || "0",
          approvalSpender: approveStep?.items?.[0]?.data?.to,
          estimatedToAmount: Number(relayData.details?.currencyOut?.amountFormatted || params.amount),
        };
      }
    }
  } catch {
    // Fall through to LI.FI
  }

  // 2. Fallback: LI.FI aggregator API (supports Across / Stargate / Circle CCTP routes)
  try {
    const lifiFrom = isFromNative ? ZEROX_NATIVE_SENTINEL : fromToken.address;
    const lifiTo = isToNative ? ZEROX_NATIVE_SENTINEL : toToken.address;
    const q = new URLSearchParams({
      fromChain: String(fromRt.chain.id),
      toChain: String(toRt.chain.id),
      fromToken: lifiFrom,
      toToken: lifiTo,
      fromAmount: amountWei,
      fromAddress: params.hotAddress,
      toAddress: params.hotAddress,
      slippage: "0.01",
    });
    const lifiRes = await fetch(`https://li.quest/v1/quote?${q.toString()}`, {
      signal: AbortSignal.timeout(8000),
    });
    if (lifiRes.ok) {
      const lifiData = (await lifiRes.json()) as {
        estimate?: { approvalAddress?: `0x${string}`; toAmountMin?: string };
        transactionRequest?: { to?: `0x${string}`; data?: `0x${string}`; value?: string };
      };
      if (lifiData.transactionRequest?.to && lifiData.transactionRequest?.data) {
        const estMin = lifiData.estimate?.toAmountMin
          ? Number(lifiData.estimate.toAmountMin) / 10 ** toToken.decimals
          : params.amount * 0.985;
        return {
          provider: "lifi",
          to: lifiData.transactionRequest.to,
          data: lifiData.transactionRequest.data,
          value: lifiData.transactionRequest.value || "0",
          approvalSpender: lifiData.estimate?.approvalAddress,
          estimatedToAmount: estMin,
        };
      }
    }
  } catch {
    // Bridge route unavailable
  }

  return null;
}

export async function executeCrossChainBridge(params: {
  fromNetworkId: string;
  toNetworkId: string;
  symbol: string;
  amount: number;
  hotAddress: `0x${string}`;
  referenceId: string;
  waitForArrivalMs?: number;
}): Promise<{
  bridged: boolean;
  provider?: string;
  txHash?: string;
  arrived?: boolean;
  reason?: string;
}> {
  if (getChainMode() !== "mainnet") {
    return { bridged: false, reason: "Cross-chain bridge rebalancer runs in mainnet mode only." };
  }

  const fromRt = getEvmRuntimeConfig(params.fromNetworkId);
  const sym = params.symbol.toUpperCase();
  const prices = await fetchServerLivePrices([{ symbol: fromRt.nativeSymbol }, { symbol: sym }]);
  const quote = await fetchRelayOrLifiBridgeQuote(params);
  if (!quote) {
    return {
      bridged: false,
      reason: `No Relay/LI.FI route available for ${sym} (${params.fromNetworkId} -> ${params.toNetworkId}).`,
    };
  }

  const isFromNative = sym === fromRt.nativeSymbol;
  const tokenCfg = fromRt.tokenContracts[sym];
  const decimals = isFromNative ? 18 : tokenCfg?.decimals ?? 6;
  const amountWei = parseUnits(params.amount.toFixed(decimals), decimals).toString();

  const beforeDest = await getEvmHotWalletTokenBalance({
    networkId: params.toNetworkId,
    symbol: sym,
    address: params.hotAddress,
  });

  const txOut = await executeTurnkeyCalldataTx({
    networkId: params.fromNetworkId,
    signerAddress: params.hotAddress,
    to: quote.to,
    data: quote.data,
    value: quote.value,
    approvalTokenAddress: isFromNative ? undefined : tokenCfg?.address,
    approvalSpender: quote.approvalSpender,
    approvalAmountBase: amountWei,
    nativePriceUsd: prices[fromRt.nativeSymbol] ?? 0,
  });

  const pool = getPool();
  await pool.query(
    `INSERT INTO custody_gas_logs (action_type, network_id, tx_hash, gas_paid_native, gas_paid_usd, reference_id)
     VALUES ('cross_chain_bridge', $1, $2, $3, $4, $5)`,
    [
      params.fromNetworkId,
      txOut.txHash,
      txOut.gasPaidNative,
      txOut.gasPaidUsd,
      `${params.referenceId}_${quote.provider}_${params.fromNetworkId}_to_${params.toNetworkId}`,
    ]
  );

  let arrived = false;
  const waitMs = params.waitForArrivalMs ?? 0;
  if (waitMs > 0) {
    const deadline = Date.now() + waitMs;
    while (Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 3500));
      const nowDest = await getEvmHotWalletTokenBalance({
        networkId: params.toNetworkId,
        symbol: sym,
        address: params.hotAddress,
      });
      if (nowDest.balance >= beforeDest.balance + params.amount * 0.97) {
        arrived = true;
        break;
      }
    }
  }

  return {
    bridged: true,
    provider: quote.provider,
    txHash: txOut.txHash,
    arrived,
  };
}

/**
 * Proactive cron rebalancer: refills any L2 Hot MPC hub below HOT_CHAIN_FLOOR_USD ($300)
 * by bridging batch surplus stablecoins from the highest-balance L2 hub.
 */
export async function rebalanceHotChainsProactive(): Promise<{
  bridgedCount: number;
  actions: Array<{ from: string; to: string; symbol: string; amount: number; txHash?: string }>;
  reason?: string;
}> {
  if (getChainMode() !== "mainnet" || !isTurnkeyHotSignerReady()) {
    return { bridgedCount: 0, actions: [], reason: "Runs in Mainnet with Turnkey Hot signer configured." };
  }

  const hotAddress = process.env.TURNKEY_HOT_WALLET_ADDRESS!.trim() as `0x${string}`;
  const snapshots = await getAllActiveEvmSnapshots(hotAddress);
  const allSyms = new Set<string>(["USDT", "USDC", "ETH", "BNB", "POL"]);
  for (const snap of Object.values(snapshots)) {
    for (const s of Object.keys(snap)) allSyms.add(s);
  }
  const prices = await fetchServerLivePrices(Array.from(allSyms).map((symbol) => ({ symbol })));

  const perChainUsd: Record<string, number> = {};
  for (const net of L2_HUB_CHAINS) {
    const snap = snapshots[net] ?? {};
    let total = 0;
    for (const [sym, bal] of Object.entries(snap)) {
      const px = prices[sym] ?? (["USDT", "USDC"].includes(sym) ? 1 : 0);
      total += bal * px;
    }
    perChainUsd[net] = total;
  }

  const perChainTarget = Math.max(HOT_CHAIN_FLOOR_USD * 1.5, HOT_TARGET_FLOAT_USD / L2_HUB_CHAINS.length);
  const sortedSurplus = [...L2_HUB_CHAINS]
    .filter((n) => (perChainUsd[n] ?? 0) > perChainTarget + 250)
    .sort((a, b) => (perChainUsd[b] ?? 0) - (perChainUsd[a] ?? 0));
  const sortedDeficit = [...L2_HUB_CHAINS]
    .filter((n) => (perChainUsd[n] ?? 0) < HOT_CHAIN_FLOOR_USD)
    .sort((a, b) => (perChainUsd[a] ?? 0) - (perChainUsd[b] ?? 0));

  const actions: Array<{ from: string; to: string; symbol: string; amount: number; txHash?: string }> = [];
  if (sortedSurplus.length === 0 || sortedDeficit.length === 0) {
    return { bridgedCount: 0, actions };
  }

  for (const lowNet of sortedDeficit.slice(0, 2)) {
    const highNet = sortedSurplus[0];
    if (!highNet || highNet === lowNet) break;
    const highSnap = snapshots[highNet] ?? {};
    const destContracts = getEvmRuntimeConfig(lowNet).tokenContracts;

    for (const stable of ["USDC", "USDT"] as const) {
      if (!destContracts[stable]) continue;
      const avail = highSnap[stable] ?? 0;
      const sendAmt = Math.min(avail, Math.max(100, Math.round(perChainTarget - (perChainUsd[lowNet] ?? 0))));
      if (avail < 150 || sendAmt < 100) continue;

      const res = await executeCrossChainBridge({
        fromNetworkId: highNet,
        toNetworkId: lowNet,
        symbol: stable,
        amount: sendAmt,
        hotAddress,
        referenceId: `proactive_${Date.now()}`,
      });
      if (res.bridged) {
        actions.push({ from: highNet, to: lowNet, symbol: stable, amount: sendAmt, txHash: res.txHash });
        highSnap[stable] = avail - sendAmt;
        perChainUsd[highNet] -= sendAmt;
        perChainUsd[lowNet] += sendAmt;
        break;
      }
    }
  }

  return { bridgedCount: actions.length, actions };
}

/**
 * On-demand fallback inside requestAtomicWithdrawal (< $10,000): bridges surplus
 * liquidity from another L2 hub to `targetNetworkId` and waits for arrival.
 */
export async function bridgeToChainForWithdrawal(params: {
  targetNetworkId: string;
  symbol: string;
  neededAmount: number;
  hotAddress: `0x${string}`;
  withdrawalId: string;
}): Promise<{ ok: boolean; txHash?: string; fromNetworkId?: string; reason?: string }> {
  if (getChainMode() !== "mainnet") {
    return { ok: false, reason: "On-demand cross-chain bridge requires mainnet mode." };
  }
  const sym = params.symbol.toUpperCase();
  const snapshots = await getAllActiveEvmSnapshots(params.hotAddress);
  const candidates = L2_HUB_CHAINS.filter((n) => n !== params.targetNetworkId);

  for (const srcNet of candidates) {
    const bal = snapshots[srcNet]?.[sym] ?? 0;
    const srcNative = getEvmRuntimeConfig(srcNet).nativeSymbol;
    const spendable = sym === srcNative ? Math.max(0, bal - 0.005) : bal;
    if (spendable < params.neededAmount * 1.02) continue;

    const amountWithBuffer = Number((params.neededAmount * 1.015).toFixed(6));
    const bridgeOut = await executeCrossChainBridge({
      fromNetworkId: srcNet,
      toNetworkId: params.targetNetworkId,
      symbol: sym,
      amount: amountWithBuffer,
      hotAddress: params.hotAddress,
      referenceId: params.withdrawalId,
      waitForArrivalMs: 28_000,
    });
    if (bridgeOut.bridged && bridgeOut.arrived) {
      return { ok: true, txHash: bridgeOut.txHash, fromNetworkId: srcNet };
    }
    if (bridgeOut.bridged) {
      return {
        ok: false,
        txHash: bridgeOut.txHash,
        fromNetworkId: srcNet,
        reason: `Bridge initiated on ${bridgeOut.provider} (${bridgeOut.txHash}); waiting for finality.`,
      };
    }
  }

  return { ok: false, reason: `No cross-chain ${sym} surplus found on other L2 hubs.` };
}

/**
 * Estimates live cross-chain bridge cost (Relay / LI.FI spread + origin gas) without executing.
 * Includes 0.05% Bitrate profit margin on the notional USD value.
 */
export async function quoteCrossChainBridgeFee(params: {
  targetNetworkId: string;
  symbol: string;
  neededAmount: number;
  assetPriceUsd: number;
  hotAddress: `0x${string}`;
  snapshots?: Record<string, Record<string, number>>;
}): Promise<{
  available: boolean;
  fromNetworkId?: string;
  provider?: "relay" | "lifi";
  bridgeFeeUsd: number;
  bridgeFeeBreakdown?: { spreadUsd: number; gasUsd: number; profitUsd: number };
}> {
  if (getChainMode() !== "mainnet" || params.neededAmount <= 0) {
    return { available: false, bridgeFeeUsd: 0 };
  }
  const sym = params.symbol.toUpperCase();
  const snaps = params.snapshots ?? (await getAllActiveEvmSnapshots(params.hotAddress));
  const candidates = L2_HUB_CHAINS.filter((n) => n !== params.targetNetworkId);

  for (const srcNet of candidates) {
    const bal = snaps[srcNet]?.[sym] ?? 0;
    const srcNative = getEvmRuntimeConfig(srcNet).nativeSymbol;
    const spendable = sym === srcNative ? Math.max(0, bal - 0.005) : bal;
    if (spendable < params.neededAmount * 1.01) continue;

    const quote = await fetchRelayOrLifiBridgeQuote({
      fromNetworkId: srcNet,
      toNetworkId: params.targetNetworkId,
      symbol: sym,
      amount: params.neededAmount,
      hotAddress: params.hotAddress,
    });
    if (quote) {
      const spreadTokens = Math.max(0, params.neededAmount - quote.estimatedToAmount);
      const spreadUsd = spreadTokens * (params.assetPriceUsd > 0 ? params.assetPriceUsd : 1);
      const originGasUsd = srcNet === "bep20" ? 0.12 : 0.06;
      const notionalUsd = params.neededAmount * (params.assetPriceUsd > 0 ? params.assetPriceUsd : 1);
      const profitUsd = Number(((notionalUsd * BITRATE_WITHDRAW_PROFIT_BPS) / 10_000).toFixed(4));
      const bridgeFeeUsd = Number(Math.max(0.25, spreadUsd + originGasUsd + profitUsd).toFixed(4));
      return {
        available: true,
        fromNetworkId: srcNet,
        provider: quote.provider,
        bridgeFeeUsd,
        bridgeFeeBreakdown: { spreadUsd, gasUsd: originGasUsd, profitUsd },
      };
    }
  }

  return { available: false, bridgeFeeUsd: 0.65 };
}
