import { NextRequest, NextResponse } from "next/server";
import { getCached, setCached } from "@/lib/cache";
import type { CandlePoint } from "@/lib/types";

const INTERVAL_MAP: Record<
  string,
  { binance: string; cgDays: string; gtTf: "minute" | "hour" | "day"; gtAgg: number; limit: number }
> = {
  "1m": { binance: "1m", cgDays: "1", gtTf: "minute", gtAgg: 1, limit: 1000 },
  "5m": { binance: "5m", cgDays: "1", gtTf: "minute", gtAgg: 5, limit: 1000 },
  "15m": { binance: "15m", cgDays: "1", gtTf: "minute", gtAgg: 15, limit: 1000 },
  "30m": { binance: "30m", cgDays: "7", gtTf: "minute", gtAgg: 30, limit: 1000 },
  "1h": { binance: "1h", cgDays: "30", gtTf: "hour", gtAgg: 1, limit: 1000 },
  "4h": { binance: "4h", cgDays: "90", gtTf: "hour", gtAgg: 4, limit: 1000 },
  "1d": { binance: "1d", cgDays: "365", gtTf: "day", gtAgg: 1, limit: 1000 },
  "1w": { binance: "1w", cgDays: "max", gtTf: "day", gtAgg: 1, limit: 1000 },
  "1M": { binance: "1M", cgDays: "max", gtTf: "day", gtAgg: 1, limit: 1000 },
};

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

/**
 * Groups daily candles into Monday-aligned weeks (matching TradingView / Binance 1W)
 * or calendar months (matching 1M).
 */
function bucketDailyCandles(candles: CandlePoint[], mode: "1w" | "1M"): CandlePoint[] {
  const map = new Map<number, CandlePoint>();
  for (const c of candles) {
    let bucket: number;
    if (mode === "1w") {
      // Unix epoch 1970-01-01 was Thursday; offset by +3 days -> Monday 00:00 UTC alignment
      const d = new Date(c.time * 1000);
      const day = d.getUTCDay(); // 0=Sun..6=Sat
      const diffToMon = (day + 6) % 7;
      bucket = Math.floor(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - diffToMon) / 1000);
    } else {
      const d = new Date(c.time * 1000);
      bucket = Math.floor(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) / 1000);
    }

    const existing = map.get(bucket);
    if (!existing) {
      map.set(bucket, { ...c, time: bucket });
    } else {
      existing.high = Math.max(existing.high, c.high);
      existing.low = Math.min(existing.low, c.low);
      existing.close = c.close;
      existing.volume = (existing.volume ?? 0) + (c.volume ?? 0);
    }
  }
  return Array.from(map.values()).sort((a, b) => a.time - b.time);
}

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const symbol = (searchParams.get("symbol") || "BTC").toUpperCase().replace(/[^A-Z0-9]/g, "");
  const coinId = (searchParams.get("coinId") || "bitcoin").toLowerCase();
  const dexChain = (searchParams.get("dexChain") || "").toLowerCase();
  const pairAddress = (searchParams.get("pairAddress") || "").trim();
  const rawTf = searchParams.get("tf") || "1h";
  const tf = rawTf === "1M" ? "1M" : rawTf.toLowerCase();
  const cfg = INTERVAL_MAP[tf] ?? INTERVAL_MAP["1h"];
  const rawEndTime = Number(searchParams.get("endTime") || 0);
  const endTimeSec = Number.isFinite(rawEndTime) && rawEndTime > 0 ? Math.floor(rawEndTime) : 0;

  const cacheKey = `ohlc:v6:${symbol}:${coinId}:${dexChain}:${pairAddress}:${tf}:${endTimeSec || "latest"}`;
  const staleKey = `${cacheKey}:stale`;
  const cached = await getCached<{ candles: CandlePoint[]; source: string }>(cacheKey);
  if (cached) {
    return NextResponse.json(cached);
  }

  // 1. DEX Pool Token -> GeckoTerminal OHLCV (cached 60s + stale fallback to prevent 429s)
  if (dexChain && pairAddress) {
    const gtNet = GT_NETWORK_MAP[dexChain] ?? dexChain;
    try {
      const beforeParam = endTimeSec > 0 ? `&before_timestamp=${endTimeSec}` : "";
      const gtUrl = `https://api.geckoterminal.com/api/v2/networks/${encodeURIComponent(
        gtNet
      )}/pools/${encodeURIComponent(pairAddress)}/ohlcv/${cfg.gtTf}?aggregate=${cfg.gtAgg}&limit=${cfg.limit}&currency=usd${beforeParam}`;

      const res = await fetch(gtUrl, {
        headers: { Accept: "application/json" },
        cache: "no-store",
      });
      if (res.ok) {
        const json = (await res.json()) as {
          data?: { attributes?: { ohlcv_list?: Array<[number, number, number, number, number, number]> } };
        };
        const rawList = json.data?.attributes?.ohlcv_list ?? [];
        if (rawList.length > 0) {
          let candles: CandlePoint[] = rawList
            .map(([t, o, h, l, c, v]) => ({
              time: Number(t),
              open: Number(o),
              high: Number(h),
              low: Number(l),
              close: Number(c),
              volume: Number(v),
            }))
            .sort((a, b) => a.time - b.time);

          if (tf === "1w" || tf === "1M") {
            candles = bucketDailyCandles(candles, tf);
          }

          const payload = { candles, source: "geckoterminal-live" };
          await setCached(cacheKey, payload, endTimeSec > 0 ? 300 : 60);
          await setCached(staleKey, payload, 86400);
          return NextResponse.json(payload);
        }
      }
    } catch {
      // Fall through to stale cache
    }

    const stale = await getCached<{ candles: CandlePoint[]; source: string }>(staleKey);
    if (stale) {
      return NextResponse.json({ ...stale, source: "geckoterminal-cached" });
    }
  }

  // 2. Binance-listed pairs -> real Binance spot klines (up to 1000 bars + endTime historical pagination)
  if (!dexChain && !["USDT", "USDC", "FDUSD", "DAI"].includes(symbol)) {
    try {
      const binanceSymbol = `${symbol}USDT`;
      const endParam = endTimeSec > 0 ? `&endTime=${endTimeSec * 1000}` : "";
      const res = await fetch(
        `https://data-api.binance.vision/api/v3/klines?symbol=${binanceSymbol}&interval=${cfg.binance}&limit=${cfg.limit}${endParam}`,
        { cache: "no-store" }
      );
      if (res.ok) {
        const rows = (await res.json()) as Array<[number, string, string, string, string, string]>;
        if (Array.isArray(rows) && rows.length > 0) {
          const candles: CandlePoint[] = rows.map((r) => ({
            time: Math.floor(r[0] / 1000),
            open: Number(r[1]),
            high: Number(r[2]),
            low: Number(r[3]),
            close: Number(r[4]),
            volume: Number(r[5]),
          }));
          const payload = { candles, source: "binance-live" };
          await setCached(cacheKey, payload, endTimeSec > 0 ? 300 : tf === "1m" ? 5 : 20);
          return NextResponse.json(payload);
        }
      }
    } catch {
      // Fall through
    }
  }

  // 3. CoinGecko OHLC fallback for non-Binance coins (initial slice only)
  if (endTimeSec === 0 && !coinId.startsWith("dex-") && !coinId.startsWith("binance-")) {
    try {
      const apiKey = process.env.COINGECKO_API_KEY;
      const headers: Record<string, string> = { Accept: "application/json" };
      if (apiKey) headers["x-cg-demo-api-key"] = apiKey;

      const res = await fetch(
        `https://api.coingecko.com/api/v3/coins/${encodeURIComponent(coinId)}/ohlc?vs_currency=usd&days=${cfg.cgDays}`,
        { cache: "no-store", headers }
      );
      if (res.ok) {
        const rows = (await res.json()) as Array<[number, number, number, number, number]>;
        if (Array.isArray(rows) && rows.length > 0) {
          const candles: CandlePoint[] = rows.map((r) => ({
            time: Math.floor(r[0] / 1000),
            open: r[1],
            high: r[2],
            low: r[3],
            close: r[4],
          }));
          const payload = { candles, source: "coingecko-live" };
          await setCached(cacheKey, payload, 60);
          return NextResponse.json(payload);
        }
      }
    } catch {
      // Fall through
    }
  }

  return NextResponse.json({ candles: [], source: "unavailable" });
}
