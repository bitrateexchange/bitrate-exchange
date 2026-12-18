import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "@/lib/server/auth";
import { isDatabaseConfigured } from "@/lib/server/db";
import { cancelAtomicLimitOrder, placeAtomicLimitOrder } from "@/lib/server/ledger";
import { checkRateLimit } from "@/lib/server/rate-limit";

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
      return NextResponse.json({ error: "Sign in with Google first." }, { status: 401 });
    }

    const rl = await checkRateLimit({
      key: `orders:${session.uid}`,
      limit: 30,
      windowSeconds: 60,
    });
    if (!rl.allowed) {
      return NextResponse.json(
        { error: `Too many limit orders. Retry in ${rl.retryAfterSeconds}s.` },
        { status: 429 }
      );
    }

    const body = (await req.json()) as {
      coinId: string;
      symbol: string;
      side: "BUY" | "SELL";
      limitPriceUsd: number;
      amountUsdt: number;
      tokenAmount: number;
    };

    const result = await placeAtomicLimitOrder({
      uid: session.uid,
      coinId: body.coinId,
      symbol: body.symbol,
      side: body.side,
      limitPriceUsd: Number(body.limitPriceUsd),
      amountUsdt: Number(body.amountUsdt),
      tokenAmount: Number(body.tokenAmount),
    });

    return NextResponse.json({ ...result, persistence: "neon-postgres" });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to place limit order.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    if (!isDatabaseConfigured()) {
      return NextResponse.json(
        { error: "DATABASE_URL not configured", persistence: "local-fallback" },
        { status: 503 }
      );
    }

    const session = await getServerSession();
    if (!session) {
      return NextResponse.json({ error: "Sign in required." }, { status: 401 });
    }

    const id = req.nextUrl.searchParams.get("id")?.trim();
    if (!id) {
      return NextResponse.json({ error: "Order id is required." }, { status: 400 });
    }

    const balances = await cancelAtomicLimitOrder(session.uid, id);
    return NextResponse.json({ balances, persistence: "neon-postgres" });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to cancel limit order." },
      { status: 400 }
    );
  }
}
