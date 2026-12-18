import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "@/lib/server/auth";
import { isDatabaseConfigured } from "@/lib/server/db";
import { runAutoHedger } from "@/lib/server/hedger";
import { executeAtomicSpotTrade } from "@/lib/server/ledger";
import { checkRateLimit } from "@/lib/server/rate-limit";
import { getChainMode, isTurnkeyHotSignerReady } from "@/lib/server/turnkey";

export async function POST(req: NextRequest) {
  try {
    if (!isDatabaseConfigured()) {
      return NextResponse.json(
        { error: "DATABASE_URL not configured", persistence: "local-fallback" },
        { status: 503 }
      );
    }

    const session = await getServerSession();
    if (!session) {
      return NextResponse.json({ error: "Sign in with Google to trade." }, { status: 401 });
    }

    const rl = await checkRateLimit({
      key: `trade:${session.uid}`,
      limit: 30,
      windowSeconds: 60,
    });
    if (!rl.allowed) {
      return NextResponse.json(
        { error: `Too many trades. Retry in ${rl.retryAfterSeconds}s.` },
        { status: 429 }
      );
    }

    const body = (await req.json()) as {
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
    };

    const result = await executeAtomicSpotTrade({
      uid: session.uid,
      side: body.side,
      sellSymbol: body.sellSymbol,
      sellAmount: Number(body.sellAmount),
      buySymbol: body.buySymbol,
      buyAmount: Number(body.buyAmount),
      priceUsd: Number(body.priceUsd),
      feeUsd: body.feeUsd !== undefined ? Number(body.feeUsd) : undefined,
      chainName: body.chainName,
      quoteToken: body.quoteToken,
      coinId: body.coinId,
      sellContractAddress: body.sellContractAddress,
      buyContractAddress: body.buyContractAddress,
      dexChainId: body.dexChainId,
    });

    // Trigger instant sub-second delta-neutral hedging on Mainnet if net exposure >= $100
    let hedgeSummary: { hedgedCount: number; totalHedgedUsd: number } | undefined;
    if (
      getChainMode() === "mainnet" &&
      isTurnkeyHotSignerReady() &&
      Boolean(process.env.ZEROX_API_KEY?.trim())
    ) {
      const hRes = await runAutoHedger().catch(() => null);
      if (hRes && hRes.hedgedCount > 0) {
        hedgeSummary = { hedgedCount: hRes.hedgedCount, totalHedgedUsd: hRes.totalHedgedUsd };
      }
    }

    return NextResponse.json({
      ...result,
      hedgeSummary,
      persistence: "neon-postgres",
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Trade execution failed.";
    const status = message.startsWith("Insufficient") ? 400 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
