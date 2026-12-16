import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "@/lib/server/auth";
import { isDatabaseConfigured } from "@/lib/server/db";
import { requestAtomicWithdrawal } from "@/lib/server/ledger";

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
      return NextResponse.json({ error: "Sign in with Google to withdraw." }, { status: 401 });
    }

    const body = (await req.json()) as {
      symbol: string;
      networkId: string;
      toAddress: string;
      amount: number;
      assetPriceUsd?: number;
      withdrawQuoteToken?: string;
    };

    const result = await requestAtomicWithdrawal({
      uid: session.uid,
      symbol: body.symbol,
      networkId: body.networkId,
      toAddress: body.toAddress,
      amount: Number(body.amount),
      assetPriceUsd: body.assetPriceUsd ? Number(body.assetPriceUsd) : undefined,
      withdrawQuoteToken: body.withdrawQuoteToken,
    });

    return NextResponse.json({ ...result, persistence: "neon-postgres" });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Withdrawal failed." },
      { status: 400 }
    );
  }
}
