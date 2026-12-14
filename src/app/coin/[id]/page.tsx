"use client";

import React, { use, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ArrowRight, ChevronRight, ShieldCheck } from "lucide-react";
import { AreaPriceChart } from "@/components/AreaPriceChart";
import { CoinIcon } from "@/components/CoinIcon";
import { CoinInfoPanel } from "@/components/CoinInfoPanel";
import { usePreferences } from "@/components/PreferencesContext";
import { useWallet } from "@/components/WalletContext";
import { formatCompactNumber, formatPercent } from "@/lib/format";
import type { CandlePoint } from "@/lib/types";
import { useBinanceStream } from "@/lib/useBinanceStream";
import { useMarketsList } from "@/lib/useMarketsList";

function mergeCandles(existing: CandlePoint[], incoming: CandlePoint[]): CandlePoint[] {
  const map = new Map<number, CandlePoint>();
  for (const c of existing) map.set(c.time, c);
  for (const c of incoming) map.set(c.time, c);
  return Array.from(map.values()).sort((a, b) => a.time - b.time);
}

function BinanceCoinOverviewSkeleton() {
  return (
    <div className="space-y-5">
      {/* Breadcrumb skeleton */}
      <div className="flex items-center gap-2">
        <div className="binance-skeleton h-3.5 w-14 rounded" />
        <div className="binance-skeleton h-3.5 w-3 rounded" />
        <div className="binance-skeleton h-3.5 w-36 rounded" />
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        <div className="space-y-5 lg:col-span-8">
          {/* Header skeleton */}
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3.5">
              <div className="binance-skeleton h-11 w-11 rounded-full" />
              <div className="space-y-2">
                <div className="binance-skeleton h-5 w-44 rounded" />
                <div className="binance-skeleton h-8 w-56 rounded" />
              </div>
            </div>
            <div className="binance-skeleton h-9 w-40 rounded" />
          </div>

          {/* Chart card with Binance 4-bar gold equalizer animation */}
          <div className="rounded border border-[#2b3139] bg-[#181a20] p-4">
            <div className="mb-4 flex gap-2">
              <div className="binance-skeleton h-6 w-10 rounded" />
              <div className="binance-skeleton h-6 w-10 rounded" />
              <div className="binance-skeleton h-6 w-10 rounded" />
              <div className="binance-skeleton h-6 w-10 rounded" />
            </div>
            <div className="relative flex h-[340px] flex-col items-center justify-center rounded border border-[#2b3139]/60 bg-[#0b0e11]">
              <div className="flex items-end gap-1.5" aria-label="Loading market data">
                <span className="binance-bar h-7 w-1.5 rounded-sm bg-[#f0b90b]" style={{ animationDelay: "0ms" }} />
                <span className="binance-bar h-9 w-1.5 rounded-sm bg-[#f0b90b]" style={{ animationDelay: "140ms" }} />
                <span className="binance-bar h-6 w-1.5 rounded-sm bg-[#f0b90b]" style={{ animationDelay: "280ms" }} />
                <span className="binance-bar h-8 w-1.5 rounded-sm bg-[#f0b90b]" style={{ animationDelay: "420ms" }} />
              </div>
              <div className="mt-3 text-[11px] font-medium tracking-wide text-[#848e9c]">
                Syncing live market overview
              </div>
            </div>
          </div>

          {/* Stats skeleton */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {Array.from({ length: 4 }).map((_, idx) => (
              <div key={idx} className="rounded border border-[#2b3139] bg-[#181a20] p-3.5 space-y-2">
                <div className="binance-skeleton h-3 w-20 rounded" />
                <div className="binance-skeleton h-5 w-24 rounded" />
              </div>
            ))}
          </div>
        </div>

        {/* Right card skeleton */}
        <div className="lg:col-span-4">
          <div className="space-y-4 rounded border border-[#2b3139] bg-[#181a20] p-5">
            <div className="flex justify-between border-b border-[#2b3139] pb-3">
              <div className="binance-skeleton h-4 w-20 rounded" />
              <div className="binance-skeleton h-4 w-28 rounded" />
            </div>
            <div className="binance-skeleton h-20 w-full rounded" />
            <div className="binance-skeleton h-20 w-full rounded" />
            <div className="binance-skeleton h-11 w-full rounded" />
          </div>
        </div>
      </div>
    </div>
  );
}

export default function CoinOverviewPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const coinId = decodeURIComponent(id);

  const { formatMoney, formatCompactMoney } = usePreferences();
  const { address, sandboxBalances, openWalletModal, executeSpotTrade } = useWallet();
  const { coins } = useMarketsList();
  const [candlesState, setCandlesState] = useState<{
    key: string;
    candles: CandlePoint[];
    hasMore: boolean;
  }>({ key: "", candles: [], hasMore: true });
  const [loadingOlder, setLoadingOlder] = useState(false);
  const loadingOlderRef = useRef(false);
  const [tf, setTf] = useState<"15m" | "1h" | "4h" | "1d">("1d");
  const [spendUsdt, setSpendUsdt] = useState("100");
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const coin = useMemo(
    () =>
      coins.find((c) => c.id === coinId) ??
      coins.find((c) => c.symbol.toLowerCase() === coinId.toLowerCase()) ??
      null,
    [coinId, coins]
  );

  const stream = useBinanceStream(coin?.symbol);
  const livePrice = stream.livePrice ?? coin?.current_price ?? 0;
  const currentSeriesKey = `${coin?.id ?? ""}:${tf}`;

  useEffect(() => {
    if (!coin) return;
    let cancelled = false;
    const reqKey = `${coin.id}:${tf}`;

    const loadChart = async (isInitial: boolean) => {
      const q = new URLSearchParams({
        symbol: coin.symbol.toUpperCase(),
        coinId: coin.id,
        tf,
      });
      const res = await fetch(`/api/ohlc?${q.toString()}`);
      if (res.ok && !cancelled) {
        const json = (await res.json()) as { candles: CandlePoint[] };
        const incoming = json.candles ?? [];
        setCandlesState((prev) => {
          if (isInitial || prev.key !== reqKey) {
            return { key: reqKey, candles: incoming, hasMore: incoming.length >= 200 };
          }
          return {
            ...prev,
            candles: mergeCandles(prev.candles, incoming),
          };
        });
      }
    };

    void loadChart(true);
    const timer = setInterval(() => void loadChart(false), 15_000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [coin?.id, coin?.symbol, tf]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleLoadOlder = useCallback(
    async (earliestTime: number) => {
      if (!coin || loadingOlderRef.current) return;
      const reqKey = `${coin.id}:${tf}`;
      if (candlesState.key !== reqKey || !candlesState.hasMore) return;

      loadingOlderRef.current = true;
      setLoadingOlder(true);
      try {
        const q = new URLSearchParams({
          symbol: coin.symbol.toUpperCase(),
          coinId: coin.id,
          tf,
          endTime: String(earliestTime - 1),
        });
        const res = await fetch(`/api/ohlc?${q.toString()}`);
        if (res.ok) {
          const json = (await res.json()) as { candles: CandlePoint[] };
          const older = (json.candles ?? []).filter((c) => c.time < earliestTime);
          setCandlesState((prev) => {
            if (prev.key !== reqKey) return prev;
            if (older.length === 0) return { ...prev, hasMore: false };
            return {
              ...prev,
              candles: mergeCandles(older, prev.candles),
              hasMore: older.length >= 200,
            };
          });
        }
      } finally {
        loadingOlderRef.current = false;
        setLoadingOlder(false);
      }
    },
    [candlesState.hasMore, candlesState.key, coin, tf]
  );

  const receiveTokens = useMemo(() => {
    const usdt = Number(spendUsdt) || 0;
    if (!livePrice || usdt <= 0) return 0;
    return (usdt * 0.9999) / livePrice;
  }, [livePrice, spendUsdt]);

  const handleQuickBuy = async () => {
    setStatusMsg(null);
    if (!address) {
      openWalletModal();
      return;
    }
    if (!coin || !livePrice) return;
    try {
      const amt = Number(spendUsdt);
      const trade = await executeSpotTrade({
        side: "BUY",
        sellSymbol: "USDT",
        sellAmount: amt,
        buySymbol: coin.symbol.toUpperCase(),
        buyAmount: Number(receiveTokens.toFixed(6)),
        priceUsd: livePrice,
        feeUsd: amt * 0.0001,
      });
      setStatusMsg(`Bought ${trade.buyAmount} ${trade.buySymbol} for ${trade.sellAmount} USDT`);
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : "Purchase failed");
    }
  };

  if (!coin) {
    return <BinanceCoinOverviewSkeleton />;
  }

  const chartReady = candlesState.key === currentSeriesKey && candlesState.candles.length > 0;

  return (
    <div className="space-y-5">
      {/* Breadcrumb (Matches Binance Price Page) */}
      <div className="flex items-center gap-1.5 text-xs text-[#848e9c]">
        <Link href="/markets" className="hover:text-[#eaecef]">
          Markets
        </Link>
        <ChevronRight className="h-3.5 w-3.5" />
        <span className="text-[#eaecef]">
          {coin.name} Price ({coin.symbol.toUpperCase()})
        </span>
      </div>

      {/* Main Split */}
      <div className="grid gap-6 lg:grid-cols-12">
        {/* Left: Title + Big Price + Area Chart + Stats */}
        <div className="min-w-0 space-y-5 lg:col-span-8">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3.5">
              <CoinIcon src={coin.image} symbol={coin.symbol} size={42} />
              <div>
                <div className="flex items-center gap-2">
                  <h1 className="text-xl font-bold text-[#eaecef]">
                    {coin.name} ({coin.symbol.toUpperCase()})
                  </h1>
                  <span className="rounded bg-[#2b3139] px-1.5 py-0.5 text-[10px] font-semibold text-[#f0b90b]">
                    Rank #{coin.market_cap_rank}
                  </span>
                </div>
                <div className="mt-1 flex items-baseline gap-3">
                  <span className="font-mono text-3xl font-bold text-[#eaecef] tabular-nums">
                    {formatMoney(livePrice)}
                  </span>
                  <span
                    className={`font-mono text-sm font-semibold ${
                      coin.price_change_percentage_24h >= 0 ? "text-[#0ecb81]" : "text-[#f6465d]"
                    }`}
                  >
                    {formatPercent(coin.price_change_percentage_24h)} (24h)
                  </span>
                </div>
              </div>
            </div>

            <Link
              href={`/trade?coin=${encodeURIComponent(coin.id)}`}
              className="inline-flex items-center gap-1.5 rounded bg-[#f0b90b] px-4 py-2 text-xs font-bold text-[#0b0e11] hover:bg-[#fcd535]"
            >
              Trade {coin.symbol.toUpperCase()}/USDT Spot <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          <div className="rounded border border-[#2b3139] bg-[#181a20] p-4">
            <div className="mb-3 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                {(
                  [
                    ["15m", "1D"],
                    ["1h", "7D"],
                    ["4h", "1M"],
                    ["1d", "1Y"],
                  ] as const
                ).map(([val, label]) => (
                  <button
                    key={val}
                    onClick={() => setTf(val)}
                    className={`rounded px-2.5 py-1 text-xs font-semibold ${
                      tf === val
                        ? "bg-[#2b3139] text-[#f0b90b]"
                        : "text-[#848e9c] hover:text-[#eaecef]"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <span className="text-[11px] text-[#848e9c]">
                Drag left to explore earlier history
              </span>
            </div>

            <div className="relative">
              <AreaPriceChart
                candles={candlesState.candles}
                livePrice={stream.livePrice}
                seriesKey={currentSeriesKey}
                dataKey={candlesState.key}
                initialBarsToShow={tf === "1d" ? 365 : undefined}
                onLoadOlder={handleLoadOlder}
                loadingOlder={loadingOlder}
              />
              {!chartReady && (
                <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-[#0b0e11]/85 backdrop-blur-[1px]">
                  <div className="flex items-end gap-1.5">
                    <span className="binance-bar h-6 w-1.5 rounded-sm bg-[#f0b90b]" style={{ animationDelay: "0ms" }} />
                    <span className="binance-bar h-8 w-1.5 rounded-sm bg-[#f0b90b]" style={{ animationDelay: "140ms" }} />
                    <span className="binance-bar h-5 w-1.5 rounded-sm bg-[#f0b90b]" style={{ animationDelay: "280ms" }} />
                    <span className="binance-bar h-7 w-1.5 rounded-sm bg-[#f0b90b]" style={{ animationDelay: "420ms" }} />
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Key Market Stats */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded border border-[#2b3139] bg-[#181a20] p-3.5">
              <div className="text-xs text-[#848e9c]">Market Cap</div>
              <div className="mt-1 font-mono text-sm font-bold text-[#eaecef]">
                {coin.market_cap > 0 ? formatCompactMoney(coin.market_cap) : "—"}
              </div>
            </div>
            <div className="rounded border border-[#2b3139] bg-[#181a20] p-3.5">
              <div className="text-xs text-[#848e9c]">24h Volume</div>
              <div className="mt-1 font-mono text-sm font-bold text-[#eaecef]">
                {formatCompactMoney(coin.total_volume)}
              </div>
            </div>
            <div className="rounded border border-[#2b3139] bg-[#181a20] p-3.5">
              <div className="text-xs text-[#848e9c]">Circulating Supply</div>
              <div className="mt-1 font-mono text-sm font-bold text-[#eaecef]">
                {coin.circulating_supply > 0 ? formatCompactNumber(coin.circulating_supply) : "—"}
              </div>
            </div>
            <div className="rounded border border-[#2b3139] bg-[#181a20] p-3.5">
              <div className="text-xs text-[#848e9c]">All-Time High</div>
              <div className="mt-1 font-mono text-sm font-bold text-[#eaecef]">
                {formatMoney(coin.ath)}
              </div>
            </div>
          </div>

          <div className="rounded border border-[#2b3139] bg-[#181a20]">
            <CoinInfoPanel coin={coin} />
          </div>
        </div>

        {/* Right: Quick Buy / Trade Card (Matches Binance Screenshot 4) */}
        <div className="min-w-0 lg:col-span-4">
          <div className="space-y-4 rounded border border-[#2b3139] bg-[#181a20] p-5">
            <div className="flex items-center justify-between border-b border-[#2b3139] pb-2.5 text-sm font-bold">
              <span className="border-b-2 border-[#f0b90b] pb-2.5 -mb-[11px] text-[#eaecef]">
                Buy {coin.symbol.toUpperCase()}
              </span>
              <Link
                href={`/trade?coin=${encodeURIComponent(coin.id)}`}
                className="text-xs font-medium text-[#848e9c] hover:text-[#f0b90b]"
              >
                Pro Spot Terminal →
              </Link>
            </div>

            <div className="rounded border border-[#2b3139] bg-[#0b0e11] p-3">
              <div className="mb-1 flex justify-between text-xs text-[#848e9c]">
                <span>You Spend (USDT)</span>
                <span>Avbl: ${(sandboxBalances.USDT ?? 0).toFixed(2)}</span>
              </div>
              <input
                type="number"
                min="1"
                step="any"
                value={spendUsdt}
                onChange={(e) => setSpendUsdt(e.target.value)}
                className="w-full bg-transparent font-mono text-xl font-bold text-[#eaecef] focus:outline-none"
              />
            </div>

            <div className="rounded border border-[#2b3139] bg-[#0b0e11] p-3">
              <div className="mb-1 text-xs text-[#848e9c]">You Receive</div>
              <div className="flex items-center justify-between">
                <span className="font-mono text-xl font-bold text-[#eaecef]">
                  {receiveTokens < 1 ? receiveTokens.toFixed(6) : receiveTokens.toFixed(4)}
                </span>
                <span className="text-xs font-bold uppercase text-[#f0b90b]">{coin.symbol}</span>
              </div>
            </div>

            {statusMsg && (
              <div className="rounded border border-[#0ecb81]/40 bg-[#0ecb81]/10 px-3 py-2 text-xs text-[#0ecb81]">
                {statusMsg}
              </div>
            )}

            <button
              type="button"
              onClick={handleQuickBuy}
              className="w-full rounded bg-[#f0b90b] py-3 text-sm font-bold text-[#0b0e11] hover:bg-[#fcd535]"
            >
              {address ? `Buy ${coin.symbol.toUpperCase()} Now` : "Sign In with Google to Buy"}
            </button>

            <div className="flex items-center gap-2 text-[11px] text-[#848e9c]">
              <ShieldCheck className="h-4 w-4 shrink-0 text-[#0ecb81]" />
              <span>Non-custodial crypto swap settled directly to your wallet.</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
