import { NextRequest, NextResponse } from "next/server";
import { getNetworksForCoin, isNetworkSupportedForCoin } from "@/lib/deposit-networks";
import { WITHDRAW_NETWORK_FEES } from "@/lib/fees";
import { checkRateLimit, getClientIp } from "@/lib/server/rate-limit";
import { calculateLiveWithdrawQuote } from "@/lib/server/withdraw-quote";

export async function POST(req: NextRequest) {
  try {
    const rl = await checkRateLimit({
      key: `wdquote:${getClientIp(req)}`,
      limit: 60,
      windowSeconds: 60,
    });
    if (!rl.allowed) {
      return NextResponse.json(
        { error: `Too many quote requests. Retry in ${rl.retryAfterSeconds}s.` },
        { status: 429 }
      );
    }
    const body = (await req.json()) as {
      symbol: string;
      networkId: string;
      amount: number;
      assetPriceUsd?: number;
    };

    const sym = (body.symbol || "").toUpperCase();
    const networkId = (body.networkId || "").trim();
    const amount = Number(body.amount || 0);

    if (!sym || !WITHDRAW_NETWORK_FEES[networkId]) {
      return NextResponse.json({ error: "Invalid asset or withdrawal network." }, { status: 400 });
    }
    if (!isNetworkSupportedForCoin(sym, networkId)) {
      const allowed = getNetworksForCoin(sym)
        .map((n) => n.shortName)
        .join(", ");
      return NextResponse.json(
        {
          error: `${sym} withdrawals are not supported on ${WITHDRAW_NETWORK_FEES[networkId].shortName}. Supported: ${allowed}.`,
        },
        { status: 400 }
      );
    }

    const quote = await calculateLiveWithdrawQuote({
      symbol: sym,
      networkId,
      amount: Number.isFinite(amount) && amount > 0 ? amount : 0,
      clientAssetPriceUsd: body.assetPriceUsd ? Number(body.assetPriceUsd) : undefined,
    });

    return NextResponse.json(quote);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to quote live withdrawal fee." },
      { status: 500 }
    );
  }
}
