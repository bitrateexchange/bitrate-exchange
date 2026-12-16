import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { rebalanceHotChainsProactive } from "@/lib/server/bridge";
import { isDatabaseConfigured } from "@/lib/server/db";
import { runAutoHedger } from "@/lib/server/hedger";
import {
  autoSweepPendingDeposits,
  pollNonEvmDeposits,
  rebalanceHotToColdSafe,
} from "@/lib/server/ledger";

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

/**
 * Automated 5-10 min Treasury Cron (/api/cron/rebalance):
 * 1) Sweeps pending EVM user deposits (sponsoring ERC-20 gas drips from Hot MPC)
 * 2) Runs Delta-Neutral Auto-Hedger when net unhedged exposure >= $100
 * 3) Bridges excess L2 float proactively to any low L2 hub (< $300 floor)
 * 4) Sweeps excess above HOT_HIGH_WATERMARK_USD down to COLD_VAULT_SAFE_ADDRESS
 */
async function handleRebalance(req: NextRequest) {
  try {
    if (!isDatabaseConfigured()) {
      return NextResponse.json({ error: "DATABASE_URL not configured." }, { status: 503 });
    }
    if (!isValidCronOrAdminAuth(req)) {
      return NextResponse.json({ error: "Unauthorized cron trigger." }, { status: 401 });
    }

    const nonEvmPoll = await pollNonEvmDeposits().catch((err) => ({
      scannedUsers: 0,
      creditedCount: 0,
      error: err instanceof Error ? err.message : "Poll skipped",
    }));
    const sweep = await autoSweepPendingDeposits();
    const hedge = await runAutoHedger();
    const bridge = await rebalanceHotChainsProactive();
    const overflow = await rebalanceHotToColdSafe();

    return NextResponse.json({
      ok: true,
      nonEvmPoll,
      sweep,
      hedge,
      bridge,
      overflow,
      timestamp: Date.now(),
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to run treasury rebalance." },
      { status: 500 }
    );
  }
}

export async function GET(req: NextRequest) {
  return handleRebalance(req);
}

export async function POST(req: NextRequest) {
  return handleRebalance(req);
}
