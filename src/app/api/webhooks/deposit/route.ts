import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { isDatabaseConfigured } from "@/lib/server/db";
import { recordVerifiedDeposit } from "@/lib/server/ledger";

/**
 * Verified On-Chain Deposit Webhook Endpoint (Alchemy / QuickNode / Helius):
 * Credits user balances ONLY after authenticated webhook payload & $5 minimum check.
 */
export async function POST(req: NextRequest) {
  try {
    if (!isDatabaseConfigured()) {
      return NextResponse.json({ error: "DATABASE_URL is not configured." }, { status: 503 });
    }

    const secret = process.env.DEPOSIT_WEBHOOK_SECRET?.trim();
    if (!secret) {
      return NextResponse.json(
        { error: "DEPOSIT_WEBHOOK_SECRET is not configured on the server." },
        { status: 503 }
      );
    }

    const rawBody = await req.text();
    const authHeader = req.headers.get("authorization");
    const sigHeader = req.headers.get("x-bitrate-signature");

    const bearerOk = authHeader === `Bearer ${secret}`;
    const expectedHmac = crypto.createHmac("sha256", secret).update(rawBody).digest("hex");
    const hmacOk =
      Boolean(sigHeader) &&
      sigHeader!.length === expectedHmac.length &&
      crypto.timingSafeEqual(Buffer.from(sigHeader!), Buffer.from(expectedHmac));

    if (!bearerOk && !hmacOk) {
      return NextResponse.json({ error: "Unauthorized deposit webhook." }, { status: 401 });
    }

    const body = JSON.parse(rawBody) as {
      txHash: string;
      networkId: string;
      depositAddress: string;
      symbol: string;
      amount: number;
      usdValue: number;
      confirmations?: number;
      xrpTag?: string;
    };

    if (!body.txHash || !body.depositAddress || !body.symbol || !body.amount) {
      return NextResponse.json({ error: "Missing required deposit fields." }, { status: 400 });
    }

    const result = await recordVerifiedDeposit({
      txHash: body.txHash,
      networkId: body.networkId || "bep20",
      depositAddress: body.depositAddress,
      symbol: body.symbol,
      amount: Number(body.amount),
      usdValue: Number(body.usdValue ?? 0),
      confirmations: Number(body.confirmations ?? 12),
      xrpTag: body.xrpTag,
    });

    return NextResponse.json(result, { status: result.credited ? 200 : 202 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to process deposit webhook." },
      { status: 500 }
    );
  }
}
