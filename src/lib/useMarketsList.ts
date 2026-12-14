"use client";

import { useCallback, useEffect, useState } from "react";
import type { MarketCoin } from "./types";

let cachedCoins: MarketCoin[] | null = null;
let cachedAt = 0;
let inflight: Promise<MarketCoin[]> | null = null;

async function fetchSharedMarkets(force = false): Promise<MarketCoin[]> {
  const now = Date.now();
  if (!force && cachedCoins && now - cachedAt < 15_000) {
    return cachedCoins;
  }
  if (inflight) return inflight;

  inflight = (async () => {
    try {
      const res = await fetch("/api/markets");
      if (res.ok) {
        const json = (await res.json()) as { coins: MarketCoin[] };
        cachedCoins = json.coins ?? [];
        cachedAt = Date.now();
        return cachedCoins;
      }
      return cachedCoins ?? [];
    } finally {
      inflight = null;
    }
  })();

  return inflight;
}

export function useMarketsList() {
  const [coins, setCoins] = useState<MarketCoin[]>(() => cachedCoins ?? []);
  const [loading, setLoading] = useState<boolean>(() => !cachedCoins);

  const refresh = useCallback(async (force = false) => {
    if (!cachedCoins) setLoading(true);
    const list = await fetchSharedMarkets(force);
    setCoins(list);
    setLoading(false);
  }, []);

  useEffect(() => {
    void refresh(false);
  }, [refresh]);

  return { coins, loading, refresh };
}
