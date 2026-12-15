"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { MarketCoin } from "./types";

export function looksLikeTokenAddress(q: string): boolean {
  const s = q.trim();
  return /^0x[a-fA-F0-9]{12,42}$/.test(s) || /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s);
}

/**
 * Shared token search hook across Navbar, Markets, Spot Terminal, and Swap.
 * Uses a ref for `coins` so ~0.8s WebSocket ticker ticks never reset DexScreener
 * lookups or flicker "Resolving..." while users select a search result.
 */
export function useTokenSearch(params: {
  coins: MarketCoin[];
  query: string;
  enabled?: boolean;
  minLength?: number;
  debounceMs?: number;
}) {
  const { coins, query, enabled = true, minLength = 2, debounceMs = 240 } = params;
  const [dexTokens, setDexTokens] = useState<MarketCoin[]>([]);
  const [dexSearching, setDexSearching] = useState(false);

  const coinsRef = useRef(coins);
  coinsRef.current = coins;

  useEffect(() => {
    const q = query.trim();
    const isAddr = looksLikeTokenAddress(q);
    if (!enabled || !q || (!isAddr && q.length < minLength)) {
      setDexTokens([]);
      setDexSearching(false);
      return;
    }

    const ql = q.toLowerCase();
    const hasExactLocalSymbol = coinsRef.current.some((c) => c.symbol.toLowerCase() === ql);
    if (!isAddr && hasExactLocalSymbol) {
      setDexTokens([]);
      setDexSearching(false);
      return;
    }

    let cancelled = false;
    setDexSearching(true);
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/token-lookup?q=${encodeURIComponent(q)}`);
        if (res.ok && !cancelled) {
          const json = (await res.json()) as { tokens?: MarketCoin[] };
          setDexTokens(json.tokens ?? []);
        }
      } catch {
        if (!cancelled) setDexTokens([]);
      } finally {
        if (!cancelled) setDexSearching(false);
      }
    }, debounceMs);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [debounceMs, enabled, minLength, query]);

  const localMatches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q || looksLikeTokenAddress(q)) return [];
    const exact = coins.filter(
      (c) => c.symbol.toLowerCase() === q || c.name.toLowerCase() === q
    );
    const partial = coins.filter(
      (c) =>
        c.symbol.toLowerCase() !== q &&
        c.name.toLowerCase() !== q &&
        (c.symbol.toLowerCase().includes(q) || c.name.toLowerCase().includes(q))
    );
    return [...exact, ...partial];
  }, [coins, query]);

  const mergedResults = useMemo(() => {
    const q = query.trim();
    if (!q) return coins;
    if (looksLikeTokenAddress(q)) return dexTokens;
    const seen = new Set(localMatches.map((c) => c.symbol.toLowerCase()));
    const extraDex = dexTokens.filter((d) => !seen.has(d.symbol.toLowerCase()));
    return [...localMatches, ...extraDex];
  }, [coins, dexTokens, localMatches, query]);

  return { localMatches, dexTokens, mergedResults, dexSearching };
}
