import { NextRequest, NextResponse } from "next/server";

const GT_NETWORK_MAP: Record<string, string> = {
  ethereum: "eth",
  eth: "eth",
  bsc: "bsc",
  base: "base",
  arbitrum: "arbitrum",
  polygon: "polygon_pos",
  solana: "solana",
  avalanche: "avax",
  optimism: "optimism",
  fantom: "ftm",
  linea: "linea",
  blast: "blast",
  sui: "sui-network",
  ton: "ton",
};

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const dexChain = (searchParams.get("dexChain") || "").toLowerCase();
  const pairAddress = (searchParams.get("pairAddress") || "").trim();

  if (!dexChain || !pairAddress) {
    return NextResponse.json({ trades: [] });
  }

  const gtNet = GT_NETWORK_MAP[dexChain] ?? dexChain;
  try {
    const res = await fetch(
      `https://api.geckoterminal.com/api/v2/networks/${encodeURIComponent(
        gtNet
      )}/pools/${encodeURIComponent(pairAddress)}/trades`,
      { headers: { Accept: "application/json" }, cache: "no-store" }
    );
    if (!res.ok) return NextResponse.json({ trades: [] });

    const json = (await res.json()) as {
      data?: Array<{
        id: string;
        attributes?: {
          kind?: "buy" | "sell";
          block_timestamp?: string;
          volume_in_usd?: string;
          price_to_in_usd?: string;
          price_from_in_usd?: string;
          to_token_amount?: string;
          from_token_amount?: string;
        };
      }>;
    };

    const trades = (json.data ?? []).slice(0, 25).map((item, idx) => {
      const a = item.attributes ?? {};
      const isBuy = a.kind === "buy";
      const price = Number(isBuy ? a.price_to_in_usd : a.price_from_in_usd) || 0;
      const qty = Number(isBuy ? a.to_token_amount : a.from_token_amount) || 0;
      return {
        id: idx + 1,
        price,
        qty,
        time: a.block_timestamp ? new Date(a.block_timestamp).getTime() : Date.now(),
        isBuyerMaker: !isBuy,
      };
    });

    return NextResponse.json({ trades });
  } catch {
    return NextResponse.json({ trades: [] });
  }
}
