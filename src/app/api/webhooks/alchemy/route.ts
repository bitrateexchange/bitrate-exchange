import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { isDatabaseConfigured } from "@/lib/server/db";
import { resolveEvmTokenByAddress } from "@/lib/server/evm-tokens";
import { recordVerifiedDeposit } from "@/lib/server/ledger";
import { fetchServerLivePrices } from "@/lib/server/prices";

const ALCHEMY_NETWORK_TO_ID: Record<string, string> = {
  ETH_MAINNET: "erc20",
  ETH_SEPOLIA: "erc20",
  BNB_MAINNET: "bep20",
  BNB_TESTNET: "bep20",
  BASE_MAINNET: "base",
  BASE_SEPOLIA: "base",
  ARB_MAINNET: "arbitrum",
  ARB_SEPOLIA: "arbitrum",
  MATIC_MAINNET: "polygon",
  MATIC_AMOY: "polygon",
};

interface AlchemyActivity {
  fromAddress?: string;
  toAddress?: string;
  hash?: string;
  asset?: string;
  value?: number;
  category?: string;
  rawContract?: {
    address?: string;
    decimal?: number;
  };
}

interface AlchemyPayload {
  event?: {
    network?: string;
    activity?: AlchemyActivity[];
  };
}

/**
 * Production Alchemy Address Activity Webhook Endpoint:
 * Validates x-alchemy-signature HMAC-SHA256, resolves live USD value on the server,
 * enforces the $5 minimum anti-dust deposit rule, and credits Neon spot_balances atomically.
 */
export async function POST(req: NextRequest) {
  try {
    if (!isDatabaseConfigured()) {
      return NextResponse.json({ error: "DATABASE_URL is not configured." }, { status: 503 });
    }

    const signingKeys = (process.env.ALCHEMY_WEBHOOK_SIGNING_KEY || "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (signingKeys.length === 0) {
      return NextResponse.json(
        { error: "ALCHEMY_WEBHOOK_SIGNING_KEY is not configured." },
        { status: 503 }
      );
    }

    const rawBody = await req.text();
    const signature = req.headers.get("x-alchemy-signature") || "";
    const sigBuf = Buffer.from(signature);
    const valid = signingKeys.some((key) => {
      const expected = crypto.createHmac("sha256", key).update(rawBody).digest("hex");
      const expBuf = Buffer.from(expected);
      return sigBuf.length === expBuf.length && crypto.timingSafeEqual(sigBuf, expBuf);
    });
    if (!valid) {
      return NextResponse.json({ error: "Invalid Alchemy webhook signature." }, { status: 401 });
    }

    const payload = JSON.parse(rawBody) as AlchemyPayload;
    const activities = payload.event?.activity ?? [];
    const networkId = ALCHEMY_NETWORK_TO_ID[payload.event?.network || ""] || "base";

    if (activities.length === 0) {
      return NextResponse.json({ processed: 0, results: [] });
    }

    const resolvedAssets = await Promise.all(
      activities.map(async (act) => {
        if (act.rawContract?.address && /^0x[a-fA-F0-9]{40}$/.test(act.rawContract.address)) {
          const resolved = await resolveEvmTokenByAddress(networkId, act.rawContract.address).catch(
            () => null
          );
          if (resolved?.symbol) return resolved.symbol;
        }
        return (act.asset || "ETH").toUpperCase();
      })
    );

    const priceInputs = resolvedAssets
      .map((symbol) => ({ symbol }))
      .filter((x) => Boolean(x.symbol));
    const livePrices = await fetchServerLivePrices(priceInputs);

    const results: Array<{ txHash: string; credited: boolean; uid?: string; reason?: string }> = [];

    for (let i = 0; i < activities.length; i++) {
      const act = activities[i];
      if (!act.hash || !act.toAddress || !act.value || act.value <= 0) continue;
      const sym = resolvedAssets[i] || "ETH";
      const unitUsd = livePrices[sym] ?? (sym === "USDT" || sym === "USDC" ? 1 : 0);
      const usdValue = Number((act.value * unitUsd).toFixed(4));

      const out = await recordVerifiedDeposit({
        txHash: act.hash,
        networkId,
        depositAddress: act.toAddress,
        fromAddress: act.fromAddress,
        symbol: sym,
        amount: act.value,
        usdValue,
        confirmations: 12,
      });

      results.push({ txHash: act.hash, ...out });
    }

    return NextResponse.json({
      processed: results.length,
      creditedCount: results.filter((r) => r.credited).length,
      results,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to handle Alchemy webhook." },
      { status: 500 }
    );
  }
}
