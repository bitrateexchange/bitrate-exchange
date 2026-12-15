import { NextRequest, NextResponse } from "next/server";
import type { MarketCoin } from "@/lib/types";

interface DexScreenerPair {
  chainId: string;
  dexId: string;
  pairAddress: string;
  baseToken: {
    address: string;
    name: string;
    symbol: string;
  };
  priceUsd?: string;
  priceChange?: {
    h1?: number;
    h24?: number;
  };
  volume?: {
    h24?: number;
  };
  liquidity?: {
    usd?: number;
  };
  fdv?: number;
  marketCap?: number;
  info?: {
    imageUrl?: string;
  };
}

function isContractAddress(query: string): boolean {
  const q = query.trim();
  return /^0x[a-fA-F0-9]{40}$/.test(q) || /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(q);
}

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const query = (searchParams.get("q") || "").trim();

  if (!query) {
    return NextResponse.json({ tokens: [] });
  }

  try {
    const endpoint = isContractAddress(query)
      ? `https://api.dexscreener.com/latest/dex/tokens/${encodeURIComponent(query)}`
      : `https://api.dexscreener.com/latest/dex/search?q=${encodeURIComponent(query)}`;

    const res = await fetch(endpoint, { cache: "no-store" });
    if (!res.ok) {
      return NextResponse.json({ tokens: [] });
    }

    const data = (await res.json()) as { pairs?: DexScreenerPair[] };
    const pairs = Array.isArray(data.pairs) ? data.pairs : [];

    const isAddr = isContractAddress(query);
    // Deduplicate by baseToken.address + chainId, keeping highest liquidity pair
    const byToken = new Map<string, DexScreenerPair>();
    for (const pair of pairs) {
      if (!pair.baseToken?.address || !pair.priceUsd) continue;
      // Filter out absurd spam-length tickers unless searched directly by exact contract address
      if (!isAddr && (pair.baseToken.symbol.trim().length === 0 || pair.baseToken.symbol.trim().length > 16)) {
        continue;
      }
      const key = `${pair.chainId}:${pair.baseToken.address.toLowerCase()}`;
      const existing = byToken.get(key);
      if (!existing || (pair.liquidity?.usd ?? 0) > (existing.liquidity?.usd ?? 0)) {
        byToken.set(key, pair);
      }
    }

    const tokens: MarketCoin[] = Array.from(byToken.values())
      .sort((a, b) => {
        const scoreA = (a.info?.imageUrl ? 1e9 : 0) + (a.liquidity?.usd ?? 0);
        const scoreB = (b.info?.imageUrl ? 1e9 : 0) + (b.liquidity?.usd ?? 0);
        return scoreB - scoreA;
      })
      .slice(0, 12)
      .map((pair, idx) => {
        const price = Number(pair.priceUsd) || 0;
        return {
          id: `dex-${pair.chainId}-${pair.baseToken.address}`,
          symbol: pair.baseToken.symbol.toLowerCase(),
          name: pair.baseToken.name,
          image: pair.info?.imageUrl || "",
          current_price: price,
          market_cap: pair.marketCap ?? pair.fdv ?? 0,
          market_cap_rank: idx + 1,
          total_volume: pair.volume?.h24 ?? 0,
          high_24h: price,
          low_24h: price,
          price_change_percentage_1h_in_currency: pair.priceChange?.h1 ?? 0,
          price_change_percentage_24h: pair.priceChange?.h24 ?? 0,
          price_change_percentage_7d_in_currency: 0,
          circulating_supply: 0,
          total_supply: null,
          max_supply: null,
          ath: price,
          contractAddress: pair.baseToken.address,
          dexChainId: pair.chainId,
          dexId: pair.dexId,
          dexPairAddress: pair.pairAddress,
          liquidityUsd: pair.liquidity?.usd ?? 0,
          isBinanceListed: false,
        };
      });

    return NextResponse.json({ tokens });
  } catch {
    return NextResponse.json({ tokens: [] });
  }
}
