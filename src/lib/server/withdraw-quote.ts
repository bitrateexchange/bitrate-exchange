import crypto from "crypto";
import { createPublicClient, formatEther, http } from "viem";
import { computeDynamicWithdrawFee, WITHDRAW_NETWORK_FEES, BITRATE_WITHDRAW_PROFIT_BPS } from "@/lib/fees";
import { quoteCrossChainBridgeFee } from "./bridge";
import { resolveEvmTokenContract } from "./evm-tokens";
import {
  getBtcBalance,
  getNonEvmHotVaultAddresses,
  getSolanaTokenBalance,
  getTronTokenBalance,
  getXrpSpendableBalance,
} from "./non-evm";
import { fetchServerLivePrices } from "./prices";
import { signWithdrawQuote } from "./quote-signer";
import {
  getAllActiveEvmSnapshots,
  getChainMode,
  getEvmHotWalletTokenBalance,
  getEvmRuntimeConfig,
  isTurnkeyHotSignerReady,
} from "./turnkey";

const EVM_NETWORKS = new Set(["bep20", "erc20", "base", "arbitrum", "polygon"]);

export type WithdrawRouteMode =
  | "direct_hot"
  | "same_chain_swap"
  | "cross_chain_bridge"
  | "non_evm_or_queued";

export interface LiveWithdrawQuoteResult {
  symbol: string;
  networkId: string;
  networkLabel: string;
  shortName: string;
  amount: number;
  priceUsd: number;
  gasUsd: number;
  routeFeeUsd: number;
  profitBps: number;
  profitUsd: number;
  totalFeeUsd: number;
  feeToken: number;
  totalDebitToken: number;
  recipientReceivesToken: number;
  notionalUsd: number;
  minWithdrawUsd: number;
  minWithdrawToken: number;
  routeMode: WithdrawRouteMode;
  routeLabel: string;
  bridgeFromNetwork?: string;
  quoteToken: string;
  expiresAt: number;
}

async function estimateLiveEvmGasUsd(params: {
  networkId: string;
  isNative: boolean;
  nativePriceUsd: number;
  gasUnits: number;
}): Promise<number> {
  const fallbackUsd = WITHDRAW_NETWORK_FEES[params.networkId]?.flatFeeUsd ?? 0.3;
  if (params.nativePriceUsd <= 0) return fallbackUsd;

  try {
    const rt = getEvmRuntimeConfig(params.networkId);
    const client = createPublicClient({ chain: rt.chain, transport: http(rt.rpcUrl) });
    const gasPriceWei = await Promise.race<bigint>([
      client.getGasPrice(),
      new Promise<bigint>((_, reject) => setTimeout(() => reject(new Error("RPC timeout")), 2500)),
    ]);
    const gasNative = Number(formatEther(gasPriceWei * BigInt(params.gasUnits)));
    const gasUsd = gasNative * params.nativePriceUsd * 1.15; // 15% L2 baseFee safety cushion
    const minFloor = params.networkId === "erc20" ? 0.45 : 0.02;
    return Number(Math.max(minFloor, gasUsd).toFixed(4));
  } catch {
    return fallbackUsd;
  }
}

export async function calculateLiveWithdrawQuote(params: {
  symbol: string;
  networkId: string;
  amount: number;
  clientAssetPriceUsd?: number;
}): Promise<LiveWithdrawQuoteResult> {
  const sym = params.symbol.toUpperCase();
  const netRule = WITHDRAW_NETWORK_FEES[params.networkId] ?? WITHDRAW_NETWORK_FEES.bep20;
  const isEvm = EVM_NETWORKS.has(params.networkId);
  const rt = getEvmRuntimeConfig(params.networkId);

  const prices = await fetchServerLivePrices([
    { symbol: rt.nativeSymbol },
    { symbol: sym },
    { symbol: "USDT" },
    { symbol: "USDC" },
  ]);

  const assetPriceUsd =
    prices[sym] ??
    (["USDT", "USDC", "DAI", "FDUSD"].includes(sym)
      ? 1
      : params.clientAssetPriceUsd && params.clientAssetPriceUsd > 0
        ? params.clientAssetPriceUsd
        : 0);
  const nativePriceUsd = prices[rt.nativeSymbol] ?? (rt.nativeSymbol === "ETH" ? 1400 : 0);
  const isNative = sym === rt.nativeSymbol;

  let liveGasUsd = netRule.flatFeeUsd;
  let routeFeeUsd = 0;
  let routeMode: WithdrawRouteMode = "non_evm_or_queued";
  let routeLabel = `${netRule.shortName} Standard Network Fee`;
  let bridgeFromNetwork: string | undefined;

  if (isEvm && getChainMode() === "mainnet") {
    liveGasUsd = await estimateLiveEvmGasUsd({
      networkId: params.networkId,
      isNative,
      nativePriceUsd,
      gasUnits: isNative ? 21_000 : 65_000,
    });
    routeMode = "direct_hot";
    routeLabel = `Live ${netRule.shortName} Gas (Direct Hot MPC)`;

    if (params.amount > 0 && isTurnkeyHotSignerReady()) {
      const hotAddress = process.env.TURNKEY_HOT_WALLET_ADDRESS!.trim() as `0x${string}`;
      try {
        const snapshots = await Promise.race([
          getAllActiveEvmSnapshots(hotAddress),
          new Promise<Record<string, Record<string, number>>>((_, reject) =>
            setTimeout(() => reject(new Error("Snapshot timeout")), 3500)
          ),
        ]);
        const chainSnap = snapshots[params.networkId] ?? {};
        let localAssetBal = chainSnap[sym] ?? 0;
        if (localAssetBal === 0 && !rt.tokenContracts[sym]) {
          const dynBal = await getEvmHotWalletTokenBalance({
            networkId: params.networkId,
            symbol: sym,
            address: hotAddress,
          }).catch(() => null);
          if (dynBal?.tokenMapped) localAssetBal = dynBal.balance;
        }
        const dynMapped =
          isNative ||
          Boolean(rt.tokenContracts[sym]) ||
          Boolean(await resolveEvmTokenContract(params.networkId, sym).catch(() => null));

        if (localAssetBal >= params.amount) {
          routeMode = "direct_hot";
          routeLabel = `Live ${netRule.shortName} Gas (Direct Hot MPC)`;
        } else if (dynMapped) {
          const shortfallTokens = params.amount - localAssetBal;
          const shortfallUsd = shortfallTokens * (assetPriceUsd > 0 ? assetPriceUsd : 1);
          const localStableUsd = (chainSnap.USDT ?? 0) + (chainSnap.USDC ?? 0);

          if (localStableUsd >= shortfallUsd * 1.02) {
            const swapGasUsd = await estimateLiveEvmGasUsd({
              networkId: params.networkId,
              isNative: false,
              nativePriceUsd,
              gasUnits: 185_000,
            });
            const dexPoolSpreadUsd = Number((shortfallUsd * 0.0006).toFixed(4));
            routeFeeUsd = Number((swapGasUsd + dexPoolSpreadUsd).toFixed(4));
            routeMode = "same_chain_swap";
            routeLabel = `Live ${netRule.shortName} 0x Liquidity Swap + Gas`;
          } else {
            const bridgeQuote = await quoteCrossChainBridgeFee({
              targetNetworkId: params.networkId,
              symbol: sym,
              neededAmount: shortfallTokens,
              assetPriceUsd,
              hotAddress,
              snapshots,
            });
            if (bridgeQuote.available) {
              routeFeeUsd = bridgeQuote.bridgeFeeUsd;
              routeMode = "cross_chain_bridge";
              bridgeFromNetwork = bridgeQuote.fromNetworkId;
              const fromShort =
                WITHDRAW_NETWORK_FEES[bridgeQuote.fromNetworkId ?? ""]?.shortName ?? "L2";
              routeLabel = `Live Cross-Chain Bridge (${fromShort} → ${netRule.shortName}) + Gas`;
              // Log bridge fee breakdown for transparency
              if (bridgeQuote.bridgeFeeBreakdown) {
                const { spreadUsd, gasUsd, profitUsd } = bridgeQuote.bridgeFeeBreakdown;
                console.log(`[Withdraw Quote] Cross-chain bridge: spread=${spreadUsd}, gas=${gasUsd}, profit=${profitUsd}, total=${bridgeQuote.bridgeFeeUsd}`);
              }
            } else {
              routeFeeUsd = bridgeQuote.bridgeFeeUsd;
              routeMode = "cross_chain_bridge";
              routeLabel = `Cross-Chain Liquidity Refill + ${netRule.shortName} Gas`;
            }
          }
        }
      } catch {
        // Keep fast live RPC gas estimate cleanly if balance scan times out
      }
    }
  } else if (isEvm) {
    liveGasUsd = await estimateLiveEvmGasUsd({
      networkId: params.networkId,
      isNative,
      nativePriceUsd,
      gasUnits: isNative ? 21_000 : 65_000,
    });
    routeMode = "direct_hot";
    routeLabel = `Live ${netRule.shortName} Gas`;
  } else if (getChainMode() === "mainnet" && params.amount > 0) {
    // Non-EVM live Hot Vault balance check (SOL Jupiter / TRON / BTC / XRP)
    try {
      const vaults = await getNonEvmHotVaultAddresses();
      const notionalUsd = params.amount * (assetPriceUsd > 0 ? assetPriceUsd : 1);
      const profitUsd = Number(((notionalUsd * BITRATE_WITHDRAW_PROFIT_BPS) / 10_000).toFixed(4));
      
      if (params.networkId === "sol" && vaults.sol) {
        const sBal = await getSolanaTokenBalance({ address: vaults.sol, symbol: sym });
        if (sBal.mapped && sBal.balance >= params.amount) {
          routeMode = "direct_hot";
          routeLabel = "Live SOL Network Gas (Direct Hot Vault)";
          routeFeeUsd = profitUsd; // 0.05% profit on top of network fee
        } else if (sBal.mapped) {
          const shortfallUsd = (params.amount - sBal.balance) * (assetPriceUsd > 0 ? assetPriceUsd : 1);
          routeFeeUsd = Number(Math.max(0.03, shortfallUsd * 0.001).toFixed(4)) + profitUsd;
          routeMode = "same_chain_swap";
          routeLabel = "Live Solana Jupiter Swap + Gas";
        } else {
          routeFeeUsd = netRule.flatFeeUsd + profitUsd;
        }
      } else if (params.networkId === "trc20" && vaults.tron) {
        const tBal = await getTronTokenBalance({ address: vaults.tron, symbol: sym });
        if (tBal.balance >= params.amount) {
          routeMode = "direct_hot";
          routeLabel = "Live TRC20 Energy/Bandwidth (Direct Hot Vault)";
          routeFeeUsd = profitUsd;
        } else {
          routeFeeUsd = netRule.flatFeeUsd + profitUsd;
        }
      } else if (params.networkId === "btc" && vaults.btc) {
        const bBal = await getBtcBalance(vaults.btc);
        if (bBal >= params.amount) {
          routeMode = "direct_hot";
          routeLabel = "Live Bitcoin Miner Fee (Direct Hot Vault)";
          routeFeeUsd = profitUsd;
        } else {
          routeFeeUsd = netRule.flatFeeUsd + profitUsd;
        }
      } else if (params.networkId === "xrp" && vaults.xrp) {
        const xBal = await getXrpSpendableBalance(vaults.xrp);
        if (xBal >= params.amount) {
          routeMode = "direct_hot";
          routeLabel = "Live XRPL Fee (Direct Hot Vault)";
          routeFeeUsd = profitUsd;
        } else {
          routeFeeUsd = netRule.flatFeeUsd + profitUsd;
        }
      }
    } catch {
      // Keep baseline non-EVM network fee cleanly
      routeFeeUsd = netRule.flatFeeUsd;
    }
  }

  const dyn = computeDynamicWithdrawFee({
    symbol: sym,
    networkId: params.networkId,
    amount: params.amount,
    assetPriceUsd,
    liveNetworkGasUsd: liveGasUsd,
    routeFeeUsd,
  });

  const quoteId = `wq_${crypto.randomBytes(8).toString("hex")}`;
  const expiresAt = Date.now() + 45_000;
  const quoteToken = signWithdrawQuote({
    quoteId,
    symbol: sym,
    networkId: params.networkId,
    amount: params.amount,
    priceUsd: assetPriceUsd,
    gasUsd: dyn.gasUsd,
    routeFeeUsd: dyn.routeFeeUsd,
    profitUsd: dyn.profitUsd,
    totalFeeUsd: dyn.totalFeeUsd,
    feeToken: dyn.feeToken,
    expiresAt,
  });

  return {
    symbol: sym,
    networkId: params.networkId,
    networkLabel: netRule.label,
    shortName: netRule.shortName,
    amount: params.amount,
    priceUsd: assetPriceUsd,
    gasUsd: dyn.gasUsd,
    routeFeeUsd: dyn.routeFeeUsd,
    profitBps: dyn.profitBps,
    profitUsd: dyn.profitUsd,
    totalFeeUsd: dyn.totalFeeUsd,
    feeToken: dyn.feeToken,
    totalDebitToken: Number(Math.max(0, params.amount).toFixed(8)),
    recipientReceivesToken: Number(Math.max(0, params.amount - dyn.feeToken).toFixed(8)),
    notionalUsd: dyn.notionalUsd,
    minWithdrawUsd: dyn.minWithdrawUsd,
    minWithdrawToken: dyn.minWithdrawToken,
    routeMode,
    routeLabel,
    bridgeFromNetwork,
    quoteToken,
    expiresAt,
  };
}
