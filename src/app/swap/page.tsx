"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowDownUp, CheckCircle2, ChevronDown, Info, Search, ShieldCheck, Zap } from "lucide-react";
import { CoinIcon } from "@/components/CoinIcon";
import { usePreferences } from "@/components/PreferencesContext";
import { useWallet } from "@/components/WalletContext";
import { formatPricePlain } from "@/lib/format";
import type { MarketCoin, SwapQuote } from "@/lib/types";
import { useBinanceAllTickers } from "@/lib/useBinanceAllTickers";
import { useMarketsList } from "@/lib/useMarketsList";
import { useTokenSearch } from "@/lib/useTokenSearch";

export default function SwapPage() {
  const { formatMoney } = usePreferences();
  const { address, selectedChainId, sandboxBalances, trades, openWalletModal, executeSpotTrade } =
    useWallet();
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
        };
      }),
    [allTickers, baseCoins]
  );

  const [fromCoinId, setFromCoinId] = useState("tether");
  const [toCoinId, setToCoinId] = useState("bitcoin");
  const [customCoins, setCustomCoins] = useState<Record<string, MarketCoin>>({});
  const [fromAmount, setFromAmount] = useState("100");
  const [quote, setQuote] = useState<SwapQuote | null>(null);
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [pickerSide, setPickerSide] = useState<"from" | "to" | null>(null);
  const [pickerSearch, setPickerSearch] = useState("");
  const [status, setStatus] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const resolveCoin = (id: string): MarketCoin | null =>
    customCoins[id] ?? coins.find((c) => c.id === id) ?? coins[0] ?? null;

  const fromCoin = resolveCoin(fromCoinId);
  const toCoin = resolveCoin(toCoinId);

  const fromSym = fromCoin?.symbol.toUpperCase() ?? "USDT";
  const toSym = toCoin?.symbol.toUpperCase() ?? "BTC";
  const fromContract = fromCoin?.contractAddress;
  const toContract = toCoin?.contractAddress;
  const fromDexChain = fromCoin?.dexChainId;
  const toDexChain = toCoin?.dexChainId;
  const fromPrice = fromCoin?.current_price ?? 0;
  const toPrice = toCoin?.current_price ?? 0;
  const hasValidPrices = fromPrice > 0 && toPrice > 0;
  const availFrom = sandboxBalances[fromSym] ?? 0;

  const { mergedResults: swapPickerMerged, dexSearching } = useTokenSearch({
    coins,
    query: pickerSearch,
    enabled: Boolean(pickerSide),
    minLength: 2,
    debounceMs: 240,
  });

  const pickerList = useMemo(
    () => (pickerSearch.trim() ? swapPickerMerged.slice(0, 80) : coins.slice(0, 80)),
    [coins, pickerSearch, swapPickerMerged]
  );

  // Live Swap Quote — depend only on stable primitives so WebSocket price ticks never reset the quote
  useEffect(() => {
    setQuote(null);
    const amt = Number(fromAmount);
    if (!hasValidPrices || !Number.isFinite(amt) || amt <= 0) {
      setQuoteLoading(false);
      return;
    }
    let cancelled = false;
    setQuoteLoading(true);
    const t = setTimeout(async () => {
      try {
        const res = await fetch("/api/quote", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            sellSymbol: fromSym,
            buySymbol: toSym,
            sellAmount: amt,
            sellPriceUsd: fromPrice,
            buyPriceUsd: toPrice,
            chainId: selectedChainId,
            taker: address ?? undefined,
            sellTokenAddress: fromContract,
            buyTokenAddress: toContract,
            sellDexChainId: fromDexChain,
            buyDexChainId: toDexChain,
          }),
        });
        if (!cancelled) {
          if (res.ok) {
            setQuote((await res.json()) as SwapQuote);
            setStatus((prev) => (prev?.type === "err" ? null : prev));
          } else {
            const errData = (await res.json().catch(() => null)) as { error?: string } | null;
            setQuote(null);
            if (errData?.error) {
              setStatus({ type: "err", text: errData.error });
            }
          }
        }
      } catch {
        if (!cancelled) setQuote(null);
      } finally {
        if (!cancelled) setQuoteLoading(false);
      }
    }, 150);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [address, fromAmount, fromCoinId, toCoinId, fromSym, toSym, fromContract, toContract, fromDexChain, toDexChain, hasValidPrices, selectedChainId]);

  const handleFlip = () => {
    setStatus(null);
    setFromCoinId(toCoinId);
    setToCoinId(fromCoinId);
  };

  const handleSelectToken = (coin: MarketCoin) => {
    if (coin.contractAddress) {
      setCustomCoins((prev) => ({ ...prev, [coin.id]: coin }));
    }
    if (pickerSide === "from") {
      if (coin.id === toCoinId) setToCoinId(fromCoinId);
      setFromCoinId(coin.id);
    } else if (pickerSide === "to") {
      if (coin.id === fromCoinId) setFromCoinId(toCoinId);
      setToCoinId(coin.id);
    }
    setPickerSide(null);
    setPickerSearch("");
  };

  const handleSwap = async () => {
    setStatus(null);
    if (!address) {
      openWalletModal();
      return;
    }
    if (!fromCoin || !toCoin || quoteLoading || !quote) {
      setStatus({ type: "err", text: quoteLoading ? "Fetching live quote, please wait..." : "Enter a valid amount to swap." });
      return;
    }
    const amt = Number(fromAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      setStatus({ type: "err", text: "Enter a valid positive amount." });
      return;
    }
    if (
      quote.sellSymbol.toUpperCase() !== fromSym ||
      quote.buySymbol.toUpperCase() !== toSym ||
      Math.abs(Number(quote.sellAmount) - amt) > 1e-6
    ) {
      setStatus({ type: "err", text: "Refreshing live quote, please retry in a moment." });
      return;
    }
    try {
      const rec = await executeSpotTrade({
        side: "SWAP",
        sellSymbol: fromSym,
        sellAmount: amt,
        buySymbol: toSym,
        buyAmount: Number(quote.buyAmount),
        priceUsd: fromCoin.current_price,
        feeUsd: quote.platformFeeUsd,
        quoteToken: quote.quoteToken,
        coinId: fromCoin.contractAddress ? fromCoin.id : toCoin.contractAddress ? toCoin.id : undefined,
        sellContractAddress: fromCoin.contractAddress,
        buyContractAddress: toCoin.contractAddress,
        dexChainId: fromCoin.dexChainId ?? toCoin.dexChainId,
      });
      setStatus({
        type: "ok",
        text: `Swapped ${rec.sellAmount} ${rec.sellSymbol} → ${rec.buyAmount} ${rec.buySymbol}`,
      });
    } catch (err) {
      setStatus({ type: "err", text: err instanceof Error ? err.message : "Swap failed." });
    }
  };

  const swapHistory = trades.filter((t) => t.side === "SWAP").slice(0, 8);
  const unitRate =
    fromCoin && toCoin && toCoin.current_price > 0
      ? fromCoin.current_price / toCoin.current_price
      : 0;

  return (
    <div className="mx-auto w-full max-w-[1100px] space-y-6 py-3 sm:space-y-8 sm:py-8">
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12 lg:gap-8">
        {/* Left: Instant Token Swap Card */}
        <div className="min-w-0 lg:col-span-7">
          <div className="rounded-2xl border border-[#2b3139] bg-[#181a20] p-4 sm:p-6">
            <div className="mb-4 flex flex-wrap items-start justify-between gap-2 sm:mb-5">
              <div className="min-w-0">
                <h1 className="text-lg font-bold text-[#eaecef] sm:text-xl">Bitrate Swap</h1>
                <p className="mt-0.5 text-xs text-[#848e9c] sm:text-sm">
                  Zero-gas instant token conversion at live market rates
                </p>
              </div>
              <span className="shrink-0 rounded-md bg-[#f0b90b]/15 px-2.5 py-1 text-xs font-semibold text-[#f0b90b]">
                0.08% Fee
              </span>
            </div>

            {status && (
              <div
                className={`mb-4 flex items-center gap-2 rounded-lg border px-3.5 py-2.5 text-xs sm:text-sm ${
                  status.type === "ok"
                    ? "border-[#0ecb81]/40 bg-[#0ecb81]/10 text-[#0ecb81]"
                    : "border-amber-500/40 bg-amber-500/10 text-amber-200"
                }`}
              >
                {status.type === "ok" ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                ) : (
                  <Info className="h-4 w-4 shrink-0" />
                )}
                <span>{status.text}</span>
              </div>
            )}

            {/* FROM BOX */}
            <div className="rounded-xl border border-[#2b3139] bg-[#0b0e11] p-3.5 sm:p-4">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-1.5 text-xs text-[#848e9c]">
                <span>From</span>
                <div className="flex items-center gap-2">
                  <span>
                    Available:{" "}
                    <strong className="font-mono text-[#eaecef]">
                      {availFrom < 1 ? availFrom.toFixed(6) : availFrom.toFixed(2)} {fromSym}
                    </strong>
                  </span>
                  {availFrom > 0 && (
                    <button
                      type="button"
                      onClick={() => setFromAmount(String(availFrom))}
                      className="font-semibold text-[#f0b90b] hover:underline"
                    >
                      Max
                    </button>
                  )}
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 sm:gap-3">
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={fromAmount}
                  onChange={(e) => setFromAmount(e.target.value)}
                  placeholder="0.00"
                  className="w-0 min-w-0 flex-1 bg-transparent font-mono text-xl font-bold text-[#eaecef] placeholder-[#474d57] focus:outline-none sm:text-2xl"
                />
                <button
                  type="button"
                  onClick={() => setPickerSide("from")}
                  className="flex shrink-0 items-center gap-1.5 rounded-lg border border-[#2b3139] bg-[#181a20] px-2.5 py-1.5 text-xs font-bold text-[#eaecef] transition hover:border-[#f0b90b] sm:gap-2 sm:px-3 sm:py-2 sm:text-sm"
                >
                  {fromCoin && <CoinIcon src={fromCoin.image} symbol={fromSym} size={20} />}
                  <span>{fromSym}</span>
                  <ChevronDown className="h-3.5 w-3.5 text-[#848e9c] sm:h-4 sm:w-4" />
                </button>
              </div>

              <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-[#848e9c]">
                <span>
                  {fromCoin && Number(fromAmount) > 0
                    ? `≈ ${formatMoney(Number(fromAmount) * fromCoin.current_price)}`
                    : "≈ $0.00"}
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {[0.25, 0.5, 0.75, 1].map((pct) => (
                    <button
                      key={pct}
                      type="button"
                      onClick={() => setFromAmount(String(Number((availFrom * pct).toFixed(6))))}
                      className="rounded border border-[#2b3139] px-2 py-0.5 text-[11px] hover:border-[#f0b90b] hover:text-[#eaecef]"
                    >
                      {pct === 1 ? "Max" : `${pct * 100}%`}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* FLIP DIRECTION BUTTON */}
            <div className="-my-3 relative z-10 flex justify-center">
              <button
                type="button"
                onClick={handleFlip}
                aria-label="Flip swap pair"
                className="flex h-9 w-9 items-center justify-center rounded-full border border-[#2b3139] bg-[#1e2329] text-[#f0b90b] shadow-md transition hover:rotate-180 hover:border-[#f0b90b]"
              >
                <ArrowDownUp className="h-4 w-4" />
              </button>
            </div>

            {/* TO BOX */}
            <div className="rounded-xl border border-[#2b3139] bg-[#0b0e11] p-3.5 sm:p-4">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-1.5 text-xs text-[#848e9c]">
                <span>To (Estimated)</span>
                <span>
                  Balance:{" "}
                  <strong className="font-mono text-[#eaecef]">
                    {(sandboxBalances[toSym] ?? 0).toFixed(4)} {toSym}
                  </strong>
                </span>
              </div>

              <div className="flex items-center justify-between gap-2 sm:gap-3">
                <div className="w-0 min-w-0 flex-1 truncate font-mono text-xl font-bold text-[#eaecef] sm:text-2xl">
                  {quote ? quote.buyAmount : "0.00"}
                </div>
                <button
                  type="button"
                  onClick={() => setPickerSide("to")}
                  className="flex shrink-0 items-center gap-1.5 rounded-lg border border-[#2b3139] bg-[#181a20] px-2.5 py-1.5 text-xs font-bold text-[#eaecef] transition hover:border-[#f0b90b] sm:gap-2 sm:px-3 sm:py-2 sm:text-sm"
                >
                  {toCoin && <CoinIcon src={toCoin.image} symbol={toSym} size={20} />}
                  <span>{toSym}</span>
                  <ChevronDown className="h-3.5 w-3.5 text-[#848e9c] sm:h-4 sm:w-4" />
                </button>
              </div>

              <div className="mt-2 text-xs text-[#848e9c]">
                {toCoin && quote
                  ? `≈ ${formatMoney(Number(quote.buyAmount) * toCoin.current_price)}`
                  : "≈ $0.00"}
              </div>
            </div>

            {/* LIVE RATE & FEE SUMMARY */}
            <div className="mt-4 space-y-2 rounded-xl border border-[#2b3139] bg-[#0b0e11] p-3.5 text-xs sm:text-sm">
              <div className="flex flex-wrap justify-between gap-2">
                <span className="text-[#848e9c]">Rate</span>
                <span className="font-mono text-[#eaecef]">
                  1 {fromSym} = {unitRate > 0 ? formatPricePlain(unitRate) : "—"} {toSym}
                </span>
              </div>
              <div className="flex flex-wrap justify-between gap-2">
                <span className="text-[#848e9c]">Swap Fee</span>
                <span className="font-mono text-[#0ecb81]">
                  {((quote?.platformFeeBps ?? 8) / 100).toFixed(2)}% ({quote ? formatMoney(quote.platformFeeUsd) : "$0.00"})
                  {quote && quote.estimatedGasUsd > 0 ? ` + ~$${quote.estimatedGasUsd.toFixed(2)} est. gas` : ""}
                  {quote && quote.bridgeFeeUsd && quote.bridgeFeeUsd > 0 ? ` + ~$${quote.bridgeFeeUsd.toFixed(2)} bridge` : ""}
                </span>
              </div>
              {quote?.feeWarning && (
                <div className="rounded-lg border border-[#f0b90b]/40 bg-[#f0b90b]/10 px-3 py-2 text-xs text-[#fcd535]">
                  {quote.feeWarning}
                </div>
              )}
              <div className="flex flex-wrap justify-between gap-2">
                <span className="text-[#848e9c]">Settlement</span>
                <span className="text-[#eaecef]">Instant Spot Wallet Fill</span>
              </div>
            </div>

            <button
              type="button"
              onClick={handleSwap}
              disabled={Boolean(address && (quoteLoading || !quote))}
              className="mt-5 w-full rounded-xl bg-[#f0b90b] py-3 text-sm font-bold text-[#0b0e11] transition hover:bg-[#fcd535] disabled:cursor-not-allowed disabled:opacity-60 sm:py-3.5"
            >
              {!address
                ? "Sign In with Google to Swap"
                : quoteLoading
                  ? "Fetching Live Quote..."
                  : `Swap ${fromSym} → ${toSym}`}
            </button>
          </div>
        </div>

        {/* Right: Features + Recent Swaps */}
        <div className="min-w-0 space-y-5 lg:col-span-5">
          <div className="rounded-2xl border border-[#2b3139] bg-[#181a20] p-5 space-y-4">
            <h2 className="text-base font-bold text-[#eaecef]">Why Swap on Bitrate</h2>
            <div className="space-y-3 text-sm">
              <div className="flex items-start gap-3">
                <Zap className="mt-0.5 h-4 w-4 shrink-0 text-[#f0b90b]" />
                <div>
                  <div className="font-semibold text-[#eaecef]">Instant Zero-Gas Execution</div>
                  <p className="text-xs text-[#848e9c]">
                    No waiting for block confirmations or paying volatile Ethereum gas fees on every
                    swap.
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#0ecb81]" />
                <div>
                  <div className="font-semibold text-[#eaecef]">600+ Pairs &amp; Any Token Address</div>
                  <p className="text-xs text-[#848e9c]">
                    Swap major pairs directly or paste any EVM (`0x...`) or Solana token contract
                    address inside the selector.
                  </p>
                </div>
              </div>
            </div>
            <div className="border-t border-[#2b3139] pt-3 text-xs">
              <Link href="/trade" className="font-semibold text-[#f0b90b] hover:underline">
                Need Limit orders &amp; pro candlestick charts? Open Spot Terminal →
              </Link>
            </div>
          </div>

          <div className="rounded-2xl border border-[#2b3139] bg-[#181a20] p-5">
            <h2 className="mb-3 text-base font-bold text-[#eaecef]">Recent Swaps</h2>
            {swapHistory.length === 0 ? (
              <div className="py-6 text-center text-sm text-[#848e9c]">No swaps executed yet.</div>
            ) : (
              <div className="space-y-2.5 text-sm">
                {swapHistory.map((s) => (
                  <div
                    key={s.id}
                    className="flex items-center justify-between rounded-lg border border-[#2b3139] bg-[#0b0e11] px-3 py-2"
                  >
                    <div>
                      <div className="font-semibold text-[#eaecef]">
                        {s.sellAmount} {s.sellSymbol} → {s.buyAmount} {s.buySymbol}
                      </div>
                      <div className="text-xs text-[#848e9c]">
                        {new Date(s.timestamp).toLocaleTimeString()}
                      </div>
                    </div>
                    <span className="rounded bg-[#0ecb81]/15 px-2 py-0.5 text-xs font-semibold text-[#0ecb81]">
                      Filled
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* TOKEN PICKER MODAL */}
      {pickerSide && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-[#2b3139] bg-[#181a20] p-5 shadow-2xl">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-base font-bold text-[#eaecef]">
                Select {pickerSide === "from" ? "Pay" : "Receive"} Token
              </h3>
              <button
                type="button"
                onClick={() => {
                  setPickerSide(null);
                  setPickerSearch("");
                }}
                className="text-sm text-[#848e9c] hover:text-[#eaecef]"
              >
                Close
              </button>
            </div>

            <div className="relative mb-3">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#848e9c]" />
              <input
                type="text"
                value={pickerSearch}
                onChange={(e) => setPickerSearch(e.target.value)}
                placeholder="Search coin or paste 0x / Solana address"
                autoFocus
                className="w-full rounded-lg border border-[#2b3139] bg-[#0b0e11] py-2 pl-9 pr-3 text-sm text-[#eaecef] placeholder-[#848e9c] focus:border-[#f0b90b] focus:outline-none"
              />
            </div>

            <div className="max-h-80 space-y-1 overflow-y-auto">
              {pickerList.length === 0 && dexSearching ? (
                <div className="py-8 text-center text-sm text-[#848e9c]">
                  Resolving on-chain token contract...
                </div>
              ) : pickerList.length === 0 ? (
                <div className="py-8 text-center text-sm text-[#848e9c]">
                  No tokens matched. Paste a contract address to load custom tokens.
                </div>
              ) : (
                pickerList.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => handleSelectToken(c)}
                    className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left transition hover:bg-[#1e2329]"
                  >
                    <div className="flex items-center gap-3">
                      <CoinIcon src={c.image} symbol={c.symbol} size={26} />
                      <div>
                        <div className="text-sm font-bold uppercase text-[#eaecef]">{c.symbol}</div>
                        <div className="text-xs text-[#848e9c]">{c.name}</div>
                      </div>
                    </div>
                    <div className="text-right font-mono text-sm text-[#eaecef]">
                      {formatMoney(c.current_price)}
                    </div>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
