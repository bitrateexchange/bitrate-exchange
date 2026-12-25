import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { BITDECK_SPOT_FEE_BPS, MIN_DEPOSIT_USD } from "@/lib/fees";
import { COIN_NETWORK_MAP } from "@/lib/deposit-networks";
import { quoteCrossChainBridgeFee } from "@/lib/server/bridge";
import { fetchServerLivePrices } from "@/lib/server/prices";
import { signSwapQuote } from "@/lib/server/quote-signer";
import { checkRateLimit, getClientIp } from "@/lib/server/rate-limit";
import {
  getChainMode,
  getEvmHotWalletTokenBalance,
  getEvmRuntimeConfig,
  ZEROX_NATIVE_SENTINEL,
} from "@/lib/server/turnkey";
import type { SwapQuote } from "@/lib/types";

const FEE_BPS = BITDECK_SPOT_FEE_BPS; // 8 bps = 0.08%

const NORMAL_GAS_USD_BY_CHAIN: Record<number, number> = {
  1: 2.85,
  8453: 0.02,
  42161: 0.04,
  56: 0.08,
  137: 0.02,
};

const SWAP_GAS_UNITS_BY_CHAIN: Record<number, number> = {
  1: 185_000,
  8453: 180_000,
  42161: 250_000,
  56: 180_000,
  137: 200_000,
};

const GAS_PRICE_CACHE_TTL_MS = 15_000;
const gasPriceCache = new Map<number, { wei: bigint; fetchedAt: number }>();

async function fetchLiveChainGasUsd(params: {
  chainId: number;
  rpcUrl: string;
  nativePriceUsd: number;
}): Promise<{ gasUsd: number; normalGasUsd: number; isLive: boolean }> {
  const normalGasUsd = NORMAL_GAS_USD_BY_CHAIN[params.chainId] ?? 0.04;
  const gasUnits = SWAP_GAS_UNITS_BY_CHAIN[params.chainId] ?? 180_000;
  if (!params.rpcUrl || params.nativePriceUsd <= 0) {
    return { gasUsd: normalGasUsd, normalGasUsd, isLive: false };
  }

  let gasPriceWei: bigint | null = null;
  const cached = gasPriceCache.get(params.chainId);
  if (cached && Date.now() - cached.fetchedAt < GAS_PRICE_CACHE_TTL_MS) {
    gasPriceWei = cached.wei;
  } else {
    try {
      const rpcRes = await fetch(params.rpcUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_gasPrice", params: [] }),
        signal: AbortSignal.timeout(2500),
      });
      if (rpcRes.ok) {
        const data = (await rpcRes.json()) as { result?: string };
        if (typeof data.result === "string" && data.result.startsWith("0x")) {
          gasPriceWei = BigInt(data.result);
          gasPriceCache.set(params.chainId, { wei: gasPriceWei, fetchedAt: Date.now() });
        }
      }
    } catch {
      gasPriceWei = null;
    }
  }

  if (gasPriceWei === null || gasPriceWei <= 0n) {
    return { gasUsd: normalGasUsd, normalGasUsd, isLive: false };
  }

  const rawNative = (Number(gasPriceWei) / 1e18) * gasUnits;
  // Add 20% safety buffer so block-to-block gas spikes don't erode exchange margin
  const bufferedUsd = rawNative * params.nativePriceUsd * 1.2;
  const floorUsd = params.chainId === 1 ? 0.25 : 0.01;
  return {
    gasUsd: Number(Math.max(floorUsd, bufferedUsd).toFixed(4)),
    normalGasUsd,
    isLive: true,
  };
}

const CHAIN_ID_TO_NET: Record<number, string> = {
  1: "erc20",
  8453: "base",
  42161: "arbitrum",
  56: "bep20",
  137: "polygon",
};

export async function POST(req: NextRequest) {
  try {
    const rl = await checkRateLimit({
      key: `quote:${getClientIp(req)}`,
      limit: 60,
      windowSeconds: 60,
    });
    if (!rl.allowed) {
      return NextResponse.json(
        { error: `Rate limit exceeded. Retry in ${rl.retryAfterSeconds}s.` },
        { status: 429 }
      );
    }

    const body = (await req.json()) as {
      sellSymbol: string;
      buySymbol: string;
      sellAmount: number;
      sellPriceUsd: number;
      buyPriceUsd: number;
      chainId?: number;
      taker?: string;
      sellTokenAddress?: string;
      buyTokenAddress?: string;
      sellDexChainId?: string;
      buyDexChainId?: string;
      dexChainId?: string;
      sellDecimals?: number;
    };

    const sellSym = (body.sellSymbol || "").toUpperCase();
    const buySym = (body.buySymbol || "").toUpperCase();
    const sellAmount = Number(body.sellAmount);
    const requestedChainId = Number(body.chainId || 8453);
    const isErc20OnlyToken = (sym: string) => {
      const nets = COIN_NETWORK_MAP[sym];
      return Array.isArray(nets) && nets.length === 1 && nets[0] === "erc20";
    };
    const chainId =
      isErc20OnlyToken(sellSym) || isErc20OnlyToken(buySym) ? 1 : requestedChainId;

    if (!sellSym || !buySym || !Number.isFinite(sellAmount) || sellAmount <= 0) {
      return NextResponse.json({ error: "Invalid swap amount or asset symbol." }, { status: 400 });
    }

    const netId = CHAIN_ID_TO_NET[chainId] || "base";
    const rt = getEvmRuntimeConfig(netId);

    // Resolve authoritative prices (including chain native gas token) on server only
    const livePrices = await fetchServerLivePrices([
      {
        symbol: sellSym,
        contractAddress: body.sellTokenAddress,
        dexChainId: body.sellDexChainId ?? body.dexChainId,
      },
      {
        symbol: buySym,
        contractAddress: body.buyTokenAddress,
        dexChainId: body.buyDexChainId ?? body.dexChainId,
      },
      { symbol: rt.nativeSymbol },
    ]);
    const sellPriceUsd =
      livePrices[sellSym] ?? (["USDT", "USDC", "DAI", "FDUSD"].includes(sellSym) ? 1 : 0);
    const buyPriceUsd =
      livePrices[buySym] ?? (["USDT", "USDC", "DAI", "FDUSD"].includes(buySym) ? 1 : 0);

    if (sellPriceUsd <= 0 || buyPriceUsd <= 0) {
      return NextResponse.json({ error: "Unable to resolve live asset price." }, { status: 400 });
    }

    const zeroXKey = process.env.ZEROX_API_KEY?.trim();
    const hotTaker =
      process.env.TURNKEY_HOT_WALLET_ADDRESS?.trim() || body.taker?.trim();
    const nativePriceUsd = livePrices[rt.nativeSymbol] ?? 0;
    const { gasUsd: estGasUsd, normalGasUsd } = await fetchLiveChainGasUsd({
      chainId,
      rpcUrl: rt.rpcUrl,
      nativePriceUsd,
    });

    const resolvedSellAddr =
      body.sellTokenAddress ||
      (sellSym === rt.nativeSymbol ? ZEROX_NATIVE_SENTINEL : rt.tokenContracts[sellSym]?.address);
    const resolvedBuyAddr =
      body.buyTokenAddress ||
      (buySym === rt.nativeSymbol ? ZEROX_NATIVE_SENTINEL : rt.tokenContracts[buySym]?.address);
    const sellDec =
      body.sellDecimals ??
      (sellSym === rt.nativeSymbol ? 18 : rt.tokenContracts[sellSym]?.decimals ?? 18);
    const buyDec = buySym === rt.nativeSymbol ? 18 : rt.tokenContracts[buySym]?.decimals ?? 18;

    let netBuyAmount = 0;
    let dexCostUsd = 0;
    let mode: "0x-live" | "market-router" = "market-router";
    let routeLabel = "Multi-Pool Smart Router (Bitrate 0.08% Quoted)";
    let tx: SwapQuote["tx"];

    if (getChainMode() === "mainnet" && zeroXKey && hotTaker && resolvedSellAddr && resolvedBuyAddr) {
      try {
        const sellAmountBase = BigInt(Math.floor(sellAmount * 10 ** sellDec)).toString();
        const params = new URLSearchParams({
          chainId: String(chainId),
          sellToken: resolvedSellAddr,
          buyToken: resolvedBuyAddr,
          sellAmount: sellAmountBase,
          taker: hotTaker,
        });

        const zxRes = await fetch(
          `https://api.0x.org/swap/allowance-holder/quote?${params.toString()}`,
          {
            headers: {
              "0x-api-key": zeroXKey,
              "0x-version": "v2",
            },
            signal: AbortSignal.timeout(6000),
          }
        );

        if (zxRes.ok) {
          const zx = (await zxRes.json()) as {
            buyAmount?: string;
            transaction?: { to: string; data: string; value: string; gas?: string };
          };
          if (zx.buyAmount) {
            const rawBuyUnits = Number(zx.buyAmount) / 10 ** buyDec;
            const grossUsd = sellAmount * sellPriceUsd;
            const feeInBuyUnits = (grossUsd * (FEE_BPS / 10_000)) / buyPriceUsd;
            const gasInBuyUnits = estGasUsd / buyPriceUsd;
            netBuyAmount = Math.max(0, rawBuyUnits - feeInBuyUnits - gasInBuyUnits);
            dexCostUsd = Number(estGasUsd.toFixed(4));
            mode = "0x-live";
            routeLabel = "0x Aggregator v2 (Live L2 Hedge Quoted)";
            tx = zx.transaction;
          }
        }
      } catch {
        // Fallback to server market router below
      }
    }

    const notionalUsd = sellAmount * sellPriceUsd;
    if (notionalUsd < MIN_DEPOSIT_USD) {
      return NextResponse.json(
        {
          error: `Minimum swap amount is $${MIN_DEPOSIT_USD.toFixed(2)} (this trade is ~$${notionalUsd.toFixed(2)}).`,
        },
        { status: 400 }
      );
    }

    // Check if Hot MPC lacks local stables on this chain and will need a Relay/LI.FI cross-chain bridge
    let bridgeFeeUsd = 0;
    const hotEnvAddr = process.env.TURNKEY_HOT_WALLET_ADDRESS?.trim();
    if (
      getChainMode() === "mainnet" &&
      hotEnvAddr &&
      hotEnvAddr.startsWith("0x") &&
      (chainId === 1 || isErc20OnlyToken(sellSym) || isErc20OnlyToken(buySym))
    ) {
      try {
        const hotAddr = hotEnvAddr as `0x${string}`;
        const [usdtBal, usdcBal] = await Promise.all([
          getEvmHotWalletTokenBalance({ networkId: netId, symbol: "USDT", address: hotAddr }).catch(() => null),
          getEvmHotWalletTokenBalance({ networkId: netId, symbol: "USDC", address: hotAddr }).catch(() => null),
        ]);
        const localStables = (usdtBal?.balance ?? 0) + (usdcBal?.balance ?? 0);
        if (localStables < notionalUsd) {
          const bq = await quoteCrossChainBridgeFee({
            targetNetworkId: netId,
            symbol: "USDT",
            neededAmount: Math.max(5, notionalUsd),
            assetPriceUsd: 1,
            hotAddress: hotAddr,
          }).catch(() => null);
          if (bq?.available && bq.bridgeFeeUsd > 0) {
            bridgeFeeUsd = Number(bq.bridgeFeeUsd.toFixed(4));
          }
        }
      } catch {
        // Non-fatal: continue with gas + 0.08% fee quote
      }
    }

    const platformFeeUsd = Number(((notionalUsd * FEE_BPS) / 10_000).toFixed(4));
    const totalEstimatedFeeUsd = Number((platformFeeUsd + estGasUsd + bridgeFeeUsd).toFixed(4));
    if (notionalUsd - totalEstimatedFeeUsd < 0.5) {
      return NextResponse.json(
        {
          error: `Live ${rt.chain.name} network gas (~$${estGasUsd.toFixed(2)})${bridgeFeeUsd > 0 ? ` + cross-chain bridge (~$${bridgeFeeUsd.toFixed(2)})` : ""} is currently too high for this $${notionalUsd.toFixed(2)} trade. Bitrate's trading fee is only 0.08% ($${platformFeeUsd.toFixed(4)}) — the extra cost is charged by the blockchain network itself, not Bitrate. Please increase your swap amount or wait for lower gas.`,
        },
        { status: 400 }
      );
    }

    const feeSharePct = (totalEstimatedFeeUsd / notionalUsd) * 100;
    const isGasSpike =
      estGasUsd >= Math.max(normalGasUsd * 1.8, normalGasUsd + 0.5) ||
      (chainId === 1 && estGasUsd >= 5);
    const bridgeNote =
      bridgeFeeUsd > 0 ? ` + ~$${bridgeFeeUsd.toFixed(2)} cross-chain bridge` : "";
    const feeWarning = isGasSpike
      ? `High network gas alert: Live ${rt.chain.name} gas is currently ~$${estGasUsd.toFixed(2)} (normally ~$${normalGasUsd.toFixed(2)})${bridgeNote}. Bitrate's own fee is still just 0.08% ($${platformFeeUsd.toFixed(4)}) — the extra charge goes directly to the blockchain network/bridge due to congestion, not to Bitrate.`
      : feeSharePct >= 15
        ? `High network fee notice: Live ${rt.chain.name} gas (~$${estGasUsd.toFixed(2)})${bridgeNote} plus Bitrate's 0.08% fee ($${platformFeeUsd.toFixed(4)}) is ${feeSharePct.toFixed(1)}% of this $${notionalUsd.toFixed(2)} trade. Bitrate only keeps the 0.08% — network/bridge fees go to the blockchain.`
        : undefined;

    if (netBuyAmount > 0 && bridgeFeeUsd > 0) {
      netBuyAmount = Math.max(0, netBuyAmount - bridgeFeeUsd / buyPriceUsd);
      dexCostUsd = Number((estGasUsd + bridgeFeeUsd).toFixed(4));
    }

    if (netBuyAmount <= 0) {
      const netUsd = Math.max(0, notionalUsd - platformFeeUsd - estGasUsd - bridgeFeeUsd);
      const priceImpactPct = Math.min(1.5, Number((0.02 + notionalUsd / 2_500_000).toFixed(3)));
      const effectiveUsd = netUsd * (1 - priceImpactPct / 100);
      netBuyAmount = effectiveUsd / buyPriceUsd;
      dexCostUsd = Number((estGasUsd + bridgeFeeUsd).toFixed(4));
    }

    const formattedBuy = Number(netBuyAmount < 1 ? netBuyAmount.toFixed(6) : netBuyAmount.toFixed(4));
    const expiresAt = Date.now() + 25_000;
    const quoteId = `qt_${crypto.randomBytes(8).toString("hex")}`;
    const quoteToken = signSwapQuote({
      quoteId,
      sellSymbol: sellSym,
      buySymbol: buySym,
      sellAmount,
      netBuyAmount: formattedBuy,
      priceUsd: sellPriceUsd,
      bitrateFeeUsd: platformFeeUsd,
      dexCostUsd,
      chainId,
      expiresAt,
    });

    const quote: SwapQuote = {
      sellSymbol: sellSym,
      buySymbol: buySym,
      sellAmount: String(sellAmount),
      buyAmount: String(formattedBuy),
      executionPrice: buyPriceUsd / sellPriceUsd,
      platformFeeBps: FEE_BPS,
      platformFeeUsd,
      estimatedGasUsd: estGasUsd,
      bridgeFeeUsd: bridgeFeeUsd > 0 ? bridgeFeeUsd : undefined,
      feeWarning,
      priceImpactPct: mode === "0x-live" ? 0.04 : Math.min(1.5, Number((0.02 + notionalUsd / 2_500_000).toFixed(3))),
      routeLabel,
      mode,
      quoteToken,
      expiresAt,
      tx,
    };

    return NextResponse.json(quote);
  } catch {
    return NextResponse.json({ error: "Failed to calculate quote." }, { status: 500 });
  }
}
