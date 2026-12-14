/**
 * Server-authoritative spot price lookup (Binance REST + CoinGecko fallback).
 * Ensures limit order matching never relies on untrusted client-supplied prices.
 */
export async function fetchServerLivePrices(
  orders: Array<{ symbol: string; coinId?: string }>
): Promise<Record<string, number>> {
  const uniqueSymbols = Array.from(
    new Set(orders.map((o) => o.symbol.trim().toUpperCase()).filter(Boolean))
  );
  const prices: Record<string, number> = { USDT: 1, USDC: 1, DAI: 1, FDUSD: 1 };
  if (uniqueSymbols.length === 0) return prices;

  try {
    const res = await fetch("https://data-api.binance.vision/api/v3/ticker/price", {
      cache: "no-store",
      signal: AbortSignal.timeout(5000),
    });
    if (res.ok) {
      const rows = (await res.json()) as Array<{ symbol: string; price: string }>;
      const map = new Map<string, number>();
      for (const r of rows) {
        if (r.symbol.endsWith("USDT")) {
          const base = r.symbol.slice(0, -4);
          const p = Number(r.price);
          if (Number.isFinite(p) && p > 0) map.set(base, p);
        }
      }
      for (const sym of uniqueSymbols) {
        if (map.has(sym)) {
          prices[sym] = map.get(sym)!;
        }
      }
    }
  } catch {
    // Fallback below for missing symbols
  }

  const missing = orders.filter((o) => !prices[o.symbol.toUpperCase()] && o.coinId);
  const missingIds = Array.from(
    new Set(
      missing
        .map((m) => m.coinId!)
        .filter((id) => !id.startsWith("dex-"))
    )
  );

  if (missingIds.length > 0) {
    try {
      const res = await fetch(
        `https://api.coingecko.com/api/v3/simple/price?ids=${encodeURIComponent(missingIds.join(","))}&vs_currencies=usd`,
        { cache: "no-store", signal: AbortSignal.timeout(5000) }
      );
      if (res.ok) {
        const json = (await res.json()) as Record<string, { usd?: number }>;
        for (const m of missing) {
          const usd = m.coinId ? json[m.coinId]?.usd : undefined;
          if (usd && Number.isFinite(usd) && usd > 0) {
            prices[m.symbol.toUpperCase()] = usd;
          }
        }
      }
    } catch {
      // Ignore fallback failures
    }
  }

  return prices;
}
