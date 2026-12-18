/**
 * Server-authoritative spot price lookup (Binance REST + CoinGecko + DexScreener fallback).
 * Ensures spot trades and limit order matching never rely on untrusted client-supplied prices.
 */
export async function fetchServerLivePrices(
  orders: Array<{ symbol: string; coinId?: string; contractAddress?: string; dexChainId?: string }>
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

  // 3. DexScreener authoritative lookup for custom/on-chain tokens (e.g. ANET, meme/DEX pairs)
  const stillMissing = orders.filter((o) => !prices[o.symbol.toUpperCase()]);
  if (stillMissing.length > 0) {
    const seenSym = new Set<string>();
    await Promise.all(
      stillMissing.slice(0, 8).map(async (item) => {
        const sym = item.symbol.trim().toUpperCase();
        if (!sym || seenSym.has(sym)) return;
        seenSym.add(sym);

        const dexAddr =
          item.contractAddress?.trim() ||
          (item.coinId?.startsWith("dex-") ? item.coinId.split("-").slice(2).join("-") : "");
        const dexChain =
          item.dexChainId?.trim() ||
          (item.coinId?.startsWith("dex-") ? item.coinId.split("-")[1] : "");

        try {
          const url = dexAddr
            ? `https://api.dexscreener.com/latest/dex/tokens/${encodeURIComponent(dexAddr)}`
            : `https://api.dexscreener.com/latest/dex/search?q=${encodeURIComponent(sym)}`;
          const res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(5000) });
          if (!res.ok) return;
          const json = (await res.json()) as {
            pairs?: Array<{
              chainId?: string;
              priceUsd?: string;
              liquidity?: { usd?: number };
              baseToken?: { symbol?: string; address?: string };
            }>;
          };
          const pairs = (json.pairs ?? []).filter((p) => {
            const px = Number(p.priceUsd);
            if (!Number.isFinite(px) || px <= 0) return false;
            if (dexAddr) return true;
            return p.baseToken?.symbol?.trim().toUpperCase() === sym;
          });
          if (pairs.length === 0) return;
          const best = pairs.sort((a, b) => {
            const chainMatchA = dexChain && a.chainId === dexChain ? 1e12 : 0;
            const chainMatchB = dexChain && b.chainId === dexChain ? 1e12 : 0;
            return chainMatchB + (b.liquidity?.usd ?? 0) - (chainMatchA + (a.liquidity?.usd ?? 0));
          })[0];
          const px = Number(best?.priceUsd);
          if (Number.isFinite(px) && px > 0) {
            prices[sym] = px;
          }
        } catch {
          // Ignore DexScreener timeout
        }
      })
    );
  }

  return prices;
}
