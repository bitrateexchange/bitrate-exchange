import { NextResponse } from "next/server";
import { getCached, setCached } from "@/lib/cache";
import { FALLBACK_GLOBAL_STATS } from "@/lib/fallback-markets";
import type { GlobalMarketStats } from "@/lib/types";

const CACHE_KEY = "coingecko:global";

export async function GET() {
  const cached = await getCached<GlobalMarketStats>(CACHE_KEY);
  if (cached) {
    return NextResponse.json({ ...cached, source: "cached" });
  }

  try {
    const apiKey = process.env.COINGECKO_API_KEY;
    const headers: Record<string, string> = { Accept: "application/json" };
    if (apiKey) {
      headers["x-cg-demo-api-key"] = apiKey;
    }

    const res = await fetch("https://api.coingecko.com/api/v3/global", {
      headers,
      next: { revalidate: 60 },
    });

    if (!res.ok) {
      throw new Error(`CoinGecko global error: ${res.status}`);
    }

    const json = (await res.json()) as {
      data?: {
        total_market_cap?: { usd?: number };
        total_volume?: { usd?: number };
        market_cap_percentage?: { btc?: number; eth?: number };
        active_cryptocurrencies?: number;
        market_cap_change_percentage_24h_usd?: number;
      };
    };

    const data = json.data;
    if (!data) throw new Error("Missing global data");

    const stats: GlobalMarketStats = {
      totalMarketCapUsd: data.total_market_cap?.usd ?? FALLBACK_GLOBAL_STATS.totalMarketCapUsd,
      totalVolume24hUsd: data.total_volume?.usd ?? FALLBACK_GLOBAL_STATS.totalVolume24hUsd,
      btcDominance: data.market_cap_percentage?.btc ?? FALLBACK_GLOBAL_STATS.btcDominance,
      ethDominance: data.market_cap_percentage?.eth ?? FALLBACK_GLOBAL_STATS.ethDominance,
      activeCryptocurrencies: data.active_cryptocurrencies ?? FALLBACK_GLOBAL_STATS.activeCryptocurrencies,
      marketCapChange24h:
        data.market_cap_change_percentage_24h_usd ?? FALLBACK_GLOBAL_STATS.marketCapChange24h,
      source: "live",
    };

    await setCached(CACHE_KEY, stats, 60);
    return NextResponse.json(stats);
  } catch {
    return NextResponse.json(FALLBACK_GLOBAL_STATS);
  }
}
