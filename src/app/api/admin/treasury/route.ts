import crypto from "crypto";
import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";
import { rebalanceHotChainsProactive } from "@/lib/server/bridge";
import { isDatabaseConfigured } from "@/lib/server/db";
import { runAutoHedger } from "@/lib/server/hedger";
import {
  autoSweepPendingDeposits,
  getAdminTreasurySummary,
  listOpenLimitOrdersForMatch,
  markDepositSwept,
  matchOpenLimitOrders,
  rebalanceHotToColdSafe,
  sweepTreasuryProfit,
  syncAllUserAddressesToAlchemy,
  updateWithdrawalStatus,
} from "@/lib/server/ledger";
import { fetchServerLivePrices } from "@/lib/server/prices";
import { checkRateLimit, getClientIp } from "@/lib/server/rate-limit";

const ADMIN_COOKIE_NAME = "bitrate_admin_session";
const ADMIN_SESSION_TTL_SEC = 60 * 60 * 8; // 8 hours

function safeEquals(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && crypto.timingSafeEqual(ab, bb);
}

function signAdminCookie(secret: string): string {
  const exp = Math.floor(Date.now() / 1000) + ADMIN_SESSION_TTL_SEC;
  const payload = Buffer.from(JSON.stringify({ role: "founder", exp })).toString("base64url");
  const sig = crypto.createHmac("sha256", secret).update(`admin:${payload}`).digest("base64url");
  return `${payload}.${sig}`;
}

function verifyAdminCookie(token: string | undefined, secret: string): boolean {
  if (!token || !token.includes(".")) return false;
  const [payload, sig] = token.split(".");
  if (!payload || !sig) return false;
  const expected = crypto
    .createHmac("sha256", secret)
    .update(`admin:${payload}`)
    .digest("base64url");
  if (!safeEquals(sig, expected)) return false;
  try {
    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as {
      role?: string;
      exp?: number;
    };
    return parsed.role === "founder" && (parsed.exp ?? 0) > Math.floor(Date.now() / 1000);
  } catch {
    return false;
  }
}

async function isAuthorizedAdmin(req: NextRequest): Promise<{ ok: boolean; errorStatus?: number; error?: string }> {
  if (!isDatabaseConfigured()) {
    return { ok: false, errorStatus: 503, error: "DATABASE_URL is not configured." };
  }
  const adminSecret = process.env.ADMIN_API_SECRET?.trim();
  if (!adminSecret) {
    return { ok: false, errorStatus: 503, error: "ADMIN_API_SECRET is not configured." };
  }

  const auth = req.headers.get("authorization");
  if (auth && safeEquals(auth, `Bearer ${adminSecret}`)) {
    return { ok: true };
  }

  const store = await cookies();
  const token = store.get(ADMIN_COOKIE_NAME)?.value;
  if (verifyAdminCookie(token, adminSecret)) {
    return { ok: true };
  }

  return { ok: false, errorStatus: 401, error: "Unauthorized." };
}

export async function GET(req: NextRequest) {
  try {
    const auth = await isAuthorizedAdmin(req);
    if (!auth.ok) {
      return NextResponse.json({ error: auth.error }, { status: auth.errorStatus });
    }
    const summary = await getAdminTreasurySummary();
    return NextResponse.json(summary);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to inspect treasury." },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    if (!isDatabaseConfigured()) {
      return NextResponse.json({ error: "DATABASE_URL is not configured." }, { status: 503 });
    }
    const adminSecret = process.env.ADMIN_API_SECRET?.trim();
    if (!adminSecret) {
      return NextResponse.json({ error: "ADMIN_API_SECRET is not configured." }, { status: 503 });
    }

    const body = (await req.json()) as {
      action?: string;
      secret?: string;
      depositId?: number;
      sweepStatus?: "swept_to_hot" | "swept_to_cold_safe";
      sweepTxHash?: string;
      withdrawalId?: string;
      status?: "broadcasted" | "confirmed" | "failed";
      txHash?: string;
      symbol?: string;
      networkId?: string;
    };

    if (body.action === "logout") {
      const res = NextResponse.json({ ok: true });
      res.cookies.set({
        name: ADMIN_COOKIE_NAME,
        value: "",
        httpOnly: true,
        sameSite: "lax",
        secure: process.env.NODE_ENV === "production",
        path: "/",
        maxAge: 0,
      });
      return res;
    }

    if (body.action === "login") {
      const rl = await checkRateLimit({
        key: `adminlogin:${getClientIp(req)}`,
        limit: 5,
        windowSeconds: 900,
      });
      if (!rl.allowed) {
        return NextResponse.json(
          { error: `Too many admin login attempts. Retry in ${Math.ceil(rl.retryAfterSeconds / 60)} min.` },
          { status: 429 }
        );
      }
      const supplied = (body.secret || "").trim();
      if (!supplied || !safeEquals(supplied, adminSecret)) {
        return NextResponse.json({ error: "Invalid Admin Treasury secret." }, { status: 401 });
      }
      const summary = await getAdminTreasurySummary();
      const res = NextResponse.json(summary);
      res.cookies.set({
        name: ADMIN_COOKIE_NAME,
        value: signAdminCookie(adminSecret),
        httpOnly: true,
        sameSite: "lax",
        secure: process.env.NODE_ENV === "production",
        path: "/",
        maxAge: ADMIN_SESSION_TTL_SEC,
      });
      return res;
    }

    const auth = await isAuthorizedAdmin(req);
    if (!auth.ok) {
      return NextResponse.json({ error: auth.error }, { status: auth.errorStatus });
    }

    if (body.action === "sync_alchemy_addresses") {
      const res = await syncAllUserAddressesToAlchemy();
      const summary = await getAdminTreasurySummary();
      return NextResponse.json({
        syncedCount: res.addedCount,
        skippedReason: res.error,
        summary,
      });
    }

    if (body.action === "auto_sweep_deposits") {
      const res = await autoSweepPendingDeposits();
      const summary = await getAdminTreasurySummary();
      return NextResponse.json({
        sweptCount: res.sweptCount,
        skippedReason: res.skippedReason,
        summary,
      });
    }

    if (body.action === "run_auto_hedger") {
      const res = await runAutoHedger();
      const summary = await getAdminTreasurySummary();
      return NextResponse.json({
        hedgedCount: res.hedgedCount,
        totalHedgedUsd: res.totalHedgedUsd,
        skippedReason: res.skippedReason,
        summary,
      });
    }

    if (body.action === "rebalance_hot_chains") {
      const res = await rebalanceHotChainsProactive();
      const summary = await getAdminTreasurySummary();
      return NextResponse.json({
        bridgedCount: res.bridgedCount,
        skippedReason: res.reason,
        summary,
      });
    }

    if (body.action === "rebalance_hot_to_cold") {
      const res = await rebalanceHotToColdSafe();
      const summary = await getAdminTreasurySummary();
      return NextResponse.json({
        sweptCount: res.sweptCount,
        totalSweptUsd: res.totalSweptUsd,
        skippedReason: res.skippedReason,
        summary,
      });
    }

    if (body.action === "match_all_orders") {
      const openOrders = await listOpenLimitOrdersForMatch();
      const prices = await fetchServerLivePrices(openOrders);
      const { filledOrders } = await matchOpenLimitOrders({ livePricesBySymbol: prices });
      const summary = await getAdminTreasurySummary();
      return NextResponse.json({ filledCount: filledOrders.length, summary });
    }

    if (body.action === "mark_deposit_swept" && body.depositId && body.sweepStatus) {
      await markDepositSwept({
        depositId: Number(body.depositId),
        sweepStatus: body.sweepStatus,
        sweepTxHash: body.sweepTxHash,
      });
      const summary = await getAdminTreasurySummary();
      return NextResponse.json({ ok: true, summary });
    }

    if (body.action === "sweep_treasury_profit" && body.symbol) {
      const swept = await sweepTreasuryProfit({
        symbol: body.symbol,
        networkId: body.networkId,
      });
      const summary = await getAdminTreasurySummary();
      return NextResponse.json({ swept, summary });
    }

    if (body.action === "update_withdrawal" && body.withdrawalId && body.status) {
      await updateWithdrawalStatus({
        withdrawalId: body.withdrawalId,
        status: body.status,
        txHash: body.txHash,
      });
      const summary = await getAdminTreasurySummary();
      return NextResponse.json({ ok: true, summary });
    }

    return NextResponse.json({ error: "Unknown admin action." }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Admin action failed." },
      { status: 400 }
    );
  }
}
