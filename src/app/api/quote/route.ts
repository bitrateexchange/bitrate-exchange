import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { BITDECK_SPOT_FEE_BPS, MIN_DEPOSIT_USD } from "@/lib/fees";
import { COIN_NETWORK_MAP } from "@/lib/deposit-networks";
import { fetchServerLivePrices } from "@/lib/server/prices";
import { signSwapQuote } from "@/lib/server/quote-signer";
import { checkRateLimit, getClientIp } from "@/lib/server/rate-limit";
import { getChainMode, getEvmRuntimeConfig, ZEROX_NATIVE_SENTINEL } from "@/lib/server/turnkey";
import type { SwapQuote } from "@/lib/types";

const FEE_BPS = BITDECK_SPOT_FEE_BPS; // 8 bps = 0.08%

const GAS_ESTIMATE_BY_CHAIN: Record<number, number> = {
  1: 2.85,
  8453: 0.02,
  42161: 0.04,
  56: 0.08,
  137: 0.02,
};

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

    // Resolve authoritative prices on server only (never fall back to client-supplied prices)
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
    const netId = CHAIN_ID_TO_NET[chainId] || "base";
    const rt = getEvmRuntimeConfig(netId);
    const estGasUsd = GAS_ESTIMATE_BY_CHAIN[chainId] ?? 0.04;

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

    const platformFeeUsd = Number(((notionalUsd * FEE_BPS) / 10_000).toFixed(4));
    const totalEstimatedFeeUsd = Number((platformFeeUsd + estGasUsd).toFixed(4));
    if (notionalUsd - totalEstimatedFeeUsd < 0.5) {
      return NextResponse.json(
        {
          error: `Estimated network fee (~$${estGasUsd.toFixed(2)}) plus 0.08% trading fee (~$${platformFeeUsd.toFixed(4)}) is too high for this $${notionalUsd.toFixed(2)} trade on ${rt.chain.name}. Please increase your swap amount.`,
        },
        { status: 400 }
      );
    }

    const feeSharePct = (totalEstimatedFeeUsd / notionalUsd) * 100;
    const feeWarning =
      feeSharePct >= 15
        ? `High network fee warning: ~$${estGasUsd.toFixed(2)} ${rt.chain.name} gas + $${platformFeeUsd.toFixed(4)} fee is ${feeSharePct.toFixed(1)}% of this $${notionalUsd.toFixed(2)} trade. All fees are deducted from your output.`
        : undefined;

    if (netBuyAmount <= 0) {
      const netUsd = Math.max(0, notionalUsd - platformFeeUsd - estGasUsd);
      const priceImpactPct = Math.min(1.5, Number((0.02 + notionalUsd / 2_500_000).toFixed(3)));
      const effectiveUsd = netUsd * (1 - priceImpactPct / 100);
      netBuyAmount = effectiveUsd / buyPriceUsd;
      dexCostUsd = Number(estGasUsd.toFixed(4));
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
