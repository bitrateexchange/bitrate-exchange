import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "@/lib/server/auth";
import { isDatabaseConfigured } from "@/lib/server/db";
import { executeAtomicSpotTrade } from "@/lib/server/ledger";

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
    });

    return NextResponse.json({
      ...result,
      persistence: "neon-postgres",
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Trade execution failed.";
    const status = message.startsWith("Insufficient") ? 400 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
