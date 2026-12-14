"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { RefreshCw, Search, Star } from "lucide-react";
import { formatCompactNumber, formatPercent } from "@/lib/format";
import type { GlobalMarketStats, MarketCoin } from "@/lib/types";
import { useBinanceAllTickers } from "@/lib/useBinanceAllTickers";
import { useMarketsList } from "@/lib/useMarketsList";
import { CoinIcon } from "./CoinIcon";
import { usePreferences } from "./PreferencesContext";
import { Sparkline } from "./Sparkline";

type FilterTab = "favorites" | "top100" | "all" | "gainers" | "losers" | "defi" | "stables";

const DEFI_IDS = new Set([
  "uniswap",
  "aave",
  "chainlink",
  "maker",
  "lido-dao",
  "arbitrum",
  "optimism",
  "pendle",
  "ethena",
  "jupiter-exchange-solana",
  "raydium",
  "curve-dao-token",
]);

const STABLE_SYMBOLS = new Set(["usdt", "usdc", "dai", "fdusd", "usde", "tusd", "pyusd"]);

function looksLikeAddress(q: string): boolean {
  const s = q.trim();
  return /^0x[a-fA-F0-9]{12,42}$/.test(s) || /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s);
}

export function MarketsDashboard() {
  const { formatMoney, formatCompactMoney, favorites, toggleFavorite, isFavorite, t } =
    usePreferences();
  const { coins, loading, refresh } = useMarketsList();
  const [globalStats, setGlobalStats] = useState<GlobalMarketStats | null>(null);
  const [search, setSearch] = useState("");
  const [dexResults, setDexResults] = useState<MarketCoin[]>([]);
  const [dexSearching, setDexSearching] = useState(false);
  const [tab, setTab] = useState<FilterTab>("top100");
  const [sortBy, setSortBy] = useState<"rank" | "price" | "change24h" | "volume">("rank");
  const [sortAsc, setSortAsc] = useState(true);

  // Real-time ~0.8s WebSocket ticker stream across all Binance USDT pairs
  const liveTickers = useBinanceAllTickers();

  const loadData = async () => {
    await refresh(true);
    try {
      const gRes = await fetch("/api/global");
      if (gRes.ok) {
        setGlobalStats((await gRes.json()) as GlobalMarketStats);
      }
    } catch {
      // Ignore
    }
  };

  useEffect(() => {
    const loadGlobal = async () => {
      try {
        const gRes = await fetch("/api/global");
        if (gRes.ok) setGlobalStats((await gRes.json()) as GlobalMarketStats);
      } catch {
        // Ignore
      }
    };
    void loadGlobal();
    const timer = setInterval(() => void loadGlobal(), 60_000);
    return () => clearInterval(timer);
  }, []);

  // Merge live WebSocket prices into coin list automatically
  const liveCoins = useMemo(() => {
    return coins.map((c) => {
      const lt = liveTickers[c.symbol.toUpperCase()];
      if (!lt) return c;
      return {
        ...c,
        current_price: lt.price,
        price_change_percentage_24h: lt.change24h,
        high_24h: lt.high24h,
        low_24h: lt.low24h,
        total_volume: lt.volume24h > c.total_volume ? lt.volume24h : c.total_volume,
      };
    });
  }, [coins, liveTickers]);

  // Automatic DexScreener token contract address lookup when pasting an address or searching obscure tokens
  useEffect(() => {
    const q = search.trim();
    if (!q || (!looksLikeAddress(q) && q.length < 3)) {
      setDexResults([]);
      return;
    }

    const localMatches = liveCoins.filter(
      (c) =>
        c.name.toLowerCase().includes(q.toLowerCase()) ||
        c.symbol.toLowerCase().includes(q.toLowerCase()) ||
        c.contractAddress?.toLowerCase() === q.toLowerCase()
    );

    if (!looksLikeAddress(q) && localMatches.length > 0) {
      setDexResults([]);
      return;
    }

    let cancelled = false;
    const timer = setTimeout(async () => {
      setDexSearching(true);
      try {
        const res = await fetch(`/api/token-lookup?q=${encodeURIComponent(q)}`);
        if (res.ok && !cancelled) {
          const json = (await res.json()) as { tokens: MarketCoin[] };
          setDexResults(json.tokens ?? []);
        }
      } finally {
        if (!cancelled) setDexSearching(false);
      }
    }, 280);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [liveCoins, search]);

  const hotCoins = useMemo(() => liveCoins.slice(0, 3), [liveCoins]);
  const topGainers = useMemo(
    () =>
      [...liveCoins]
        .filter((c) => !STABLE_SYMBOLS.has(c.symbol.toLowerCase()) && c.total_volume > 1_000_000)
        .sort((a, b) => (b.price_change_percentage_24h ?? 0) - (a.price_change_percentage_24h ?? 0))
        .slice(0, 3),
    [liveCoins]
  );
  const topVolume = useMemo(
    () =>
      [...liveCoins]
        .filter((c) => !STABLE_SYMBOLS.has(c.symbol.toLowerCase()))
        .sort((a, b) => b.total_volume - a.total_volume)
        .slice(0, 3),
    [liveCoins]
  );

  const filteredCoins = useMemo(() => {
    const q = search.trim().toLowerCase();

    if (q && looksLikeAddress(q)) {
      return dexResults;
    }

    let baseList = liveCoins;
    if (!q && tab === "top100") {
      baseList = liveCoins.slice(0, 100);
    }

    let list = baseList.filter((c) => {
      if (q && !c.name.toLowerCase().includes(q) && !c.symbol.toLowerCase().includes(q)) {
        return false;
      }
      if (tab === "favorites") return favorites.includes(c.id);
      if (tab === "gainers") return (c.price_change_percentage_24h ?? 0) > 0;
      if (tab === "losers") return (c.price_change_percentage_24h ?? 0) < 0;
      if (tab === "defi") return DEFI_IDS.has(c.id);
      if (tab === "stables") return STABLE_SYMBOLS.has(c.symbol.toLowerCase());
      return true;
    });

    list = [...list].sort((a, b) => {
      let diff = 0;
      if (sortBy === "rank") diff = (a.market_cap_rank ?? 9999) - (b.market_cap_rank ?? 9999);
      if (sortBy === "price") diff = a.current_price - b.current_price;
      if (sortBy === "change24h")
        diff = (a.price_change_percentage_24h ?? 0) - (b.price_change_percentage_24h ?? 0);
      if (sortBy === "volume") diff = a.total_volume - b.total_volume;
      return sortAsc ? diff : -diff;
    });

    if (list.length === 0 && dexResults.length > 0) {
      return dexResults;
    }
    return list;
  }, [dexResults, favorites, liveCoins, search, tab, sortBy, sortAsc]);

  const toggleSort = (col: "rank" | "price" | "change24h" | "volume") => {
    if (sortBy === col) {
      setSortAsc(!sortAsc);
    } else {
      setSortBy(col);
      setSortAsc(col === "rank");
    }
  };

  return (
    <div className="space-y-4">
      {/* Top Row: Markets Title + Search Bar (Matches Binance Markets Top Row) */}
      <div className="flex flex-col gap-2.5 rounded-md border border-[#2b3139] bg-[#181a20] p-3 sm:flex-row sm:items-center sm:justify-between sm:px-4 sm:py-2.5">
        <div className="flex items-center justify-between gap-2">
          <h1 className="text-sm font-bold text-[#eaecef] sm:text-base">{t("overview")}</h1>
          <div className="flex items-center gap-2 sm:hidden">
            <span className="text-[11px] text-[#848e9c] tabular-nums">
              {liveCoins.length} pairs
            </span>
            <button
              onClick={() => void loadData()}
              className="rounded border border-[#2b3139] bg-[#0b0e11] p-1 text-[#848e9c] hover:text-[#eaecef]"
              title="Refresh market list"
              aria-label="Refresh market list"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            </button>
          </div>
        </div>

        <div className="flex flex-1 items-center justify-end gap-2">
          <div className="relative w-full sm:max-w-sm">
            <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#848e9c]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search coin, ticker, or paste 0x / Solana address"
              className="w-full rounded border border-[#2b3139] bg-[#0b0e11] py-1.5 pl-8 pr-3 text-xs text-[#eaecef] placeholder-[#848e9c] focus:border-[#f0b90b] focus:outline-none sm:text-sm"
            />
          </div>
          <button
            onClick={() => void loadData()}
            className="hidden shrink-0 rounded border border-[#2b3139] bg-[#0b0e11] p-1.5 text-[#848e9c] hover:text-[#eaecef] sm:inline-flex"
            title="Refresh market list"
            aria-label="Refresh market list"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          </button>
        </div>
      </div>

      {/* Category Tabs (Single-Line Binance Scrollable Strip) */}
      <div className="rounded-t-md border border-b-0 border-[#2b3139] bg-[#181a20] px-3 pt-2.5 sm:px-4">
        <div className="no-scrollbar flex flex-nowrap items-center gap-5 overflow-x-auto whitespace-nowrap text-xs font-semibold sm:text-sm">
          {(
            [
              ["favorites", `★ Favorites (${favorites.length})`],
              ["all", `All Coins (${liveCoins.length || "..."})`],
              ["top100", "Top 100"],
              ["gainers", "Top Gainers"],
              ["losers", "Top Losers"],
              ["defi", "DeFi & L2"],
              ["stables", "Stablecoins"],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              onClick={() => setTab(key)}
              className={`shrink-0 border-b-2 pb-2.5 transition ${
                tab === key
                  ? "border-[#f0b90b] text-[#f0b90b]"
                  : "border-transparent text-[#848e9c] hover:text-[#eaecef]"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Markets Table */}
      <div className="!mt-0 overflow-hidden rounded-b-md border border-[#2b3139] bg-[#181a20]">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-[#2b3139] bg-[#0b0e11]/60 text-xs font-medium text-[#848e9c]">
              <tr>
                <th
                  onClick={() => toggleSort("rank")}
                  className="cursor-pointer px-4 py-2.5 hover:text-[#eaecef]"
                >
                  #
                </th>
                <th className="px-4 py-2.5">Name</th>
                <th
                  onClick={() => toggleSort("price")}
                  className="cursor-pointer px-4 py-2.5 text-right hover:text-[#eaecef]"
                >
                  Price
                </th>
                <th className="hidden px-4 py-2.5 text-right md:table-cell">1h %</th>
                <th
                  onClick={() => toggleSort("change24h")}
                  className="cursor-pointer px-4 py-2.5 text-right hover:text-[#eaecef]"
                >
                  24h Change
                </th>
                <th className="hidden px-4 py-2.5 text-right lg:table-cell">7d %</th>
                <th
                  onClick={() => toggleSort("volume")}
                  className="hidden cursor-pointer px-4 py-2.5 text-right xl:table-cell hover:text-[#eaecef]"
                >
                  24h Volume
                </th>
                <th className="hidden px-4 py-2.5 text-right sm:table-cell">Market Cap</th>
                <th className="hidden px-4 py-2.5 text-right xl:table-cell">Circulating</th>
                <th className="hidden px-4 py-2.5 text-center lg:table-cell">7D Trend</th>
                <th className="px-4 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#2b3139]/60">
              {loading && coins.length === 0 ? (
                Array.from({ length: 10 }).map((_, idx) => (
                  <tr key={idx} className="animate-pulse">
                    <td colSpan={11} className="px-4 py-3.5">
                      <div className="h-4 w-full rounded bg-[#1e2329]" />
                    </td>
                  </tr>
                ))
              ) : dexSearching ? (
                <tr>
                  <td colSpan={11} className="px-4 py-10 text-center text-xs text-[#848e9c]">
                    Searching on-chain DEX pools for token address...
                  </td>
                </tr>
              ) : filteredCoins.length === 0 ? (
                <tr>
                  <td colSpan={11} className="px-4 py-10 text-center text-xs text-[#848e9c]">
                    No coins found. Try pasting a valid EVM (0x...) or Solana token contract address.
                  </td>
                </tr>
              ) : (
                filteredCoins.map((coin) => {
                  const ch1h = coin.price_change_percentage_1h_in_currency ?? 0;
                  const ch24 = coin.price_change_percentage_24h ?? 0;
                  const ch7d = coin.price_change_percentage_7d_in_currency ?? 0;

                  const tradeHref = coin.contractAddress
                    ? `/trade?address=${encodeURIComponent(coin.contractAddress)}&chain=${encodeURIComponent(coin.dexChainId || "ethereum")}`
                    : `/trade?coin=${encodeURIComponent(coin.id)}`;

                  const overviewHref = coin.contractAddress
                    ? tradeHref
                    : `/coin/${encodeURIComponent(coin.id)}`;

                  return (
                    <tr key={coin.id} className="transition hover:bg-[#1e2329]">
                      <td className="px-4 py-3 text-[#848e9c] tabular-nums">
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => toggleFavorite(coin.id)}
                            aria-label={`Favorite ${coin.symbol}`}
                            className="text-[#848e9c] hover:text-[#f0b90b]"
                          >
                            <Star
                              className="h-3.5 w-3.5"
                              fill={isFavorite(coin.id) ? "#f0b90b" : "none"}
                              color={isFavorite(coin.id) ? "#f0b90b" : "currentColor"}
                            />
                          </button>
                          <span>{coin.market_cap_rank}</span>
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <Link href={overviewHref} className="flex items-center gap-2.5 hover:opacity-90">
                          <CoinIcon src={coin.image} symbol={coin.symbol} size={24} />
                          <div>
                            <div className="flex items-center gap-1.5">
                              <span className="font-bold uppercase text-[#eaecef]">{coin.symbol}</span>
                              <span className="text-[11px] text-[#848e9c]">{coin.name}</span>
                              {coin.dexChainId && (
                                <span className="rounded bg-[#2b3139] px-1.5 py-0.5 text-[10px] uppercase text-[#f0b90b]">
                                  {coin.dexChainId}
                                </span>
                              )}
                            </div>
                          </div>
                        </Link>
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-semibold text-[#eaecef] tabular-nums">
                        {formatMoney(coin.current_price)}
                      </td>
                      <td
                        className={`hidden px-4 py-3 text-right font-mono tabular-nums md:table-cell ${
                          ch1h >= 0 ? "text-[#0ecb81]" : "text-[#f6465d]"
                        }`}
                      >
                        {formatPercent(ch1h)}
                      </td>
                      <td
                        className={`px-4 py-3 text-right font-mono font-semibold tabular-nums ${
                          ch24 >= 0 ? "text-[#0ecb81]" : "text-[#f6465d]"
                        }`}
                      >
                        {formatPercent(ch24)}
                      </td>
                      <td
                        className={`hidden px-4 py-3 text-right font-mono tabular-nums lg:table-cell ${
                          ch7d >= 0 ? "text-[#0ecb81]" : "text-[#f6465d]"
                        }`}
                      >
                        {formatPercent(ch7d)}
                      </td>
                      <td className="hidden px-4 py-3 text-right font-mono text-[#eaecef] tabular-nums xl:table-cell">
                        {formatCompactMoney(coin.total_volume)}
                      </td>
                      <td className="hidden px-4 py-3 text-right font-mono text-[#eaecef] tabular-nums sm:table-cell">
                        {coin.market_cap > 0 ? formatCompactMoney(coin.market_cap) : "—"}
                      </td>
                      <td className="hidden px-4 py-3 text-right font-mono text-[#848e9c] tabular-nums xl:table-cell">
                        {coin.circulating_supply > 0 ? (
                          <>
                            {formatCompactNumber(coin.circulating_supply)}{" "}
                            <span className="uppercase">{coin.symbol}</span>
                          </>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td className="hidden px-4 py-1.5 lg:table-cell">
                        <div className="flex justify-center">
                          <Sparkline prices={coin.sparkline_in_7d?.price} positive={ch7d >= 0} />
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-2.5">
                          <Link
                            href={overviewHref}
                            className="text-[#848e9c] hover:text-[#eaecef]"
                          >
                            Overview
                          </Link>
                          <Link
                            href={tradeHref}
                            className="font-semibold text-[#f0b90b] hover:underline"
                          >
                            Trade
                          </Link>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Global Market Summary & 3-Panel Highlight Strip (below Search & Coins Table so Search is instant) */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-[#2b3139] bg-[#181a20] px-4 py-2.5 text-xs">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-1">
          <div>
            <span className="text-[#848e9c]">Market Cap: </span>
            <span className="font-semibold text-[#eaecef] tabular-nums">
              {globalStats ? formatCompactMoney(globalStats.totalMarketCapUsd) : "—"}
            </span>
            {globalStats && (
              <span
                className={`ml-1 font-medium ${
                  globalStats.marketCapChange24h >= 0 ? "text-[#0ecb81]" : "text-[#f6465d]"
                }`}
              >
                {formatPercent(globalStats.marketCapChange24h)}
              </span>
            )}
          </div>
          <div>
            <span className="text-[#848e9c]">24h Vol: </span>
            <span className="font-semibold text-[#eaecef] tabular-nums">
              {globalStats ? formatCompactMoney(globalStats.totalVolume24hUsd) : "—"}
            </span>
          </div>
          <div>
            <span className="text-[#848e9c]">BTC Dom: </span>
            <span className="font-semibold text-[#eaecef] tabular-nums">
              {globalStats ? `${globalStats.btcDominance.toFixed(1)}%` : "—"}
            </span>
          </div>
          <div>
            <span className="text-[#848e9c]">Listed Pairs: </span>
            <span className="font-semibold text-[#eaecef] tabular-nums">{liveCoins.length}</span>
          </div>
        </div>
      </div>

      <div className="grid gap-3 md:grid-cols-3">
        {[
          { title: "Hot Coins", rows: hotCoins },
          { title: "Top Gainer", rows: topGainers },
          { title: "Top Volume", rows: topVolume },
        ].map((box) => (
          <div key={box.title} className="rounded-md border border-[#2b3139] bg-[#181a20] p-3.5">
            <div className="mb-2.5 flex items-center justify-between text-xs font-semibold text-[#848e9c]">
              <span>{box.title}</span>
              <Link href="/trade" className="text-[11px] text-[#f0b90b] hover:underline">
                Spot →
              </Link>
            </div>
            <div className="space-y-1.5">
              {box.rows.map((c) => (
                <Link
                  key={c.id}
                  href={`/coin/${encodeURIComponent(c.id)}`}
                  className="flex items-center justify-between rounded px-1.5 py-1 text-xs hover:bg-[#1e2329]"
                >
                  <div className="flex items-center gap-2">
                    <CoinIcon src={c.image} symbol={c.symbol} size={18} />
                    <span className="font-semibold uppercase text-[#eaecef]">{c.symbol}</span>
                  </div>
                  <div className="flex items-center gap-3 font-mono tabular-nums">
                    <span className="text-[#eaecef]">{formatMoney(c.current_price)}</span>
                    <span
                      className={`w-16 text-right ${
                        (c.price_change_percentage_24h ?? 0) >= 0
                          ? "text-[#0ecb81]"
                          : "text-[#f6465d]"
                      }`}
                    >
                      {formatPercent(c.price_change_percentage_24h)}
                    </span>
                  </div>
                </Link>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
