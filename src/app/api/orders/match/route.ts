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

function safeEquals(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && crypto.timingSafeEqual(ab, bb);
}

function isValidCronOrAdminAuth(req: NextRequest): boolean {
  const auth = req.headers.get("authorization")?.trim();
  const headerSecret = req.headers.get("x-cron-secret")?.trim();
  const secrets = [process.env.CRON_SECRET?.trim(), process.env.ADMIN_API_SECRET?.trim()].filter(
    (s): s is string => Boolean(s)
  );
  for (const secret of secrets) {
    if (auth && safeEquals(auth, `Bearer ${secret}`)) return true;
    if (headerSecret && safeEquals(headerSecret, secret)) return true;
  }
  return false;
}

async function runOrderMatch(req: NextRequest, requireAuthHeaderOnly: boolean) {
  try {
    if (!isDatabaseConfigured()) {
      return NextResponse.json(
        { error: "DATABASE_URL not configured", persistence: "local-fallback" },
        { status: 503 }
      );
    }

    const isCronOrAdmin = isValidCronOrAdminAuth(req);
    let targetUid: string | undefined;

    if (!isCronOrAdmin) {
      if (requireAuthHeaderOnly) {
        return NextResponse.json({ error: "Unauthorized cron trigger." }, { status: 401 });
      }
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

/**
 * Limit Order Auto-Matcher (1-minute cron GET or interactive POST):
 * Uses server-fetched live market prices (never trusting client prices) to fill open BUY/SELL orders.
 */
export async function GET(req: NextRequest) {
  return runOrderMatch(req, true);
}

export async function POST(req: NextRequest) {
  return runOrderMatch(req, false);
}
