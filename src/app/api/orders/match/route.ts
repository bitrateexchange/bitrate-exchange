import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "@/lib/server/auth";
import { isDatabaseConfigured } from "@/lib/server/db";
import {
  getUserSnapshotByUid,
  listOpenLimitOrdersForMatch,
  matchOpenLimitOrders,
} from "@/lib/server/ledger";
import { fetchServerLivePrices } from "@/lib/server/prices";

function isValidAdminBearer(req: NextRequest): boolean {
  const adminSecret = process.env.ADMIN_API_SECRET?.trim();
  const auth = req.headers.get("authorization");
  if (!adminSecret || !auth) return false;
  const expected = `Bearer ${adminSecret}`;
  const a = Buffer.from(auth);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/**
 * Limit Order Auto-Matcher:
 * Uses server-fetched live market prices (never trusting client prices) to fill open BUY/SELL orders.
 */
export async function POST(req: NextRequest) {
  try {
    if (!isDatabaseConfigured()) {
      return NextResponse.json(
        { error: "DATABASE_URL not configured", persistence: "local-fallback" },
        { status: 503 }
      );
    }

    const isAdmin = isValidAdminBearer(req);
    let targetUid: string | undefined;

    if (!isAdmin) {
      const session = await getServerSession();
      if (!session) {
        return NextResponse.json({ error: "Sign in required." }, { status: 401 });
      }
      targetUid = session.uid;
    }

    const candidates = await listOpenLimitOrdersForMatch(targetUid);
    if (candidates.length === 0) {
      return NextResponse.json({
        filledCount: 0,
        filledOrders: [],
        tradesCreated: [],
        persistence: "neon-postgres",
      });
    }

    const livePrices = await fetchServerLivePrices(candidates);
    const { filledOrders, tradesCreated } = await matchOpenLimitOrders({
      uid: targetUid,
      livePricesBySymbol: livePrices,
    });

    if (targetUid && filledOrders.length > 0) {
      const snapshot = await getUserSnapshotByUid(targetUid);
      return NextResponse.json({
        filledCount: filledOrders.length,
        filledOrders,
        tradesCreated,
        balances: snapshot.balances,
        trades: snapshot.trades,
        limitOrders: snapshot.limitOrders,
        persistence: "neon-postgres",
      });
    }

    return NextResponse.json({
      filledCount: filledOrders.length,
      filledOrders,
      tradesCreated,
      persistence: "neon-postgres",
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to run limit order matcher." },
      { status: 500 }
    );
  }
}
