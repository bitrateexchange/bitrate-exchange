"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { CheckCircle2, ChevronDown, Info, Search, Star } from "lucide-react";
import { formatCompactNumber, formatCompactUsd, formatPercent, formatPricePlain, formatUsd } from "@/lib/format";
import type { CandlePoint, MarketCoin, SwapQuote } from "@/lib/types";
import { useBinanceAllTickers } from "@/lib/useBinanceAllTickers";
import { useBinanceStream } from "@/lib/useBinanceStream";
import { useMarketsList } from "@/lib/useMarketsList";
import { CandlestickChart } from "./CandlestickChart";
import { ChartHeadlinesSpotlight } from "./ChartHeadlinesSpotlight";
import { CoinIcon } from "./CoinIcon";
import { CoinInfoPanel } from "./CoinInfoPanel";
import { DepthChart } from "./DepthChart";
import { usePreferences } from "./PreferencesContext";
import { BITDECK_SPOT_FEE_BPS, BITDECK_SPOT_FEE_RATE } from "@/lib/fees";
import { SpotDataPanel } from "./SpotDataPanel";
import { TradingViewChart } from "./TradingViewChart";
import { useWallet } from "./WalletContext";

function mergeCandles(existing: CandlePoint[], incoming: CandlePoint[]): CandlePoint[] {
  const map = new Map<number, CandlePoint>();
  for (const c of existing) map.set(c.time, c);
  for (const c of incoming) map.set(c.time, c);
  return Array.from(map.values()).sort((a, b) => a.time - b.time);
}

function formatTradeQty(qty: number): string {
  if (!Number.isFinite(qty) || qty <= 0) return "0.00";
  if (qty >= 10_000) return formatCompactNumber(qty);
  if (qty >= 100) return qty.toFixed(1);
  if (qty >= 1) return qty.toFixed(2);
  return qty.toFixed(5);
}

type OrderType = "MARKET" | "LIMIT" | "SWAP";

function looksLikeAddress(q: string): boolean {
  const s = q.trim();
  return /^0x[a-fA-F0-9]{12,42}$/.test(s) || /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s);
}

export function TradeTerminal() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const requestedCoinId = searchParams.get("coin") || "bitcoin";
  const requestedAddress = searchParams.get("address") || "";

  const { formatMoney, favorites, toggleFavorite, isFavorite } = usePreferences();
  const {
    address,
    isAuthChecking,
    selectedChainId,
    sandboxBalances,
    trades,
    limitOrders,
    openWalletModal,
    executeSpotTrade,
    placeLimitOrder,
    cancelLimitOrder,
    matchOpenOrders,
  } = useWallet();

  const { coins: baseCoins } = useMarketsList();
  const allTickers = useBinanceAllTickers();
  const coins = useMemo(
    () =>
      baseCoins.map((c) => {
        const lt = allTickers[c.symbol.toUpperCase()];
        if (!lt) return c;
        return {
          ...c,
          current_price: lt.price,
          price_change_percentage_24h: lt.change24h,
          high_24h: lt.high24h,
          low_24h: lt.low24h,
          total_volume: lt.volume24h > c.total_volume ? lt.volume24h : c.total_volume,
        };
      }),
    [allTickers, baseCoins]
  );

  const [customToken, setCustomToken] = useState<MarketCoin | null>(null);
  const [dex24hRange, setDex24hRange] = useState<{ high: number; low: number } | null>(null);
  const [selectedCoinId, setSelectedCoinId] = useState<string>(requestedCoinId);
  const [swapTargetId, setSwapTargetId] = useState<string>("ethereum");
  const [timeframe, setTimeframe] = useState<
    "1m" | "5m" | "15m" | "30m" | "1h" | "4h" | "1d" | "1w" | "1M"
  >("1h");
  const [chartMode, setChartMode] = useState<"original" | "tradingview" | "depth">("original");
  const [candlesState, setCandlesState] = useState<{
    key: string;
    candles: CandlePoint[];
    hasMore: boolean;
  }>({ key: "", candles: [], hasMore: true });
  const [loadingOlder, setLoadingOlder] = useState(false);
  const loadingOlderRef = useRef(false);
  const candles = candlesState.candles;
  const [dexTrades, setDexTrades] = useState<
    Array<{ id: number; price: number; qty: number; time: number; isBuyerMaker: boolean }>
  >([]);
  const [chartTab, setChartTab] = useState<"chart" | "info" | "data">("chart");
  const [orderType, setOrderType] = useState<OrderType>("MARKET");

  // Binance side-by-side Buy & Sell state
  const [buyTotalUsdt, setBuyTotalUsdt] = useState<string>("100");
  const [sellAmountCoin, setSellAmountCoin] = useState<string>("0.01");
  const [buyLimitPrice, setBuyLimitPrice] = useState<string>("");
  const [sellLimitPrice, setSellLimitPrice] = useState<string>("");
  const [swapQuote, setSwapQuote] = useState<SwapQuote | null>(null);

  // Pair search & token address lookup (both in right panel AND clickable header popover)
  const [pairSearch, setPairSearch] = useState("");
  const [pairFilter, setPairFilter] = useState<"all" | "fav">("all");
  const [pairDropdownOpen, setPairDropdownOpen] = useState(false);
  const [dexTokens, setDexTokens] = useState<MarketCoin[]>([]);
  const [dexSearching, setDexSearching] = useState(false);

  const [bottomTab, setBottomTab] = useState<"orders" | "history">("orders");
  const [statusMsg, setStatusMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  useEffect(() => {
    if (requestedCoinId) setSelectedCoinId(requestedCoinId);
  }, [requestedCoinId]);

  // Resolve & poll DEX token every 4s via fast DexScreener API (no 429 limits)
  useEffect(() => {
    if (!requestedAddress) {
      setCustomToken(null);
      setDex24hRange(null);
      return;
    }
    let cancelled = false;
    const resolveAddr = async () => {
      const res = await fetch(`/api/token-lookup?q=${encodeURIComponent(requestedAddress)}`);
      if (res.ok && !cancelled) {
        const json = (await res.json()) as { tokens: MarketCoin[] };
        if (json.tokens?.[0]) {
          setCustomToken(json.tokens[0]);
        }
      }
    };
    void resolveAddr();
    const timer = setInterval(() => void resolveAddr(), 4_000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [requestedAddress]);

  const activeCoin = useMemo(() => {
    if (customToken && requestedAddress) return customToken;
    return (
      coins.find((c) => c.id === selectedCoinId) ??
      coins.find((c) => c.symbol.toLowerCase() === selectedCoinId.toLowerCase()) ??
      coins[0] ??
      null
    );
  }, [coins, customToken, requestedAddress, selectedCoinId]);

  const swapTargetCoin = useMemo(
    () => coins.find((c) => c.id === swapTargetId) ?? coins[1] ?? null,
    [coins, swapTargetId]
  );

  const stream = useBinanceStream(activeCoin?.contractAddress ? undefined : activeCoin?.symbol);
  const latestDexPrice = activeCoin?.contractAddress ? activeCoin.current_price : null;
  const livePrice = stream.livePrice ?? latestDexPrice ?? activeCoin?.current_price ?? 0;

  // Reset limit price defaults only when switching coin
  useEffect(() => {
    if (activeCoin && activeCoin.current_price > 0) {
      const pStr = String(activeCoin.current_price);
      setBuyLimitPrice(pStr);
      setSellLimitPrice(pStr);
    }
  }, [activeCoin?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const activeSeriesKey = `${activeCoin?.id ?? "btc"}:${timeframe}`;

  // Fetch true timeframe OHLC candles and poll periodically for live continuity
  useEffect(() => {
    if (!activeCoin) return;
    let cancelled = false;
    const reqKey = `${activeCoin.id}:${timeframe}`;

    const loadCandles = async (isInitial: boolean) => {
      const params = new URLSearchParams({
        symbol: activeCoin.symbol.toUpperCase(),
        coinId: activeCoin.id,
        tf: timeframe,
      });
      if (activeCoin.dexChainId && activeCoin.dexPairAddress) {
        params.set("dexChain", activeCoin.dexChainId);
        params.set("pairAddress", activeCoin.dexPairAddress);
      }
      const res = await fetch(`/api/ohlc?${params.toString()}`);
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
    void loadCandles(true);
    const timer = setInterval(() => void loadCandles(false), 30_000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [activeCoin?.id, activeCoin?.dexChainId, activeCoin?.dexPairAddress, timeframe]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleLoadOlderCandles = useCallback(
    async (earliestTime: number) => {
      if (!activeCoin || loadingOlderRef.current) return;
      const reqKey = `${activeCoin.id}:${timeframe}`;
      if (candlesState.key !== reqKey || !candlesState.hasMore) return;

      loadingOlderRef.current = true;
      setLoadingOlder(true);
      try {
        const params = new URLSearchParams({
          symbol: activeCoin.symbol.toUpperCase(),
          coinId: activeCoin.id,
          tf: timeframe,
          endTime: String(earliestTime - 1),
        });
        if (activeCoin.dexChainId && activeCoin.dexPairAddress) {
          params.set("dexChain", activeCoin.dexChainId);
          params.set("pairAddress", activeCoin.dexPairAddress);
        }
        const res = await fetch(`/api/ohlc?${params.toString()}`);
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
    [activeCoin, candlesState.hasMore, candlesState.key, timeframe]
  );

  // Compute true 24h High / Low from 1h candles for DEX tokens (independent of chart timeframe)
  useEffect(() => {
    if (!activeCoin?.dexChainId || !activeCoin?.dexPairAddress) {
      setDex24hRange(null);
      return;
    }
    if (timeframe === "1h" && candles.length > 0) {
      const slice = candles.slice(-24);
      setDex24hRange({
        high: Math.max(...slice.map((c) => c.high)),
        low: Math.min(...slice.map((c) => c.low)),
      });
      return;
    }
    let cancelled = false;
    const load24h = async () => {
      const params = new URLSearchParams({
        symbol: activeCoin.symbol.toUpperCase(),
        coinId: activeCoin.id,
        tf: "1h",
        dexChain: activeCoin.dexChainId!,
        pairAddress: activeCoin.dexPairAddress!,
      });
      const res = await fetch(`/api/ohlc?${params.toString()}`);
      if (res.ok && !cancelled) {
        const json = (await res.json()) as { candles: CandlePoint[] };
        if (json.candles?.length) {
          const slice = json.candles.slice(-24);
          setDex24hRange({
            high: Math.max(...slice.map((c) => c.high)),
            low: Math.min(...slice.map((c) => c.low)),
          });
        }
      }
    };
    void load24h();
    return () => {
      cancelled = true;
    };
  }, [activeCoin?.id, activeCoin?.dexChainId, activeCoin?.dexPairAddress, timeframe, candles]); // eslint-disable-line react-hooks/exhaustive-deps

  // Fetch real on-chain swaps when viewing a DEX pool token (30s interval avoids GeckoTerminal 429)
  useEffect(() => {
    if (!activeCoin?.dexChainId || !activeCoin?.dexPairAddress) {
      setDexTrades([]);
      return;
    }
    let cancelled = false;
    const loadTrades = async () => {
      const params = new URLSearchParams({
        dexChain: activeCoin.dexChainId!,
        pairAddress: activeCoin.dexPairAddress!,
      });
      const res = await fetch(`/api/dex-trades?${params.toString()}`);
      if (res.ok && !cancelled) {
        const json = (await res.json()) as {
          trades?: Array<{ id: number; price: number; qty: number; time: number; isBuyerMaker: boolean }>;
        };
        if (json.trades && json.trades.length > 0) {
          setDexTrades(json.trades);
        }
      }
    };
    void loadTrades();
    const timer = setInterval(() => void loadTrades(), 30_000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [activeCoin?.dexChainId, activeCoin?.dexPairAddress]);

  // Search all coins OR paste token contract address via DexScreener
  useEffect(() => {
    const q = pairSearch.trim();
    if (!q || (!looksLikeAddress(q) && q.length < 2)) {
      setDexTokens([]);
      return;
    }
    const localHits = coins.filter(
      (c) =>
        c.symbol.toLowerCase().includes(q.toLowerCase()) ||
        c.name.toLowerCase().includes(q.toLowerCase())
    );
    if (!looksLikeAddress(q) && localHits.length > 0) {
      setDexTokens([]);
      return;
    }

    let cancelled = false;
    const t = setTimeout(async () => {
      setDexSearching(true);
      try {
        const res = await fetch(`/api/token-lookup?q=${encodeURIComponent(q)}`);
        if (res.ok && !cancelled) {
          const json = (await res.json()) as { tokens: MarketCoin[] };
          setDexTokens(json.tokens ?? []);
        }
      } finally {
        if (!cancelled) setDexSearching(false);
      }
    }, 260);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [coins, pairSearch]);

  const filteredPairs = useMemo(() => {
    const q = pairSearch.trim().toLowerCase();
    const sourceList =
      pairFilter === "fav" ? coins.filter((c) => favorites.includes(c.id)) : coins;
    if (!q) return sourceList.slice(0, 80);
    if (looksLikeAddress(q)) return dexTokens;
    const matched = sourceList.filter(
      (c) => c.symbol.toLowerCase().includes(q) || c.name.toLowerCase().includes(q)
    );
    return matched.length > 0 ? matched.slice(0, 80) : dexTokens;
  }, [coins, dexTokens, favorites, pairFilter, pairSearch]);

  // Swap mode quote calculation
  useEffect(() => {
    if (orderType !== "SWAP" || !activeCoin || !swapTargetCoin) return;
    const amt = Number(sellAmountCoin);
    if (!Number.isFinite(amt) || amt <= 0) {
      setSwapQuote(null);
      return;
    }
    const t = setTimeout(async () => {
      const res = await fetch("/api/quote", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sellSymbol: activeCoin.symbol.toUpperCase(),
          buySymbol: swapTargetCoin.symbol.toUpperCase(),
          sellAmount: amt,
          sellPriceUsd: livePrice,
          buyPriceUsd: swapTargetCoin.current_price,
          chainId: selectedChainId,
          taker: address ?? undefined,
        }),
      });
      if (res.ok) setSwapQuote((await res.json()) as SwapQuote);
    }, 180);
    return () => clearTimeout(t);
  }, [activeCoin, address, livePrice, orderType, selectedChainId, sellAmountCoin, swapTargetCoin]);

  const { asks, bids } = useMemo(() => {
    if (stream.asks.length > 0 && stream.bids.length > 0) {
      return { asks: stream.asks, bids: stream.bids };
    }
    const p = livePrice || 100;
    const fallbackAsks = Array.from({ length: 12 }, (_, i) => {
      const idx = 12 - i;
      const price = p * (1 + idx * 0.0005);
      const size = Number(((1500 / p) * (1 + (idx % 3) * 0.4)).toFixed(p > 100 ? 4 : 2));
      return { price, size };
    });
    const fallbackBids = Array.from({ length: 12 }, (_, i) => {
      const idx = i + 1;
      const price = p * (1 - idx * 0.0005);
      const size = Number(((1550 / p) * (1 + (idx % 3) * 0.4)).toFixed(p > 100 ? 4 : 2));
      return { price, size };
    });
    return { asks: fallbackAsks, bids: fallbackBids };
  }, [livePrice, stream.asks, stream.bids]);

  const maxDepthSize = useMemo(
    () => Math.max(...[...asks, ...bids].map((d) => d.size), 0.0001),
    [asks, bids]
  );

  const availUsdt = sandboxBalances.USDT ?? 0;
  const activeSym = activeCoin?.symbol.toUpperCase() || "BTC";
  const availCoin = sandboxBalances[activeSym] ?? 0;

  const selectPair = (c: MarketCoin) => {
    setPairDropdownOpen(false);
    setStatusMsg(null);
    if (c.contractAddress) {
      setCustomToken(c);
      router.replace(
        `/trade?address=${encodeURIComponent(c.contractAddress)}&chain=${encodeURIComponent(c.dexChainId || "ethereum")}`
      );
    } else {
      setCustomToken(null);
      setSelectedCoinId(c.id);
      router.replace(`/trade?coin=${encodeURIComponent(c.id)}`);
    }
  };

  const handleBuy = async () => {
    setStatusMsg(null);
    if (!address) return openWalletModal();
    if (!activeCoin || !livePrice) return;
    const usdt = Number(buyTotalUsdt);
    if (!Number.isFinite(usdt) || usdt <= 0) {
      return setStatusMsg({ type: "err", text: "Enter a valid USDT amount to buy." });
    }

    if (orderType === "LIMIT") {
      const lp = Number(buyLimitPrice);
      if (!Number.isFinite(lp) || lp <= 0) {
        return setStatusMsg({ type: "err", text: "Enter a valid limit price." });
      }
      try {
        const ord = await placeLimitOrder({
          coinId: activeCoin.id,
          symbol: activeSym,
          side: "BUY",
          limitPriceUsd: lp,
          amountUsdt: usdt,
          tokenAmount: usdt / lp,
        });
        setStatusMsg({
          type: "ok",
          text: `Limit Buy placed: ${ord.tokenAmount.toFixed(5)} ${ord.symbol} @ ${formatUsd(ord.limitPriceUsd)}`,
        });
      } catch (err) {
        setStatusMsg({ type: "err", text: err instanceof Error ? err.message : "Order failed." });
      }
      return;
    }

    try {
      const fee = usdt * BITDECK_SPOT_FEE_RATE;
      const bought = (usdt - fee) / livePrice;
      const tr = await executeSpotTrade({
        side: "BUY",
        sellSymbol: "USDT",
        sellAmount: usdt,
        buySymbol: activeSym,
        buyAmount: Number(bought.toFixed(6)),
        priceUsd: livePrice,
        feeUsd: fee,
      });
      setStatusMsg({
        type: "ok",
        text: `Bought ${tr.buyAmount} ${tr.buySymbol} for ${tr.sellAmount} USDT (Fee $${fee.toFixed(2)})`,
      });
    } catch (err) {
      setStatusMsg({ type: "err", text: err instanceof Error ? err.message : "Buy failed." });
    }
  };

  const handleSell = async () => {
    setStatusMsg(null);
    if (!address) return openWalletModal();
    if (!activeCoin || !livePrice) return;
    const qty = Number(sellAmountCoin);
    if (!Number.isFinite(qty) || qty <= 0) {
      return setStatusMsg({ type: "err", text: `Enter a valid ${activeSym} amount.` });
    }

    if (orderType === "SWAP" && swapTargetCoin && swapQuote) {
      try {
        const tr = await executeSpotTrade({
          side: "SWAP",
          sellSymbol: activeSym,
          sellAmount: qty,
          buySymbol: swapTargetCoin.symbol.toUpperCase(),
          buyAmount: Number(swapQuote.buyAmount),
          priceUsd: livePrice,
          feeUsd: swapQuote.platformFeeUsd,
          quoteToken: swapQuote.quoteToken,
        });
        setStatusMsg({
          type: "ok",
          text: `Swapped ${tr.sellAmount} ${tr.sellSymbol} → ${tr.buyAmount} ${tr.buySymbol}`,
        });
      } catch (err) {
        setStatusMsg({ type: "err", text: err instanceof Error ? err.message : "Swap failed." });
      }
      return;
    }

    if (orderType === "LIMIT") {
      const lp = Number(sellLimitPrice);
      if (!Number.isFinite(lp) || lp <= 0) {
        return setStatusMsg({ type: "err", text: "Enter a valid limit price." });
      }
      try {
        const ord = await placeLimitOrder({
          coinId: activeCoin.id,
          symbol: activeSym,
          side: "SELL",
          limitPriceUsd: lp,
          amountUsdt: qty * lp,
          tokenAmount: qty,
        });
        setStatusMsg({
          type: "ok",
          text: `Limit Sell placed: ${ord.tokenAmount.toFixed(5)} ${ord.symbol} @ ${formatUsd(ord.limitPriceUsd)}`,
        });
      } catch (err) {
        setStatusMsg({ type: "err", text: err instanceof Error ? err.message : "Order failed." });
      }
      return;
    }

    try {
      const gross = qty * livePrice;
      const fee = gross * BITDECK_SPOT_FEE_RATE;
      const tr = await executeSpotTrade({
        side: "SELL",
        sellSymbol: activeSym,
        sellAmount: qty,
        buySymbol: "USDT",
        buyAmount: Number((gross - fee).toFixed(4)),
        priceUsd: livePrice,
        feeUsd: fee,
      });
      setStatusMsg({
        type: "ok",
        text: `Sold ${tr.sellAmount} ${tr.sellSymbol} for ${tr.buyAmount} USDT`,
      });
    } catch (err) {
      setStatusMsg({ type: "err", text: err instanceof Error ? err.message : "Sell failed." });
    }
  };

  const openOrders = limitOrders.filter((o) => o.status === "open");
  const lastLimitMatchRef = useRef<number>(0);

  useEffect(() => {
    if (!address || !activeCoin || !livePrice || livePrice <= 0) return;
    const readyToFill = openOrders.some(
      (o) =>
        o.symbol.toUpperCase() === activeSym &&
        (o.side === "BUY" ? livePrice <= o.limitPriceUsd : livePrice >= o.limitPriceUsd)
    );
    if (!readyToFill) return;

    const now = Date.now();
    if (now - lastLimitMatchRef.current < 5000) return;
    lastLimitMatchRef.current = now;

    void matchOpenOrders({ symbol: activeSym, marketPrice: livePrice }).then((filled) => {
      if (filled > 0) {
        setStatusMsg({
          type: "ok",
          text: `${filled} Limit Order${filled > 1 ? "s" : ""} auto-filled at ${formatUsd(livePrice)}!`,
        });
      }
    });
  }, [activeCoin, activeSym, address, livePrice, matchOpenOrders, openOrders]);

  return (
    <div className="w-full min-w-0 space-y-1.5 overflow-x-hidden">
      {/* Binance-Style Top Pair Bar (Zero ugly native <select>!) */}
      <div className="relative flex flex-wrap items-center justify-between gap-4 rounded border border-[#2b3139] bg-[#181a20] px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-5">
          {activeCoin && (
            <div className="relative flex items-center gap-2">
              <button
                type="button"
                onClick={() => toggleFavorite(activeCoin.id)}
                title={isFavorite(activeCoin.id) ? "Remove from Favorites" : "Add to Favorites"}
                aria-label="Toggle favorite pair"
                className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-md border transition ${
                  isFavorite(activeCoin.id)
                    ? "border-[#f0b90b]/50 bg-[#f0b90b]/10 text-[#f0b90b]"
                    : "border-[#2b3139] bg-[#0b0e11] text-[#848e9c] hover:border-[#474d57] hover:text-[#eaecef]"
                }`}
              >
                <Star
                  className="h-3.5 w-3.5"
                  fill={isFavorite(activeCoin.id) ? "#f0b90b" : "none"}
                />
              </button>

              <button
                type="button"
                onClick={() => setPairDropdownOpen((o) => !o)}
                className="flex items-center gap-2.5 rounded px-1.5 py-1 hover:bg-[#1e2329]"
              >
                <CoinIcon src={activeCoin.image} symbol={activeCoin.symbol} size={28} />
                <div className="text-left">
                  <div className="flex items-center gap-1 text-base font-bold text-[#eaecef]">
                    <span>{activeSym}/USDT</span>
                    <ChevronDown className="h-4 w-4 text-[#848e9c]" />
                  </div>
                  <div className="text-[11px] text-[#f0b90b]">
                    {activeCoin.contractAddress
                      ? `${activeCoin.dexChainId?.toUpperCase()} • ${activeCoin.contractAddress.slice(0, 6)}...${activeCoin.contractAddress.slice(-4)}`
                      : `${activeCoin.name} Price ↗`}
                  </div>
                </div>
              </button>

              {/* Searchable Pair & Contract Address Popover */}
              {pairDropdownOpen && (
                <div className="absolute left-0 top-full z-50 mt-1.5 w-80 rounded border border-[#2b3139] bg-[#181a20] p-2.5 shadow-2xl">
                  <div className="relative mb-2">
                    <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#848e9c]" />
                    <input
                      type="text"
                      value={pairSearch}
                      onChange={(e) => setPairSearch(e.target.value)}
                      placeholder="Search coin or paste 0x / Solana address"
                      autoFocus
                      className="w-full rounded border border-[#2b3139] bg-[#0b0e11] py-1.5 pl-8 pr-2.5 text-xs text-[#eaecef] focus:border-[#f0b90b] focus:outline-none"
                    />
                  </div>
                  <div className="max-h-72 space-y-0.5 overflow-y-auto">
                    {dexSearching ? (
                      <div className="py-4 text-center text-xs text-[#848e9c]">
                        Looking up token address...
                      </div>
                    ) : filteredPairs.length === 0 ? (
                      <div className="py-4 text-center text-xs text-[#848e9c]">
                        No matches. Paste a token contract address.
                      </div>
                    ) : (
                      filteredPairs.map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => selectPair(c)}
                          className="flex w-full items-center justify-between rounded px-2 py-1.5 text-xs hover:bg-[#1e2329]"
                        >
                          <div className="flex items-center gap-2">
                            <CoinIcon src={c.image} symbol={c.symbol} size={18} />
                            <span className="font-bold uppercase text-[#eaecef]">{c.symbol}/USDT</span>
                          </div>
                          <span className="font-mono text-[#eaecef]">{formatUsd(c.current_price)}</span>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {activeCoin && (
            <div className="flex flex-wrap items-center gap-5 text-xs tabular-nums">
              <div>
                <div
                  className={`text-lg font-bold transition-colors duration-200 ${
                    stream.priceDirection === "down"
                      ? "text-[#f6465d]"
                      : stream.priceDirection === "up"
                        ? "text-[#0ecb81]"
                        : "text-[#eaecef]"
                  }`}
                >
                  {formatPricePlain(livePrice)}
                </div>
                <div className="text-[11px] text-[#848e9c]">{formatMoney(livePrice)}</div>
              </div>
              <div>
                <div className="text-[11px] text-[#848e9c]">24h Chg</div>
                <div
                  className={`font-semibold ${
                    activeCoin.price_change_percentage_24h >= 0 ? "text-[#0ecb81]" : "text-[#f6465d]"
                  }`}
                >
                  {formatPercent(activeCoin.price_change_percentage_24h)}
                </div>
              </div>
              <div className="hidden sm:block">
                <div className="text-[11px] text-[#848e9c]">24h High</div>
                <div className="font-medium text-[#eaecef]">
                  {formatPricePlain(
                    activeCoin.contractAddress && dex24hRange
                      ? dex24hRange.high
                      : activeCoin.high_24h
                  )}
                </div>
              </div>
              <div className="hidden sm:block">
                <div className="text-[11px] text-[#848e9c]">24h Low</div>
                <div className="font-medium text-[#eaecef]">
                  {formatPricePlain(
                    activeCoin.contractAddress && dex24hRange
                      ? dex24hRange.low
                      : activeCoin.low_24h
                  )}
                </div>
              </div>
              <div className="hidden md:block">
                <div className="text-[11px] text-[#848e9c]">24h Vol(USDT)</div>
                <div className="font-medium text-[#eaecef]">
                  {formatCompactUsd(activeCoin.total_volume).replace(/^\$/, "")}
                </div>
              </div>
              <div className="hidden xl:block">
                <div className="text-[11px] text-[#848e9c]">Token Tags</div>
                <div className="text-[11px] font-medium text-[#f0b90b]">
                  {activeCoin.contractAddress ? "On-Chain | AMM Pool" : "Spot | Hot | Zero-Fee Deposit"}
                </div>
              </div>
            </div>
          )}
        </div>

        {activeCoin && !activeCoin.contractAddress && (
          <Link
            href={`/coin/${encodeURIComponent(activeCoin.id)}`}
            className="text-xs font-medium text-[#848e9c] hover:text-[#f0b90b]"
          >
            {activeCoin.name} Overview →
          </Link>
        )}
      </div>

      {/* Authentic 3-Column Binance Spot Layout: Order Book (Left) | Chart + Buy/Sell (Center) | Pairs + Trades (Right) */}
      <div className="grid grid-cols-1 gap-1.5 lg:grid-cols-12">
        {/* LEFT: Live Order Book (CEX pairs) OR On-Chain Pool Stats (DEX tokens) */}
        <div className="hidden min-w-0 rounded-lg border border-[#2b3139] bg-[#181a20] p-2.5 lg:col-span-3 lg:flex lg:flex-col">
          {activeCoin?.contractAddress ? (
            <div className="space-y-3 text-xs">
              <div className="flex items-center justify-between border-b border-[#2b3139] pb-1.5">
                <h3 className="font-semibold text-[#eaecef]">On-Chain Pool</h3>
                <span className="rounded bg-[#2b3139] px-1.5 py-0.5 text-[10px] uppercase text-[#f0b90b]">
                  {activeCoin.dexId || activeCoin.dexChainId || "DEX"}
                </span>
              </div>

              <div className="space-y-2 rounded border border-[#2b3139] bg-[#0b0e11] p-3">
                <div className="flex justify-between">
                  <span className="text-[#848e9c]">Network</span>
                  <span className="font-semibold uppercase text-[#eaecef]">
                    {activeCoin.dexChainId || "EVM"}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#848e9c]">Pool Liquidity</span>
                  <span className="font-mono font-semibold text-[#0ecb81]">
                    {formatCompactUsd(activeCoin.liquidityUsd ?? 0)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#848e9c]">Market Cap / FDV</span>
                  <span className="font-mono text-[#eaecef]">
                    {activeCoin.market_cap > 0 ? formatCompactUsd(activeCoin.market_cap) : "—"}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#848e9c]">24h Volume</span>
                  <span className="font-mono text-[#eaecef]">
                    {formatCompactUsd(activeCoin.total_volume)}
                  </span>
                </div>
              </div>

              <div className="space-y-2 rounded border border-[#2b3139] bg-[#0b0e11] p-3 text-[11px]">
                <div>
                  <div className="text-[#848e9c]">Token Contract</div>
                  <div className="mt-0.5 break-all font-mono text-[#eaecef]">
                    {activeCoin.contractAddress}
                  </div>
                </div>
                {activeCoin.dexPairAddress && (
                  <div>
                    <div className="text-[#848e9c]">AMM Pool Address</div>
                    <div className="mt-0.5 break-all font-mono text-[#848e9c]">
                      {activeCoin.dexPairAddress}
                    </div>
                  </div>
                )}
              </div>

              <p className="text-[11px] leading-relaxed text-[#848e9c]">
                On-chain AMM tokens trade directly against liquidity pools rather than a centralized
                order book. See live swaps in <strong>Market Trades</strong>.
              </p>
            </div>
          ) : (
            <>
              <div className="mb-2 flex items-center justify-between border-b border-[#2b3139] pb-1.5">
                <h3 className="text-xs font-semibold text-[#eaecef]">Order Book</h3>
                <span className="text-[10px] text-[#848e9c]">
                  {stream.asks.length > 0 ? "Binance Spot" : "Connecting..."}
                </span>
              </div>

              <div className="mb-1 grid grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)_minmax(0,0.9fr)] gap-1 text-[10px] text-[#848e9c]">
                <span className="truncate">Price(USDT)</span>
                <span className="truncate text-right">Amount</span>
                <span className="truncate text-right">Total</span>
              </div>

              <div className="space-y-0.5 text-[11px] tabular-nums">
                {asks.slice(-10).map((a, idx) => {
                  const pct = Math.min(100, (a.size / maxDepthSize) * 100);
                  return (
                    <button
                      type="button"
                      key={`ask-${idx}`}
                      onClick={() => {
                        setOrderType("LIMIT");
                        setBuyLimitPrice(String(a.price));
                        setSellLimitPrice(String(a.price));
                      }}
                      className="relative grid w-full grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)_minmax(0,0.9fr)] gap-1 rounded-sm px-1 py-0.5 text-left transition-colors hover:bg-[#1e2329]"
                    >
                      <span
                        className="pointer-events-none absolute inset-y-0 right-0 bg-[#f6465d]/12 transition-all duration-150"
                        style={{ width: `${pct}%` }}
                      />
                      <span className="relative z-10 truncate font-medium text-[#f6465d]">
                        {formatPricePlain(a.price)}
                      </span>
                      <span className="relative z-10 truncate text-right text-[#eaecef]">
                        {formatTradeQty(a.size)}
                      </span>
                      <span className="relative z-10 truncate text-right text-[#848e9c]">
                        {formatCompactUsd(a.price * a.size).replace(/^\$/, "")}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="my-2 flex items-baseline gap-2 border-y border-[#2b3139] py-2 tabular-nums">
                <span
                  className={`text-base font-bold ${
                    stream.priceDirection === "down" ? "text-[#f6465d]" : "text-[#0ecb81]"
                  }`}
                >
                  {formatPricePlain(livePrice)}
                </span>
                <span className="text-[11px] text-[#848e9c]">{formatMoney(livePrice)}</span>
              </div>

              <div className="space-y-0.5 text-[11px] tabular-nums">
                {bids.slice(0, 10).map((b, idx) => {
                  const pct = Math.min(100, (b.size / maxDepthSize) * 100);
                  return (
                    <button
                      type="button"
                      key={`bid-${idx}`}
                      onClick={() => {
                        setOrderType("LIMIT");
                        setBuyLimitPrice(String(b.price));
                        setSellLimitPrice(String(b.price));
                      }}
                      className="relative grid w-full grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)_minmax(0,0.9fr)] gap-1 rounded-sm px-1 py-0.5 text-left transition-colors hover:bg-[#1e2329]"
                    >
                      <span
                        className="pointer-events-none absolute inset-y-0 right-0 bg-[#0ecb81]/12 transition-all duration-150"
                        style={{ width: `${pct}%` }}
                      />
                      <span className="relative z-10 truncate font-medium text-[#0ecb81]">
                        {formatPricePlain(b.price)}
                      </span>
                      <span className="relative z-10 truncate text-right text-[#eaecef]">
                        {formatTradeQty(b.size)}
                      </span>
                      <span className="relative z-10 truncate text-right text-[#848e9c]">
                        {formatCompactUsd(b.price * b.size).replace(/^\$/, "")}
                      </span>
                    </button>
                  );
                })}
              </div>
            </>
          )}
        </div>

        {/* CENTER: Chart + Side-by-Side Buy & Sell Order Box (6 cols) */}
        <div className="min-w-0 space-y-1.5 lg:col-span-6">
          {/* Chart Container */}
          <div className="overflow-hidden rounded-lg border border-[#2b3139] bg-[#181a20]">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#2b3139] px-3 pt-2 text-xs">
              <div className="flex gap-5 font-semibold">
                {(
                  [
                    ["chart", "Chart"],
                    ["info", "Info"],
                    ["data", "Data"],
                  ] as const
                ).map(([key, label]) => {
                  const active = chartTab === key;
                  return (
                    <button
                      key={key}
                      onClick={() => setChartTab(key)}
                      className={`relative pb-2 transition ${
                        active ? "text-[#eaecef]" : "text-[#848e9c] hover:text-[#eaecef]"
                      }`}
                    >
                      {label}
                      {active && (
                        <span className="absolute bottom-0 left-1/2 h-[3px] w-4 -translate-x-1/2 rounded-full bg-[#f0b90b]" />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            {chartTab === "chart" && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#2b3139]/70 px-3 py-1.5 text-[11px]">
                <div className="flex flex-wrap items-center gap-1">
                  {chartMode !== "depth" && (
                    <>
                      <span className="mr-1 text-[#848e9c]">Time</span>
                      {(["1m", "5m", "15m", "30m", "1h", "4h", "1d", "1w", "1M"] as const).map(
                        (tf) => (
                          <button
                            key={tf}
                            type="button"
                            onClick={() => setTimeframe(tf)}
                            className={`rounded px-1.5 py-0.5 font-semibold transition ${
                              timeframe === tf
                                ? "bg-[#2b3139] text-[#f0b90b]"
                                : "text-[#848e9c] hover:text-[#eaecef]"
                            }`}
                          >
                            {tf}
                          </button>
                        )
                      )}
                    </>
                  )}
                </div>

                {/* Binance 3 Chart Modes: Original | TradingView | Depth */}
                <div className="flex items-center gap-3 font-medium">
                  {(
                    [
                      ["original", "Original"],
                      ["tradingview", "TradingView"],
                      ["depth", "Depth"],
                    ] as const
                  ).map(([mode, label]) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => setChartMode(mode)}
                      className={`transition ${
                        chartMode === mode
                          ? "font-semibold text-[#eaecef]"
                          : "text-[#848e9c] hover:text-[#eaecef]"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {chartTab === "chart" ? (
              <div className="relative bg-[#181a20]">
                {chartMode === "depth" ? (
                  <DepthChart
                    symbol={activeSym}
                    livePrice={livePrice}
                    bids={bids}
                    asks={asks}
                    height={390}
                  />
                ) : chartMode === "tradingview" && !activeCoin?.contractAddress ? (
                  <TradingViewChart symbol={activeSym} timeframe={timeframe} height={390} />
                ) : (
                  <CandlestickChart
                    candles={candles}
                    livePrice={activeCoin?.contractAddress ? latestDexPrice : stream.livePrice}
                    seriesKey={activeSeriesKey}
                    dataKey={candlesState.key}
                    onLoadOlder={handleLoadOlderCandles}
                    loadingOlder={loadingOlder}
                    intervalSeconds={
                      ({
                        "1m": 60,
                        "5m": 300,
                        "15m": 900,
                        "30m": 1800,
                        "1h": 3600,
                        "4h": 14400,
                        "1d": 86400,
                        "1w": 604800,
                        "1M": 2592000,
                      } as const)[timeframe]
                    }
                    height={390}
                  />
                )}
                {activeCoin && chartMode !== "tradingview" && (
                  <ChartHeadlinesSpotlight symbol={activeSym} coinImage={activeCoin.image} />
                )}
              </div>
            ) : chartTab === "data" && activeCoin ? (
              <SpotDataPanel coin={activeCoin} />
            ) : (
              activeCoin && <CoinInfoPanel coin={activeCoin} />
            )}
          </div>

          {/* Spot Buy & Sell Side-by-Side Execution Box */}
          <div className="rounded border border-[#2b3139] bg-[#181a20] p-3.5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-[#2b3139] pb-2 text-xs font-semibold">
              <div className="flex gap-5">
                {(["MARKET", "LIMIT", "SWAP"] as const).map((t) => (
                  <button
                    key={t}
                    onClick={() => setOrderType(t)}
                    className={
                      orderType === t ? "text-[#f0b90b]" : "text-[#848e9c] hover:text-[#eaecef]"
                    }
                  >
                    {t === "MARKET" ? "Market" : t === "LIMIT" ? "Limit" : "Token Swap"}
                  </button>
                ))}
              </div>
              <div className="text-[11px] text-[#848e9c]">
                Spot Fee: <strong className="text-[#eaecef]">{(BITDECK_SPOT_FEE_BPS / 100).toFixed(2)}%</strong> • Instant Settlement
              </div>
            </div>

            {statusMsg && (
              <div
                className={`mb-3 flex items-center gap-2 rounded border px-3 py-2 text-xs ${
                  statusMsg.type === "ok"
                    ? "border-[#0ecb81]/40 bg-[#0ecb81]/10 text-[#0ecb81]"
                    : "border-amber-500/40 bg-amber-500/10 text-amber-200"
                }`}
              >
                {statusMsg.type === "ok" ? (
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                ) : (
                  <Info className="h-3.5 w-3.5 shrink-0" />
                )}
                <span>{statusMsg.text}</span>
              </div>
            )}

            {orderType === "SWAP" ? (
              <div className="space-y-3">
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="rounded border border-[#2b3139] bg-[#0b0e11] p-2.5">
                    <div className="mb-1 flex justify-between text-[11px] text-[#848e9c]">
                      <span>Sell ({activeSym})</span>
                      <span>Avbl: {availCoin.toFixed(4)}</span>
                    </div>
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={sellAmountCoin}
                      onChange={(e) => setSellAmountCoin(e.target.value)}
                      className="w-full bg-transparent font-mono text-base font-bold text-[#eaecef] focus:outline-none"
                    />
                  </div>
                  <div className="rounded border border-[#2b3139] bg-[#0b0e11] p-2.5">
                    <div className="mb-1 flex justify-between text-[11px] text-[#848e9c]">
                      <span>Receive</span>
                      <select
                        value={swapTargetId}
                        onChange={(e) => setSwapTargetId(e.target.value)}
                        className="rounded bg-[#181a20] px-1.5 py-0.5 text-[11px] font-bold uppercase text-[#eaecef]"
                      >
                        {coins.slice(0, 60).map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.symbol.toUpperCase()}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="font-mono text-base font-bold text-[#eaecef]">
                      {swapQuote ? swapQuote.buyAmount : "0.00"}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleSell}
                  className="w-full rounded bg-[#f0b90b] py-2.5 text-sm font-bold text-[#0b0e11] hover:bg-[#fcd535]"
                >
                  {address
                    ? `Swap ${activeSym} → ${swapTargetCoin?.symbol.toUpperCase() || ""}`
                    : isAuthChecking
                      ? "Loading Session..."
                      : "Sign In with Google to Swap"}
                </button>
              </div>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2">
                {/* BUY PANEL */}
                <div className="space-y-2.5">
                  <div className="flex justify-between text-[11px] text-[#848e9c]">
                    <span>Avbl</span>
                    <span className="font-mono text-[#eaecef]">{availUsdt.toFixed(2)} USDT</span>
                  </div>
                  {orderType === "LIMIT" && (
                    <div className="flex items-center justify-between gap-2 rounded border border-[#2b3139] bg-[#0b0e11] px-2.5 py-1.5 text-xs">
                      <span className="shrink-0 text-[#848e9c]">Price</span>
                      <input
                        type="number"
                        step="any"
                        value={buyLimitPrice}
                        onChange={(e) => setBuyLimitPrice(e.target.value)}
                        className="min-w-0 flex-1 bg-transparent text-right font-mono text-[#eaecef] focus:outline-none"
                      />
                      <span className="shrink-0 text-[#848e9c]">USDT</span>
                    </div>
                  )}
                  <div className="flex items-center justify-between gap-2 rounded border border-[#2b3139] bg-[#0b0e11] px-2.5 py-1.5 text-xs">
                    <span className="shrink-0 text-[#848e9c]">Total</span>
                    <input
                      type="number"
                      step="any"
                      value={buyTotalUsdt}
                      onChange={(e) => setBuyTotalUsdt(e.target.value)}
                      className="min-w-0 flex-1 bg-transparent text-right font-mono text-[#eaecef] focus:outline-none"
                    />
                    <span className="shrink-0 text-[#848e9c]">USDT</span>
                  </div>
                  <div className="grid grid-cols-4 gap-1 text-[10px]">
                    {[0.25, 0.5, 0.75, 1].map((p) => (
                      <button
                        key={p}
                        type="button"
                        onClick={() => setBuyTotalUsdt((availUsdt * p).toFixed(2))}
                        className="rounded border border-[#2b3139] bg-[#0b0e11] py-0.5 text-[#848e9c] hover:text-[#eaecef]"
                      >
                        {p * 100}%
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={handleBuy}
                    className="w-full rounded bg-[#0ecb81] py-2 text-xs font-bold text-[#0b0e11] hover:opacity-90"
                  >
                    {address
                      ? `Buy ${activeSym}`
                      : isAuthChecking
                        ? "Loading..."
                        : "Sign In with Google"}
                  </button>
                </div>

                {/* SELL PANEL */}
                <div className="space-y-2.5">
                  <div className="flex justify-between text-[11px] text-[#848e9c]">
                    <span>Avbl</span>
                    <span className="font-mono text-[#eaecef]">
                      {availCoin.toFixed(4)} {activeSym}
                    </span>
                  </div>
                  {orderType === "LIMIT" && (
                    <div className="flex items-center justify-between gap-2 rounded border border-[#2b3139] bg-[#0b0e11] px-2.5 py-1.5 text-xs">
                      <span className="shrink-0 text-[#848e9c]">Price</span>
                      <input
                        type="number"
                        step="any"
                        value={sellLimitPrice}
                        onChange={(e) => setSellLimitPrice(e.target.value)}
                        className="min-w-0 flex-1 bg-transparent text-right font-mono text-[#eaecef] focus:outline-none"
                      />
                      <span className="shrink-0 text-[#848e9c]">USDT</span>
                    </div>
                  )}
                  <div className="flex items-center justify-between gap-2 rounded border border-[#2b3139] bg-[#0b0e11] px-2.5 py-1.5 text-xs">
                    <span className="shrink-0 text-[#848e9c]">Amount</span>
                    <input
                      type="number"
                      step="any"
                      value={sellAmountCoin}
                      onChange={(e) => setSellAmountCoin(e.target.value)}
                      className="min-w-0 flex-1 bg-transparent text-right font-mono text-[#eaecef] focus:outline-none"
                    />
                    <span className="shrink-0 text-[#848e9c]">{activeSym}</span>
                  </div>
                  <div className="grid grid-cols-4 gap-1 text-[10px]">
                    {[0.25, 0.5, 0.75, 1].map((p) => (
                      <button
                        key={p}
                        type="button"
                        onClick={() => setSellAmountCoin((availCoin * p).toFixed(5))}
                        className="rounded border border-[#2b3139] bg-[#0b0e11] py-0.5 text-[#848e9c] hover:text-[#eaecef]"
                      >
                        {p * 100}%
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={handleSell}
                    className="w-full rounded bg-[#f6465d] py-2 text-xs font-bold text-white hover:opacity-90"
                  >
                    {address
                      ? `Sell ${activeSym}`
                      : isAuthChecking
                        ? "Loading..."
                        : "Sign In with Google"}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* RIGHT: Binance-Style All Pairs Search + Contract Address Paste + Live Market Trades (3 cols) */}
        <div className="min-w-0 space-y-1.5 lg:col-span-3">
          {/* Pairs Search Box (matches Binance Screenshot!) */}
          <div className="rounded-lg border border-[#2b3139] bg-[#181a20] p-2.5">
            <div className="relative mb-2">
              <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#848e9c]" />
              <input
                type="text"
                value={pairSearch}
                onChange={(e) => setPairSearch(e.target.value)}
                placeholder="Search coin or paste token address"
                className="w-full rounded-md border border-[#2b3139] bg-[#0b0e11] py-1.5 pl-8 pr-2.5 text-xs text-[#eaecef] placeholder-[#848e9c] focus:border-[#f0b90b] focus:outline-none"
              />
            </div>

            <div className="mb-2 flex items-center gap-3 border-b border-[#2b3139] pb-1.5 text-[11px] font-semibold">
              <button
                type="button"
                onClick={() => setPairFilter("fav")}
                className={`flex items-center gap-1 transition ${
                  pairFilter === "fav" ? "text-[#f0b90b]" : "text-[#848e9c] hover:text-[#eaecef]"
                }`}
              >
                <Star className="h-3 w-3" fill={pairFilter === "fav" ? "#f0b90b" : "none"} />
                <span>Favorites ({favorites.length})</span>
              </button>
              <button
                type="button"
                onClick={() => setPairFilter("all")}
                className={`transition ${
                  pairFilter === "all" ? "text-[#f0b90b]" : "text-[#848e9c] hover:text-[#eaecef]"
                }`}
              >
                All Pairs
              </button>
            </div>

            <div className="mb-1 grid grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)_minmax(0,0.85fr)] gap-1 text-[10px] text-[#848e9c]">
              <span className="truncate">Pair</span>
              <span className="truncate text-right">Last Price</span>
              <span className="truncate text-right">24h Chg</span>
            </div>

            <div className="h-64 space-y-0.5 overflow-y-auto text-[11px] tabular-nums">
              {dexSearching ? (
                <div className="py-6 text-center text-xs text-[#848e9c]">
                  Resolving token address...
                </div>
              ) : filteredPairs.length === 0 ? (
                <div className="py-6 text-center text-xs text-[#848e9c]">
                  {pairFilter === "fav"
                    ? "No favorite pairs yet. Click ☆ next to any pair."
                    : "Paste a 0x or Solana contract address to load unlisted tokens."}
                </div>
              ) : (
                filteredPairs.map((c) => (
                  <div
                    key={c.id}
                    className={`grid w-full grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)_minmax(0,0.85fr)] items-center gap-1 rounded px-1.5 py-1 transition-colors hover:bg-[#1e2329] ${
                      activeCoin?.id === c.id ? "bg-[#1e2329]" : ""
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-1.5">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleFavorite(c.id);
                        }}
                        aria-label={`Favorite ${c.symbol}`}
                        className="shrink-0 text-[#848e9c] hover:text-[#f0b90b]"
                      >
                        <Star
                          className="h-3 w-3"
                          fill={isFavorite(c.id) ? "#f0b90b" : "none"}
                          color={isFavorite(c.id) ? "#f0b90b" : "currentColor"}
                        />
                      </button>
                      <button
                        type="button"
                        onClick={() => selectPair(c)}
                        className="truncate text-left font-semibold uppercase text-[#eaecef]"
                      >
                        {c.symbol}/USDT
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => selectPair(c)}
                      className="truncate text-right text-[#eaecef]"
                    >
                      {formatPricePlain(c.current_price)}
                    </button>
                    <button
                      type="button"
                      onClick={() => selectPair(c)}
                      className={`truncate text-right font-medium ${
                        c.price_change_percentage_24h >= 0 ? "text-[#0ecb81]" : "text-[#f6465d]"
                      }`}
                    >
                      {formatPercent(c.price_change_percentage_24h)}
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Live Market Trades (matches Binance Screenshot!) */}
          <div className="rounded-lg border border-[#2b3139] bg-[#181a20] p-2.5">
            <div className="mb-2 border-b border-[#2b3139] pb-1.5 text-xs font-semibold text-[#eaecef]">
              Market Trades
            </div>
            <div className="mb-1 grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,0.85fr)] gap-1 text-[10px] text-[#848e9c]">
              <span className="truncate">Price(USDT)</span>
              <span className="truncate text-right">Amount</span>
              <span className="truncate text-right">Time</span>
            </div>
            <div className="h-52 space-y-0.5 overflow-y-auto text-[11px] tabular-nums">
              {(() => {
                const feed = activeCoin?.contractAddress ? dexTrades : stream.recentTrades;
                if (feed.length === 0) {
                  return (
                    <div className="py-6 text-center text-[11px] text-[#848e9c]">
                      {activeCoin?.contractAddress
                        ? "Loading on-chain pool swaps..."
                        : "Loading live trades..."}
                    </div>
                  );
                }
                return feed.map((t, idx) => (
                  <div
                    key={`${t.id}-${idx}`}
                    className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,0.85fr)] gap-1"
                  >
                    <span
                      className={`truncate font-medium ${
                        t.isBuyerMaker ? "text-[#f6465d]" : "text-[#0ecb81]"
                      }`}
                    >
                      {formatPricePlain(t.price)}
                    </span>
                    <span className="truncate text-right text-[#eaecef]">
                      {formatTradeQty(t.qty)}
                    </span>
                    <span className="truncate text-right text-[#848e9c]">
                      {new Date(t.time).toLocaleTimeString([], {
                        hour12: false,
                        hour: "2-digit",
                        minute: "2-digit",
                        second: "2-digit",
                      })}
                    </span>
                  </div>
                ));
              })()}
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Open Orders & History Dock */}
      <div className="rounded border border-[#2b3139] bg-[#181a20]">
        <div className="flex border-b border-[#2b3139] px-4 pt-2 text-xs font-semibold">
          <button
            onClick={() => setBottomTab("orders")}
            className={`border-b-2 px-3 pb-2 transition ${
              bottomTab === "orders"
                ? "border-[#f0b90b] text-[#f0b90b]"
                : "border-transparent text-[#848e9c] hover:text-[#eaecef]"
            }`}
          >
            Open Orders ({openOrders.length})
          </button>
          <button
            onClick={() => setBottomTab("history")}
            className={`border-b-2 px-3 pb-2 transition ${
              bottomTab === "history"
                ? "border-[#f0b90b] text-[#f0b90b]"
                : "border-transparent text-[#848e9c] hover:text-[#eaecef]"
            }`}
          >
            Trade History ({trades.length})
          </button>
        </div>
        <div className="p-3.5">
          {bottomTab === "orders" ? (
            openOrders.length === 0 ? (
              <div className="py-4 text-center text-xs text-[#848e9c]">No open limit orders.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="text-[#848e9c]">
                    <tr>
                      <th className="pb-2">Pair</th>
                      <th className="pb-2">Side</th>
                      <th className="pb-2">Price</th>
                      <th className="pb-2">Amount</th>
                      <th className="pb-2">Total</th>
                      <th className="pb-2 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#2b3139]/60">
                    {openOrders.map((o) => (
                      <tr key={o.id}>
                        <td className="py-2 font-semibold text-[#eaecef]">{o.symbol}/USDT</td>
                        <td
                          className={`py-2 font-semibold ${
                            o.side === "BUY" ? "text-[#0ecb81]" : "text-[#f6465d]"
                          }`}
                        >
                          {o.side}
                        </td>
                        <td className="py-2 font-mono text-[#eaecef]">{formatUsd(o.limitPriceUsd)}</td>
                        <td className="py-2 font-mono text-[#eaecef]">
                          {o.tokenAmount.toFixed(4)} {o.symbol}
                        </td>
                        <td className="py-2 font-mono text-[#848e9c]">${o.amountUsdt.toFixed(2)}</td>
                        <td className="py-2 text-right">
                          <button
                            onClick={() => cancelLimitOrder(o.id)}
                            className="rounded bg-[#2b3139] px-2 py-0.5 text-[11px] text-[#eaecef] hover:bg-[#f6465d]"
                          >
                            Cancel
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          ) : trades.length === 0 ? (
            <div className="py-4 text-center text-xs text-[#848e9c]">No executed trades yet.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="text-[#848e9c]">
                  <tr>
                    <th className="pb-2">Time</th>
                    <th className="pb-2">Side</th>
                    <th className="pb-2">Sold</th>
                    <th className="pb-2">Bought</th>
                    <th className="pb-2 text-right">Fee</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#2b3139]/60">
                  {trades.slice(0, 12).map((t) => (
                    <tr key={t.id}>
                      <td className="py-2 text-[#848e9c]">
                        {new Date(t.timestamp).toLocaleTimeString()}
                      </td>
                      <td
                        className={`py-2 font-semibold ${
                          t.side === "BUY"
                            ? "text-[#0ecb81]"
                            : t.side === "SELL"
                              ? "text-[#f6465d]"
                              : "text-[#f0b90b]"
                        }`}
                      >
                        {t.side}
                      </td>
                      <td className="py-2 font-mono text-[#eaecef]">
                        {t.sellAmount} {t.sellSymbol}
                      </td>
                      <td className="py-2 font-mono text-[#eaecef]">
                        {t.buyAmount} {t.buySymbol}
                      </td>
                      <td className="py-2 text-right font-mono text-[#848e9c]">
                        ${t.feeUsd.toFixed(2)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
