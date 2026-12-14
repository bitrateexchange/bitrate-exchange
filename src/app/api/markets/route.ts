import { NextResponse } from "next/server";
import { getCached, setCached } from "@/lib/cache";
import { FALLBACK_MARKETS } from "@/lib/fallback-markets";
import type { MarketCoin } from "@/lib/types";

interface MarketsPayload {
  coins: MarketCoin[];
  source: "live" | "cached" | "fallback";
  updatedAt: number;
}

interface BinanceTicker24h {
  symbol: string;
  lastPrice: string;
  priceChangePercent: string;
  highPrice: string;
  lowPrice: string;
  quoteVolume: string;
}

const CACHE_KEY = "markets:all-binance-cg:v4";
const CG_CACHE_KEY = "coingecko:metadata:v1";
const SKIP_SUFFIXES = ["UP", "DOWN", "BEAR", "BULL"];

async function fetchCoinGeckoMetadata(): Promise<MarketCoin[] | null> {
  const cachedCg = await getCached<MarketCoin[]>(CG_CACHE_KEY);
  if (cachedCg) return cachedCg;

  try {
    const apiKey = process.env.COINGECKO_API_KEY;
    const headers: Record<string, string> = { Accept: "application/json" };
    if (apiKey) headers["x-cg-demo-api-key"] = apiKey;

    const url =
      "https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&order=market_cap_desc&per_page=150&page=1&sparkline=true&price_change_percentage=1h,24h,7d";
    const res = await fetch(url, { headers, cache: "no-store" });
    if (!res.ok) return null;
    const data = (await res.json()) as MarketCoin[];
    if (Array.isArray(data) && data.length > 0) {
      // Cache CoinGecko metadata for 3 minutes (live prices overlay from Binance every 8s + WS)
      await setCached(CG_CACHE_KEY, data, 180);
      return data;
    }
    return null;
  } catch {
    return null;
  }
}

async function fetchBinanceUsdtList(): Promise<BinanceTicker24h[]> {
  try {
    const res = await fetch("https://data-api.binance.vision/api/v3/ticker/24hr", {
      cache: "no-store",
    });
    if (!res.ok) return [];
    const rows = (await res.json()) as BinanceTicker24h[];
    return rows.filter((r) => {
      if (!r.symbol.endsWith("USDT")) return false;
      const base = r.symbol.slice(0, -4);
      if (!base || Number(r.lastPrice) <= 0 || Number(r.quoteVolume) < 50_000) return false;
      return !SKIP_SUFFIXES.some((s) => base.endsWith(s) && base.length > s.length + 1);
    });
  } catch {
    return [];
  }
}

export async function GET() {
  const cached = await getCached<MarketsPayload>(CACHE_KEY);
  if (cached) {
    return NextResponse.json({ ...cached, source: "cached" });
  }

  const [cgResult, binanceList] = await Promise.all([
    fetchCoinGeckoMetadata(),
    fetchBinanceUsdtList(),
  ]);

  const baseCoins = cgResult ?? FALLBACK_MARKETS;
  const binanceBySymbol = new Map<string, BinanceTicker24h>();
  for (const row of binanceList) {
    const sym = row.symbol.slice(0, -4).toLowerCase();
    binanceBySymbol.set(sym, row);
  }

  const seenSymbols = new Set<string>();

  const mergedCoins: MarketCoin[] = baseCoins.map((coin) => {
    const sym = coin.symbol.toLowerCase();
    seenSymbols.add(sym);
    const bt = binanceBySymbol.get(sym);
    if (!bt) {
      return { ...coin, isBinanceListed: false };
    }

    const lastPrice = Number(bt.lastPrice);
    const pct24 = Number(bt.priceChangePercent);
    const high24 = Number(bt.highPrice);
    const low24 = Number(bt.lowPrice);
    const quoteVol = Number(bt.quoteVolume);

    return {
      ...coin,
      current_price: Number.isFinite(lastPrice) && lastPrice > 0 ? lastPrice : coin.current_price,
      price_change_percentage_24h: Number.isFinite(pct24)
        ? pct24
        : coin.price_change_percentage_24h,
      high_24h: Number.isFinite(high24) && high24 > 0 ? high24 : coin.high_24h,
      low_24h: Number.isFinite(low24) && low24 > 0 ? low24 : coin.low_24h,
      total_volume:
        Number.isFinite(quoteVol) && quoteVol > coin.total_volume ? quoteVol : coin.total_volume,
      isBinanceListed: true,
    };
  });

  const extraBinance = binanceList
    .filter((bt) => !seenSymbols.has(bt.symbol.slice(0, -4).toLowerCase()))
    .sort((a, b) => Number(b.quoteVolume) - Number(a.quoteVolume));

  let rankCursor = mergedCoins.length + 1;
  for (const bt of extraBinance) {
    const sym = bt.symbol.slice(0, -4).toLowerCase();
    const lastPrice = Number(bt.lastPrice);
    mergedCoins.push({
      id: `binance-${sym}`,
      symbol: sym,
      name: sym.toUpperCase(),
      image: "",
      current_price: lastPrice,
      market_cap: 0,
      market_cap_rank: rankCursor++,
      total_volume: Number(bt.quoteVolume) || 0,
      high_24h: Number(bt.highPrice) || lastPrice,
      low_24h: Number(bt.lowPrice) || lastPrice,
      price_change_percentage_1h_in_currency: 0,
      price_change_percentage_24h: Number(bt.priceChangePercent) || 0,
      price_change_percentage_7d_in_currency: 0,
      circulating_supply: 0,
      total_supply: null,
      max_supply: null,
      ath: Number(bt.highPrice) || lastPrice,
      isBinanceListed: true,
    });
  }

  const source: MarketsPayload["source"] =
    cgResult || binanceList.length > 0 ? "live" : "fallback";

  const payload: MarketsPayload = {
    coins: mergedCoins,
    source,
    updatedAt: Date.now(),
  };

  if (source === "live") {
    await setCached(CACHE_KEY, payload, 8);
  }

  return NextResponse.json(payload);
}
