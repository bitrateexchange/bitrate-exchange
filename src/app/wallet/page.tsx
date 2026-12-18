"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import {
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Eye,
  EyeOff,
  FileText,
  Home,
  LogOut,
  Search,
  Settings,
  ShieldCheck,
  User,
  Wallet,
} from "lucide-react";
import { CoinIcon } from "@/components/CoinIcon";
import { CURRENCIES, LANGUAGES, usePreferences } from "@/components/PreferencesContext";
import { useWallet } from "@/components/WalletContext";
import { formatPercent, formatPricePlain, formatUsd } from "@/lib/format";
import { useBinanceAllTickers } from "@/lib/useBinanceAllTickers";
import { useMarketsList } from "@/lib/useMarketsList";

type SectionKey =
  | "dashboard"
  | "assets-overview"
  | "assets-spot"
  | "deposit-addresses"
  | "orders"
  | "account"
  | "settings";

const CORE_ASSET_SYMBOLS = ["BNB", "BTC", "ETH", "USDT", "USDC", "SOL", "XRP", "DOGE", "TRX", "BRT"];
const STABLES = new Set(["usdt", "usdc", "dai", "fdusd", "usde", "tusd", "pyusd"]);

export default function WalletPage() {
  const {
    account,
    isAuthChecking,
    sandboxBalances,
    trades,
    limitOrders,
    transfers,
    openWalletModal,
    cancelLimitOrder,
    signOut,
  } = useWallet();
  const {
    theme,
    toggleTheme,
    language,
    setLanguage,
    currency,
    setCurrencyCode,
    favorites,
    favoriteCoins,
    formatMoney,
  } = usePreferences();
  const { coins: baseCoins } = useMarketsList();
  const liveTickers = useBinanceAllTickers();

  const [section, setSection] = useState<SectionKey>("dashboard");
  const [assetsOpen, setAssetsOpen] = useState(true);
  const [hideBalances, setHideBalances] = useState(false);
  const [valUnit, setValUnit] = useState<"BTC" | "ETH" | "BNB" | "SOL" | "USDT">("BTC");
  const [unitMenuOpen, setUnitMenuOpen] = useState(false);
  const [copiedUid, setCopiedUid] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Dashboard embedded Markets tabs
  const [mktTab, setMktTab] = useState<"holding" | "hot" | "favorite" | "gainers" | "volume">("hot");

  // My Assets filter state
  const [assetViewTab, setAssetViewTab] = useState<"asset" | "account">("asset");
  const [assetSearch, setAssetSearch] = useState("");
  const [hideSmallAssets, setHideSmallAssets] = useState(false);

  // History tab state
  const [ordersTab, setOrdersTab] = useState<"limit" | "spot" | "transfers" | "swap">("limit");

  const coins = useMemo(
    () =>
      baseCoins.map((c) => {
        const lt = liveTickers[c.symbol.toUpperCase()];
        if (!lt) return c;
        return {
          ...c,
          current_price: lt.price,
          price_change_percentage_24h: lt.change24h,
          total_volume: lt.volume24h > c.total_volume ? lt.volume24h : c.total_volume,
        };
      }),
    [liveTickers, baseCoins]
  );

  const priceBySymbol = useMemo(() => {
    const map: Record<string, (typeof coins)[number]> = {};
    for (const c of coins) {
      map[c.symbol.toUpperCase()] = c;
    }
    return map;
  }, [coins]);

  const btcPriceUsd = priceBySymbol.BTC?.current_price || 48000;

  const assetRows = useMemo(() => {
    const heldKeys = Object.keys(sandboxBalances).filter((s) => (sandboxBalances[s] ?? 0) > 0);
    const allSyms = Array.from(new Set([...heldKeys, ...CORE_ASSET_SYMBOLS]));
    return allSyms
      .map((sym) => {
        const coin = priceBySymbol[sym];
        const price = coin?.current_price ?? (sym === "USDT" || sym === "USDC" ? 1 : 0);
        const amount = sandboxBalances[sym] ?? 0;
        const valueUsd = amount * price;
        return {
          symbol: sym,
          name:
            coin?.name ??
            (sym === "USDT" ? "TetherUS" : sym === "BRT" ? "Bitrate Token" : sym),
          coinId: coin?.id ?? sym.toLowerCase(),
          image: coin?.image,
          amount,
          price,
          valueUsd,
        };
      })
      .sort((a, b) => b.valueUsd - a.valueUsd || CORE_ASSET_SYMBOLS.indexOf(a.symbol) - CORE_ASSET_SYMBOLS.indexOf(b.symbol));
  }, [priceBySymbol, sandboxBalances]);

  const filteredAssetRows = useMemo(() => {
    const q = assetSearch.trim().toLowerCase();
    return assetRows.filter((row) => {
      if (hideSmallAssets && row.valueUsd < 1) return false;
      if (q && !row.symbol.toLowerCase().includes(q) && !row.name.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [assetRows, assetSearch, hideSmallAssets]);

  const totalUsd = useMemo(
    () => assetRows.reduce((acc, row) => acc + row.valueUsd, 0),
    [assetRows]
  );
  const totalBtc = btcPriceUsd > 0 ? totalUsd / btcPriceUsd : 0;

  const dashboardMarketRows = useMemo(() => {
    if (mktTab === "holding") {
      const heldCoins = coins.filter((c) => (sandboxBalances[c.symbol.toUpperCase()] ?? 0) > 0);
      if ((sandboxBalances.BRT ?? 0) > 0 && !heldCoins.some((c) => c.symbol.toUpperCase() === "BRT")) {
        heldCoins.push({
          id: "bitrate-token",
          symbol: "brt",
          name: "Bitrate Token",
          image: "/bitrate-logo.png",
          current_price: 0,
          market_cap: 0,
          market_cap_rank: 9999,
          total_volume: 0,
          high_24h: 0,
          low_24h: 0,
          price_change_percentage_24h: 0,
          circulating_supply: 0,
          total_supply: null,
          max_supply: null,
          ath: 0,
        });
      }
      return heldCoins.slice(0, 12);
    }
    if (mktTab === "favorite") {
      const existingIds = new Set(coins.map((c) => c.id));
      const mergedFavPool = [
        ...coins,
        ...Object.values(favoriteCoins).filter((fc) => favorites.includes(fc.id) && !existingIds.has(fc.id)),
      ];
      return mergedFavPool.filter((c) => favorites.includes(c.id)).slice(0, 12);
    }
    if (mktTab === "gainers") {
      return [...coins]
        .filter((c) => !STABLES.has(c.symbol.toLowerCase()) && c.total_volume > 1_000_000)
        .sort((a, b) => (b.price_change_percentage_24h ?? 0) - (a.price_change_percentage_24h ?? 0))
        .slice(0, 12);
    }
    if (mktTab === "volume") {
      return [...coins]
        .filter((c) => !STABLES.has(c.symbol.toLowerCase()))
        .sort((a, b) => b.total_volume - a.total_volume)
        .slice(0, 12);
    }
    return coins.filter((c) => !STABLES.has(c.symbol.toLowerCase())).slice(0, 12);
  }, [coins, favoriteCoins, favorites, mktTab, sandboxBalances]);

  const spotTrades = trades.filter((t) => t.side !== "SWAP");
  const swapTrades = trades.filter((t) => t.side === "SWAP");
  const hasReceivedCrypto =
    transfers.some((tr) => tr.direction === "RECEIVE") || totalUsd > 0 || trades.length > 0;
  const hasTraded = trades.length > 0 || limitOrders.length > 0;
  const getStartedComplete = Boolean(account && hasReceivedCrypto && hasTraded);

  const copyText = async (val: string, key: string) => {
    await navigator.clipboard.writeText(val);
    if (key === "uid") {
      setCopiedUid(true);
      setTimeout(() => setCopiedUid(false), 1600);
    } else {
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1600);
    }
  };

  const unitPriceUsd =
    valUnit === "USDT" ? 1 : priceBySymbol[valUnit]?.current_price || (valUnit === "BTC" ? 48000 : 1);
  const convertedTotal = unitPriceUsd > 0 ? totalUsd / unitPriceUsd : 0;

  const renderEstTotalCard = () => (
    <div className="rounded-xl border border-[#2b3139] bg-[#181a20] p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-base font-semibold text-[#eaecef]">
            <span>Est. Total Value</span>
            <button
              type="button"
              onClick={() => setHideBalances((h) => !h)}
              className="text-[#848e9c] hover:text-[#eaecef]"
              aria-label="Toggle balance visibility"
            >
              {hideBalances ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>

          <div className="mt-2.5 flex items-baseline gap-2">
            <span className="font-mono text-[32px] font-bold leading-none text-[#eaecef] tabular-nums">
              {hideBalances
                ? "******"
                : convertedTotal === 0 || valUnit === "USDT"
                  ? convertedTotal.toFixed(2)
                  : convertedTotal < 1
                    ? convertedTotal.toFixed(4)
                    : convertedTotal.toFixed(2)}
            </span>
            <div className="relative">
              <button
                type="button"
                onClick={() => setUnitMenuOpen((o) => !o)}
                className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-sm font-semibold text-[#eaecef] transition hover:bg-[#2b3139] hover:text-[#f0b90b]"
                aria-label="Select valuation currency"
              >
                <span>{valUnit}</span>
                <ChevronDown
                  className={`h-3.5 w-3.5 text-[#848e9c] transition-transform ${
                    unitMenuOpen ? "rotate-180" : ""
                  }`}
                />
              </button>

              {unitMenuOpen && (
                <div className="absolute left-0 top-full z-40 mt-1 w-28 rounded-lg border border-[#2b3139] bg-[#1e2329] py-1 shadow-xl">
                  {(["BTC", "ETH", "BNB", "SOL", "USDT"] as const).map((u) => (
                    <button
                      key={u}
                      type="button"
                      onClick={() => {
                        setValUnit(u);
                        setUnitMenuOpen(false);
                      }}
                      className={`flex w-full items-center justify-between px-3 py-1.5 text-left text-xs font-semibold transition hover:bg-[#2b3139] ${
                        valUnit === u ? "text-[#f0b90b]" : "text-[#eaecef]"
                      }`}
                    >
                      <span>{u}</span>
                      {valUnit === u && <Check className="h-3 w-3" />}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="mt-1.5 font-mono text-sm text-[#848e9c] tabular-nums">
            {hideBalances ? "≈ ******" : `≈ ${formatMoney(totalUsd)}`}
          </div>
          <div className="mt-2 text-xs text-[#848e9c]">
            Today&apos;s PnL{" "}
            <span className="font-mono text-[#eaecef]">
              {hideBalances ? "******" : "+ $0.00 (0.00%)"}
            </span>
          </div>
          {account && (
            <div className="mt-3.5 inline-flex flex-wrap items-center gap-2.5 rounded-lg border border-[#2b3139] bg-[#0b0e11] px-3 py-1.5 text-xs">
              <CoinIcon src="/bitrate-logo.png" symbol="BRT" size={18} />
              <span className="font-semibold text-[#eaecef]">Bitrate Token:</span>
              <span className="font-mono font-bold text-[#f0b90b]">
                {hideBalances ? "**** BRT" : `${(sandboxBalances.BRT ?? 0).toLocaleString()} BRT`}
              </span>
              <span className="text-[11px] text-[#848e9c]">($0.00 Pre-Launch)</span>
              <Link href="/brt" className="font-semibold text-[#f0b90b] hover:underline">
                View →
              </Link>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={openWalletModal}
            className="rounded-md bg-[#2b3139] px-4 py-2 text-sm font-semibold text-[#eaecef] transition hover:bg-[#363d47]"
          >
            Receive
          </button>
          <button
            type="button"
            onClick={openWalletModal}
            className="rounded-md bg-[#2b3139] px-4 py-2 text-sm font-semibold text-[#eaecef] transition hover:bg-[#363d47]"
          >
            Send
          </button>
          <button
            type="button"
            onClick={() => {
              setOrdersTab("transfers");
              setSection("orders");
            }}
            className="rounded-md bg-[#2b3139] px-4 py-2 text-sm font-semibold text-[#eaecef] transition hover:bg-[#363d47]"
          >
            History
          </button>
        </div>
      </div>
    </div>
  );

  const renderMyAssetsCard = () => (
    <div className="rounded-xl border border-[#2b3139] bg-[#181a20] p-4 sm:p-6">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-bold text-[#eaecef] sm:text-xl">My Assets</h2>
        <Link
          href="/markets"
          className="inline-flex items-center gap-0.5 text-xs font-medium text-[#eaecef] hover:text-[#f0b90b] sm:text-sm"
        >
          View All {coins.length > 0 ? `${coins.length}+` : ""} Coins <ChevronRight className="h-4 w-4 text-[#848e9c]" />
        </Link>
      </div>

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-[#2b3139] pb-3 text-sm">
        <div className="flex items-center gap-6 font-semibold">
          {(
            [
              ["asset", "Asset View"],
              ["account", "Account View"],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setAssetViewTab(key)}
              className={`relative pb-3 -mb-[13px] transition ${
                assetViewTab === key ? "text-[#eaecef]" : "text-[#848e9c] hover:text-[#eaecef]"
              }`}
            >
              {label}
              {assetViewTab === key && (
                <span className="absolute bottom-0 left-1/2 h-[3px] w-6 -translate-x-1/2 rounded-full bg-[#f0b90b]" />
              )}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-4">
          <div className="relative">
            <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#848e9c]" />
            <input
              type="text"
              value={assetSearch}
              onChange={(e) => setAssetSearch(e.target.value)}
              placeholder="Search coin"
              className="w-40 rounded-md border border-[#2b3139] bg-[#0b0e11] py-1.5 pl-8 pr-2.5 text-xs text-[#eaecef] placeholder-[#848e9c] focus:border-[#f0b90b] focus:outline-none"
            />
          </div>
          <button
            type="button"
            role="checkbox"
            aria-checked={hideSmallAssets}
            onClick={() => setHideSmallAssets((v) => !v)}
            className="flex cursor-pointer items-center gap-2 text-xs text-[#848e9c] transition hover:text-[#eaecef]"
          >
            <span
              className={`flex h-4 w-4 items-center justify-center rounded-[4px] border transition ${
                hideSmallAssets
                  ? "border-[#f0b90b] bg-[#f0b90b] text-[#181a20]"
                  : "border-[#474d57] bg-[#181a20] hover:border-[#848e9c]"
              }`}
            >
              {hideSmallAssets && <Check className="h-3 w-3 stroke-[3]" />}
            </span>
            <span>Hide assets &lt; 1 USD</span>
          </button>
        </div>
      </div>

      {assetViewTab === "account" ? (
        <div className="flex items-center justify-between rounded-lg border border-[#2b3139] bg-[#0b0e11] p-4 text-sm">
          <div>
            <div className="font-bold text-[#eaecef]">Spot Account</div>
            <div className="mt-0.5 text-xs text-[#848e9c]">Zero-KYC crypto-only spot wallet</div>
          </div>
          <div className="text-right font-mono">
            <div className="font-bold text-[#eaecef]">
              {hideBalances ? "******" : `${totalBtc.toFixed(4)} BTC`}
            </div>
            <div className="text-xs text-[#848e9c]">
              {hideBalances ? "≈ ******" : `≈ ${formatMoney(totalUsd)}`}
            </div>
          </div>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs sm:text-sm">
            <thead className="text-xs text-[#848e9c]">
              <tr>
                <th className="pb-3 pr-2 font-medium">Asset</th>
                <th className="pb-3 px-2 text-right font-medium">Amount</th>
                <th className="hidden pb-3 px-2 text-right font-medium sm:table-cell">Asset Price</th>
                <th className="pb-3 pl-2 text-right font-medium">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#2b3139]/50">
              {filteredAssetRows.length === 0 ? (
                <tr>
                  <td colSpan={4} className="py-8 text-center text-sm text-[#848e9c]">
                    No assets match your current filter.
                  </td>
                </tr>
              ) : (
                filteredAssetRows.map((row) => (
                  <tr key={row.symbol} className="transition hover:bg-[#1e2329]">
                    <td className="py-3 pr-2 sm:py-3.5">
                      <div className="flex items-center gap-2.5 sm:gap-3">
                        <CoinIcon src={row.image} symbol={row.symbol} size={26} />
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-[#eaecef] sm:text-sm">{row.symbol}</div>
                          <div className="hidden text-xs text-[#848e9c] sm:block">{row.name}</div>
                          <div className="font-mono text-[11px] text-[#848e9c] tabular-nums sm:hidden">
                            {formatMoney(row.price)}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="py-3 px-2 text-right font-mono tabular-nums sm:py-3.5">
                      <div className="text-xs font-semibold text-[#eaecef] sm:text-sm">
                        {hideBalances
                          ? "****"
                          : row.amount === 0
                            ? "0.00"
                            : row.amount < 1
                              ? row.amount.toFixed(6)
                              : row.amount.toFixed(2)}
                      </div>
                      <div className="text-[11px] text-[#848e9c] sm:text-xs">
                        {hideBalances ? "****" : formatMoney(row.valueUsd)}
                      </div>
                    </td>
                    <td className="hidden py-3.5 px-2 text-right font-mono text-sm text-[#eaecef] tabular-nums sm:table-cell">
                      {formatMoney(row.price)}
                    </td>
                    <td className="py-3 pl-2 text-right sm:py-3.5">
                      <div className="inline-flex items-center gap-2.5 whitespace-nowrap text-xs sm:gap-3.5 sm:text-sm">
                        {row.symbol === "BRT" ? (
                          <Link
                            href="/brt"
                            className="rounded border border-[#f0b90b]/40 bg-[#f0b90b]/10 px-2.5 py-0.5 text-xs font-semibold text-[#f0b90b] hover:bg-[#f0b90b]/20"
                          >
                            Pre-Launch
                          </Link>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={openWalletModal}
                              className="font-medium text-[#eaecef] underline decoration-[#474d57] underline-offset-4 hover:text-[#f0b90b]"
                            >
                              Receive
                            </button>
                            <Link
                              href={`/trade?coin=${encodeURIComponent(row.coinId)}`}
                              className="font-medium text-[#f0b90b] hover:underline"
                            >
                              Trade
                            </Link>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );

  return (
    <div className="mx-auto flex w-full max-w-[1360px] flex-col gap-4 lg:flex-row lg:gap-6">
      {/* MOBILE HORIZONTAL NAVIGATION BAR */}
      <div className="lg:hidden">
        <div className="no-scrollbar flex flex-nowrap items-center gap-1.5 overflow-x-auto rounded-xl border border-[#2b3139] bg-[#181a20] p-1.5 whitespace-nowrap">
          {(
            [
              ["dashboard", "Dashboard"],
              ["assets-overview", "Assets"],
              ["assets-spot", "Spot"],
              ["deposit-addresses", "Deposit"],
              ["orders", "History"],
              ["account", "Account"],
              ["settings", "Settings"],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setSection(key)}
              className={`shrink-0 rounded-lg px-3 py-2 text-xs font-semibold transition ${
                section === key
                  ? "bg-[#2b3139] text-[#f0b90b]"
                  : "text-[#848e9c] hover:text-[#eaecef]"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* DESKTOP LEFT SIDEBAR NAVIGATION (Matches Binance Account Sidebar) */}
      <aside className="hidden w-60 shrink-0 lg:block">
        <nav className="flex flex-col space-y-1 rounded-xl border border-[#2b3139] bg-[#181a20] p-2.5">
          <button
            type="button"
            onClick={() => setSection("dashboard")}
            className={`flex items-center gap-3 rounded-lg px-3.5 py-2.5 text-sm font-medium transition ${
              section === "dashboard"
                ? "bg-[#2b3139] font-semibold text-[#eaecef]"
                : "text-[#848e9c] hover:bg-[#1e2329] hover:text-[#eaecef]"
            }`}
          >
            <Home className="h-4 w-4 shrink-0" />
            <span>Dashboard</span>
          </button>

          {/* Expandable Assets Group */}
          <div className="w-auto lg:w-full">
            <button
              type="button"
              onClick={() => setAssetsOpen((o) => !o)}
              className={`flex w-full items-center justify-between gap-2 rounded-lg px-3.5 py-2.5 text-sm font-medium transition ${
                section.startsWith("assets") || section === "deposit-addresses"
                  ? "font-semibold text-[#eaecef]"
                  : "text-[#848e9c] hover:bg-[#1e2329] hover:text-[#eaecef]"
              }`}
            >
              <span className="flex items-center gap-3">
                <Wallet className="h-4 w-4 shrink-0" />
                <span>Assets</span>
              </span>
              <ChevronDown
                className={`hidden h-4 w-4 transition-transform lg:block ${
                  assetsOpen ? "rotate-180" : ""
                }`}
              />
            </button>

            {assetsOpen && (
              <div className="mt-1 flex gap-1 pl-2 lg:flex-col lg:pl-8">
                {(
                  [
                    ["assets-overview", "Overview"],
                    ["assets-spot", "Spot"],
                    ["deposit-addresses", "Deposit Addresses"],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setSection(key)}
                    className={`rounded-lg px-3 py-2 text-left text-sm transition ${
                      section === key
                        ? "bg-[#2b3139] font-medium text-[#eaecef]"
                        : "text-[#848e9c] hover:text-[#eaecef]"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => setSection("orders")}
            className={`flex items-center gap-3 rounded-lg px-3.5 py-2.5 text-sm font-medium transition ${
              section === "orders"
                ? "bg-[#2b3139] font-semibold text-[#eaecef]"
                : "text-[#848e9c] hover:bg-[#1e2329] hover:text-[#eaecef]"
            }`}
          >
            <FileText className="h-4 w-4 shrink-0" />
            <span>History</span>
          </button>

          <button
            type="button"
            onClick={() => setSection("account")}
            className={`flex items-center gap-3 rounded-lg px-3.5 py-2.5 text-sm font-medium transition ${
              section === "account"
                ? "bg-[#2b3139] font-semibold text-[#eaecef]"
                : "text-[#848e9c] hover:bg-[#1e2329] hover:text-[#eaecef]"
            }`}
          >
            <User className="h-4 w-4 shrink-0" />
            <span>Account</span>
          </button>

          <button
            type="button"
            onClick={() => setSection("settings")}
            className={`flex items-center gap-3 rounded-lg px-3.5 py-2.5 text-sm font-medium transition ${
              section === "settings"
                ? "bg-[#2b3139] font-semibold text-[#eaecef]"
                : "text-[#848e9c] hover:bg-[#1e2329] hover:text-[#eaecef]"
            }`}
          >
            <Settings className="h-4 w-4 shrink-0" />
            <span>Settings</span>
          </button>
        </nav>
      </aside>

      {/* MAIN CONTENT PANEL */}
      <div className="min-w-0 flex-1 space-y-5">
        {section === "dashboard" && (
          <>
            {/* User Identity Header Bar (Matches Binance Dashboard Top Card) */}
            <div className="flex flex-wrap items-center justify-between gap-5 rounded-xl border border-[#2b3139] bg-[#181a20] p-6">
              <div className="flex items-center gap-4">
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#2b3139] text-lg font-bold text-[#f0b90b]">
                  {account ? account.name.slice(0, 1).toUpperCase() : <User className="h-6 w-6" />}
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h1 className="text-xl font-bold text-[#eaecef]">
                      {account
                        ? account.name
                        : isAuthChecking
                          ? "Restoring Session..."
                          : "Bitrate Spot Account"}
                    </h1>
                    <span className="rounded bg-[#0ecb81]/15 px-2 py-0.5 text-xs font-semibold text-[#0ecb81]">
                      Zero-KYC
                    </span>
                    {account?.experienceLevel && (
                      <span className="rounded bg-[#2b3139] px-2 py-0.5 text-xs capitalize text-[#f0b90b]">
                        {account.experienceLevel}
                      </span>
                    )}
                  </div>
                  <div className="mt-1 text-sm text-[#848e9c]">
                    {account
                      ? account.email
                      : isAuthChecking
                        ? "Checking your signed-in Bitrate account..."
                        : "Sign in with Google to activate your account & per-coin deposit addresses."}
                  </div>
                </div>
              </div>

              {account ? (
                <div className="flex flex-wrap items-center gap-6 text-sm">
                  <div>
                    <div className="text-xs text-[#848e9c]">UID</div>
                    <div className="mt-0.5 flex items-center gap-1.5 font-mono font-semibold text-[#eaecef]">
                      <span>{account.uid}</span>
                      <button
                        type="button"
                        onClick={() => void copyText(account.uid, "uid")}
                        className="text-[#848e9c] hover:text-[#f0b90b]"
                        aria-label="Copy UID"
                      >
                        {copiedUid ? (
                          <Check className="h-3.5 w-3.5 text-[#0ecb81]" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                      </button>
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-[#848e9c]">Spot Tier</div>
                    <div className="mt-0.5 font-semibold text-[#eaecef]">Regular User</div>
                  </div>
                </div>
              ) : isAuthChecking ? (
                <div className="h-10 w-40 rounded-lg bg-[#2b3139] binance-skeleton" />
              ) : (
                <button
                  type="button"
                  onClick={openWalletModal}
                  className="rounded-lg bg-[#f0b90b] px-5 py-2.5 text-sm font-bold text-[#0b0e11] hover:bg-[#fcd535]"
                >
                  Sign In with Google
                </button>
              )}
            </div>

            {/* Get Started Stepper (Auto-removed once all 3 steps are completed) */}
            {!isAuthChecking && !getStartedComplete && (
              <div className="space-y-3">
                <h2 className="text-xl font-bold text-[#eaecef]">Get Started</h2>
                <div className="grid gap-3.5 md:grid-cols-3">
                  <div
                    className={`rounded-xl border p-5 ${
                      account
                        ? "border-[#0ecb81]/40 bg-[#181a20]"
                        : "border-[#f0b90b]/60 bg-[#181a20]"
                    }`}
                  >
                    <div className="mb-2 flex items-center justify-between text-xs">
                      <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#2b3139] font-bold text-[#eaecef]">
                        1
                      </span>
                      <span className={account ? "font-semibold text-[#0ecb81]" : "text-[#f0b90b]"}>
                        {account ? "Completed" : "Step 1"}
                      </span>
                    </div>
                    <div className="text-base font-bold text-[#eaecef]">
                      {account ? "Google Account Ready" : "Create Account"}
                    </div>
                    <p className="mt-1.5 text-sm text-[#848e9c]">
                      {account
                        ? "Zero-KYC spot trading & multi-chain deposit addresses active."
                        : "Sign in with Google—no ID upload or verification gates."}
                    </p>
                    {!account && (
                      <button
                        type="button"
                        onClick={openWalletModal}
                        className="mt-3.5 rounded-md bg-[#f0b90b] px-4 py-2 text-sm font-bold text-[#0b0e11] hover:bg-[#fcd535]"
                      >
                        Sign In with Google
                      </button>
                    )}
                  </div>

                  <div
                    className={`rounded-xl border p-5 ${
                      hasReceivedCrypto
                        ? "border-[#0ecb81]/40 bg-[#181a20]"
                        : "border-[#2b3139] bg-[#181a20]"
                    }`}
                  >
                    <div className="mb-2 flex items-center justify-between text-xs">
                      <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#2b3139] font-bold text-[#eaecef]">
                        2
                      </span>
                      <span className={hasReceivedCrypto ? "font-semibold text-[#0ecb81]" : "text-[#848e9c]"}>
                        {hasReceivedCrypto ? "Completed" : "Pending"}
                      </span>
                    </div>
                    <div className="text-base font-bold text-[#eaecef]">Receive Crypto</div>
                    <p className="mt-1.5 text-sm text-[#848e9c]">
                      Get per-coin addresses &amp; custom amount QR codes to receive crypto.
                    </p>
                    <button
                      type="button"
                      onClick={openWalletModal}
                      className="mt-3.5 rounded-md border border-[#2b3139] bg-[#2b3139] px-4 py-2 text-sm font-semibold text-[#eaecef] hover:border-[#f0b90b] hover:text-[#f0b90b]"
                    >
                      Receive or Send Crypto
                    </button>
                  </div>

                  <div
                    className={`rounded-xl border p-5 ${
                      hasTraded
                        ? "border-[#0ecb81]/40 bg-[#181a20]"
                        : "border-[#2b3139] bg-[#181a20]"
                    }`}
                  >
                    <div className="mb-2 flex items-center justify-between text-xs">
                      <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#2b3139] font-bold text-[#eaecef]">
                        3
                      </span>
                      <span className={hasTraded ? "font-semibold text-[#0ecb81]" : "text-[#848e9c]"}>
                        {hasTraded ? "Completed" : "Ready"}
                      </span>
                    </div>
                    <div className="text-base font-bold text-[#eaecef]">Trade</div>
                    <p className="mt-1.5 text-sm text-[#848e9c]">
                      Place Market &amp; Limit Spot orders or paste any token contract address.
                    </p>
                    <Link
                      href="/trade"
                      className="mt-3.5 inline-block rounded-md border border-[#2b3139] bg-[#2b3139] px-4 py-2 text-sm font-semibold text-[#eaecef] hover:border-[#f0b90b] hover:text-[#f0b90b]"
                    >
                      Open Spot Terminal
                    </Link>
                  </div>
                </div>
              </div>
            )}

            {/* Est. Total Value Card */}
            {renderEstTotalCard()}

            {/* Embedded Markets Widget (Matches Binance Dashboard Markets Card) */}
            <div className="rounded-xl border border-[#2b3139] bg-[#181a20] p-6">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-xl font-bold text-[#eaecef]">Markets</h2>
                <Link
                  href="/markets"
                  className="inline-flex items-center gap-0.5 text-sm text-[#848e9c] hover:text-[#f0b90b]"
                >
                  More <ChevronRight className="h-4 w-4" />
                </Link>
              </div>

              <div className="mb-4 flex flex-wrap gap-6 border-b border-[#2b3139] pb-3 text-sm font-semibold">
                {(
                  [
                    ["holding", "Holding"],
                    ["hot", "Hot"],
                    ["favorite", "Favorite"],
                    ["gainers", "Top Gainers"],
                    ["volume", "24h Volume"],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setMktTab(key)}
                    className={`relative pb-3 -mb-[13px] transition ${
                      mktTab === key ? "text-[#eaecef]" : "text-[#848e9c] hover:text-[#eaecef]"
                    }`}
                  >
                    {label}
                    {mktTab === key && (
                      <span className="absolute bottom-0 left-1/2 h-[3px] w-5 -translate-x-1/2 rounded-full bg-[#f0b90b]" />
                    )}
                  </button>
                ))}
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="text-xs text-[#848e9c]">
                    <tr>
                      <th className="pb-3 font-medium">Coin</th>
                      <th className="pb-3 text-right font-medium">Coin Price</th>
                      <th className="pb-3 text-right font-medium">Change</th>
                      <th className="pb-3 text-right font-medium">Trade</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#2b3139]/50">
                    {dashboardMarketRows.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="py-8 text-center text-sm text-[#848e9c]">
                          {mktTab === "holding"
                            ? "You currently have no active coin holdings. Deposit crypto to get started."
                            : mktTab === "favorite"
                              ? "No favorite pairs yet. Star pairs on Markets or Spot."
                              : "Loading market pairs..."}
                        </td>
                      </tr>
                    ) : (
                      dashboardMarketRows.map((c) => {
                        const ch = c.price_change_percentage_24h ?? 0;
                        const isBrt = c.symbol.toUpperCase() === "BRT";
                        return (
                          <tr key={c.id} className="transition hover:bg-[#1e2329]">
                            <td className="py-3">
                              <Link
                                href={isBrt ? "/brt" : `/coin/${encodeURIComponent(c.id)}`}
                                className="flex items-center gap-3"
                              >
                                <CoinIcon src={c.image} symbol={c.symbol} size={28} />
                                <div>
                                  <div className="font-bold uppercase text-[#eaecef]">{c.symbol}</div>
                                  <div className="text-xs text-[#848e9c]">
                                    {isBrt
                                      ? `${(sandboxBalances.BRT ?? 0).toLocaleString()} BRT • ${c.name}`
                                      : c.name}
                                  </div>
                                </div>
                              </Link>
                            </td>
                            <td className="py-3 text-right font-mono tabular-nums">
                              <div className="font-semibold text-[#eaecef]">
                                {isBrt ? "$0.00" : formatPricePlain(c.current_price)}
                              </div>
                              <div className="text-xs text-[#848e9c]">
                                {isBrt ? "Pre-Launch" : formatMoney(c.current_price)}
                              </div>
                            </td>
                            <td
                              className={`py-3 text-right font-mono font-semibold tabular-nums ${
                                ch >= 0 ? "text-[#0ecb81]" : "text-[#f6465d]"
                              }`}
                            >
                              {isBrt ? "—" : formatPercent(ch)}
                            </td>
                            <td className="py-3 text-right">
                              {isBrt ? (
                                <Link
                                  href="/brt"
                                  className="font-medium text-[#f0b90b] underline decoration-[#f0b90b]/40 underline-offset-4 hover:text-[#fcd535]"
                                >
                                  View BRT
                                </Link>
                              ) : (
                                <Link
                                  href={`/trade?coin=${encodeURIComponent(c.id)}`}
                                  className="font-medium text-[#eaecef] underline decoration-[#474d57] underline-offset-4 hover:text-[#f0b90b]"
                                >
                                  Trade
                                </Link>
                              )}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}

        {(section === "assets-overview" || section === "assets-spot") && (
          <>
            {renderEstTotalCard()}
            {renderMyAssetsCard()}
          </>
        )}

        {section === "deposit-addresses" && (
          <div className="rounded-xl border border-[#2b3139] bg-[#181a20] p-5">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-[#eaecef]">Multi-Chain Deposit Addresses</h2>
                <p className="text-xs text-[#848e9c]">
                  Dedicated blockchain deposit addresses assigned to your Bitrate Spot account
                </p>
              </div>
              {account ? (
                <button
                  type="button"
                  onClick={openWalletModal}
                  className="rounded-md bg-[#f0b90b] px-4 py-1.5 text-xs font-bold text-[#0b0e11] hover:bg-[#fcd535]"
                >
                  Open Deposit QR Generator
                </button>
              ) : isAuthChecking ? (
                <div className="h-7 w-32 rounded bg-[#2b3139] binance-skeleton" />
              ) : (
                <button
                  type="button"
                  onClick={openWalletModal}
                  className="rounded-md bg-[#f0b90b] px-4 py-1.5 text-xs font-bold text-[#0b0e11] hover:bg-[#fcd535]"
                >
                  Sign In with Google
                </button>
              )}
            </div>

            {account?.depositAddresses ? (
              <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
                {[
                  { label: "EVM (ETH / BSC / Base / Arbitrum / POL)", val: account.depositAddresses.evm },
                  { label: "Bitcoin (BTC SegWit)", val: account.depositAddresses.btc },
                  { label: "Solana (SOL / SPL)", val: account.depositAddresses.sol },
                  { label: "TRON (TRX / TRC20)", val: account.depositAddresses.tron },
                  {
                    label: `XRP Ledger (Tag: ${account.depositAddresses.xrpTag})`,
                    val: account.depositAddresses.xrp,
                  },
                ].map((item) => (
                  <div
                    key={item.label}
                    className="flex min-w-0 items-center justify-between gap-2 rounded-lg border border-[#2b3139] bg-[#0b0e11] px-3 py-2.5 sm:px-3.5"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[11px] text-[#848e9c]">{item.label}</div>
                      <div className="break-all font-mono text-[11px] text-[#eaecef] sm:truncate sm:text-xs">
                        {item.val}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void copyText(item.val, item.label)}
                      className="shrink-0 rounded bg-[#1e2329] px-2.5 py-1 text-[11px] font-semibold text-[#f0b90b]"
                    >
                      {copiedKey === item.label ? "Copied" : "Copy"}
                    </button>
                  </div>
                ))}
              </div>
            ) : isAuthChecking ? (
              <div className="h-32 rounded-lg border border-[#2b3139] bg-[#0b0e11] binance-skeleton" />
            ) : (
              <div className="rounded-lg border border-[#2b3139] bg-[#0b0e11] p-6 text-center text-xs text-[#848e9c]">
                Sign in with Google to generate your dedicated per-coin deposit addresses.
              </div>
            )}
          </div>
        )}

        {section === "orders" && (
          <div className="rounded-xl border border-[#2b3139] bg-[#181a20] p-5">
            <div className="no-scrollbar mb-4 flex flex-nowrap gap-5 overflow-x-auto border-b border-[#2b3139] pb-2.5 text-xs font-semibold whitespace-nowrap">
              {(
                [
                  ["limit", `Limit (${limitOrders.length})`],
                  ["spot", `Spot Trade (${spotTrades.length})`],
                  ["transfers", `Send & Receive (${transfers.length})`],
                  ["swap", `Swap (${swapTrades.length})`],
                ] as const
              ).map(([tabKey, label]) => (
                <button
                  key={tabKey}
                  type="button"
                  onClick={() => setOrdersTab(tabKey)}
                  className={`shrink-0 transition ${
                    ordersTab === tabKey ? "text-[#f0b90b]" : "text-[#848e9c] hover:text-[#eaecef]"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {ordersTab === "limit" && (
              limitOrders.length === 0 ? (
                <div className="py-8 text-center text-xs text-[#848e9c]">No limit orders placed yet.</div>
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
                        <th className="pb-2">Status</th>
                        <th className="pb-2 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#2b3139]/60">
                      {limitOrders.map((o) => (
                        <tr key={o.id}>
                          <td className="py-2 font-semibold text-[#eaecef]">{o.symbol}/USDT</td>
                          <td className={o.side === "BUY" ? "py-2 font-semibold text-[#0ecb81]" : "py-2 font-semibold text-[#f6465d]"}>
                            {o.side}
                          </td>
                          <td className="py-2 font-mono text-[#eaecef]">{formatUsd(o.limitPriceUsd)}</td>
                          <td className="py-2 font-mono text-[#eaecef]">
                            {o.tokenAmount.toFixed(4)} {o.symbol}
                          </td>
                          <td className="py-2 font-mono text-[#848e9c]">${o.amountUsdt.toFixed(2)}</td>
                          <td className="py-2 capitalize text-[#848e9c]">{o.status}</td>
                          <td className="py-2 text-right">
                            {o.status === "open" ? (
                              <button
                                type="button"
                                onClick={() => cancelLimitOrder(o.id)}
                                className="rounded bg-[#2b3139] px-2.5 py-0.5 text-[11px] text-[#eaecef] hover:bg-[#f6465d]"
                              >
                                Cancel
                              </button>
                            ) : (
                              <span className="text-[11px] text-[#848e9c]">—</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )
            )}

            {ordersTab === "spot" && (
              spotTrades.length === 0 ? (
                <div className="py-8 text-center text-xs text-[#848e9c]">No spot trades executed yet.</div>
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
                      {spotTrades.map((t) => (
                        <tr key={t.id}>
                          <td className="py-2 text-[#848e9c]">
                            {new Date(t.timestamp).toLocaleString()}
                          </td>
                          <td className={t.side === "BUY" ? "py-2 font-semibold text-[#0ecb81]" : "py-2 font-semibold text-[#f6465d]"}>
                            {t.side}
                          </td>
                          <td className="py-2 font-mono text-[#eaecef]">
                            {t.sellAmount} {t.sellSymbol}
                          </td>
                          <td className="py-2 font-mono text-[#eaecef]">
                            {t.buyAmount} {t.buySymbol}
                          </td>
                          <td className="py-2 text-right font-mono text-[#848e9c]">
                            ${t.feeUsd.toFixed(4)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )
            )}

            {ordersTab === "transfers" && (
              transfers.length === 0 ? (
                <div className="py-8 text-center text-xs text-[#848e9c]">
                  No crypto receives or sends recorded yet.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[680px] text-left text-xs">
                    <thead className="text-[#848e9c]">
                      <tr>
                        <th className="pb-2">Time</th>
                        <th className="pb-2">Type</th>
                        <th className="pb-2">Coin &amp; Amount</th>
                        <th className="pb-2">Network</th>
                        <th className="pb-2">From</th>
                        <th className="pb-2">To</th>
                        <th className="pb-2 text-right">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#2b3139]/60">
                      {transfers.map((tr) => (
                        <tr key={tr.id}>
                          <td className="py-2.5 text-[#848e9c] whitespace-nowrap">
                            {new Date(tr.timestamp).toLocaleString()}
                          </td>
                          <td className="py-2.5">
                            <span
                              className={`rounded px-2 py-0.5 text-[11px] font-semibold ${
                                tr.direction === "RECEIVE"
                                  ? "bg-[#0ecb81]/15 text-[#0ecb81]"
                                  : "bg-[#f0b90b]/15 text-[#f0b90b]"
                              }`}
                            >
                              {tr.direction === "RECEIVE" ? "Receive" : "Send"}
                            </span>
                          </td>
                          <td className="py-2.5 font-mono text-[#eaecef] whitespace-nowrap">
                            {tr.direction === "RECEIVE" ? "+" : "-"}
                            {tr.amount} {tr.symbol}
                            {tr.feeAmount ? (
                              <span className="ml-1 text-[10px] text-[#848e9c]">
                                (Fee {tr.feeAmount})
                              </span>
                            ) : null}
                          </td>
                          <td className="py-2.5 uppercase text-[#848e9c]">{tr.networkId}</td>
                          <td className="py-2.5 font-mono text-[11px] text-[#eaecef]">
                            {tr.fromAddress ? (
                              <span title={tr.fromAddress}>
                                {tr.fromAddress.length > 14
                                  ? `${tr.fromAddress.slice(0, 8)}...${tr.fromAddress.slice(-6)}`
                                  : tr.fromAddress}
                              </span>
                            ) : (
                              <span className="text-[#848e9c]">External Wallet</span>
                            )}
                          </td>
                          <td className="py-2.5 font-mono text-[11px] text-[#eaecef]">
                            {tr.toAddress ? (
                              <span title={tr.toAddress}>
                                {tr.toAddress.length > 14
                                  ? `${tr.toAddress.slice(0, 8)}...${tr.toAddress.slice(-6)}`
                                  : tr.toAddress}
                              </span>
                            ) : (
                              <span className="text-[#848e9c]">—</span>
                            )}
                          </td>
                          <td className="py-2.5 text-right whitespace-nowrap">
                            <span className="text-[#0ecb81] capitalize">
                              {tr.status.replace(/_/g, " ")}
                            </span>
                            {tr.txHash ? (
                              <span
                                title={tr.txHash}
                                className="ml-1.5 font-mono text-[10px] text-[#848e9c]"
                              >
                                ({tr.txHash.slice(0, 6)}..{tr.txHash.slice(-4)})
                              </span>
                            ) : null}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )
            )}

            {ordersTab === "swap" && (
              swapTrades.length === 0 ? (
                <div className="py-8 text-center text-xs text-[#848e9c]">No swaps executed yet.</div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="text-[#848e9c]">
                      <tr>
                        <th className="pb-2">Time</th>
                        <th className="pb-2">Paid</th>
                        <th className="pb-2">Received</th>
                        <th className="pb-2">Chain / Venue</th>
                        <th className="pb-2 text-right">Fee</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#2b3139]/60">
                      {swapTrades.map((s) => (
                        <tr key={s.id}>
                          <td className="py-2 text-[#848e9c]">
                            {new Date(s.timestamp).toLocaleString()}
                          </td>
                          <td className="py-2 font-mono text-[#eaecef]">
                            {s.sellAmount} {s.sellSymbol}
                          </td>
                          <td className="py-2 font-mono font-semibold text-[#0ecb81]">
                            +{s.buyAmount} {s.buySymbol}
                          </td>
                          <td className="py-2 text-[#848e9c]">{s.chainName}</td>
                          <td className="py-2 text-right font-mono text-[#848e9c]">
                            ${s.feeUsd.toFixed(4)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )
            )}
          </div>
        )}

        {section === "account" && (
          <div className="rounded-xl border border-[#2b3139] bg-[#181a20] p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-[#eaecef]">Account Profile</h2>
              <span className="inline-flex items-center gap-1 rounded bg-[#0ecb81]/15 px-2.5 py-0.5 text-xs font-semibold text-[#0ecb81]">
                <ShieldCheck className="h-3.5 w-3.5" /> Zero KYC Active
              </span>
            </div>

            {account ? (
              <div className="space-y-4 text-xs">
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="rounded-lg border border-[#2b3139] bg-[#0b0e11] p-3">
                    <div className="text-[#848e9c]">Name</div>
                    <div className="mt-1 font-semibold text-[#eaecef]">{account.name}</div>
                  </div>
                  <div className="rounded-lg border border-[#2b3139] bg-[#0b0e11] p-3">
                    <div className="text-[#848e9c]">Google Email</div>
                    <div className="mt-1 font-semibold text-[#eaecef]">{account.email}</div>
                  </div>
                  <div className="rounded-lg border border-[#2b3139] bg-[#0b0e11] p-3">
                    <div className="text-[#848e9c]">Account UID</div>
                    <div className="mt-1 font-mono font-semibold text-[#f0b90b]">{account.uid}</div>
                  </div>
                  <div className="rounded-lg border border-[#2b3139] bg-[#0b0e11] p-3">
                    <div className="text-[#848e9c]">Trading Experience / Age</div>
                    <div className="mt-1 font-semibold capitalize text-[#eaecef]">
                      {account.experienceLevel ?? "Standard"}
                      {account.age ? ` • Age ${account.age}` : ""}
                    </div>
                  </div>
                </div>
                <div className="flex items-center justify-between gap-3 rounded-lg border border-[#2b3139] bg-[#0b0e11] p-3.5">
                  <div className="flex items-center gap-3">
                    <img
                      src="/bitrate-logo.png"
                      alt="BRT"
                      className="h-9 w-9 shrink-0 rounded-full border border-[#2b3139] object-cover"
                    />
                    <div>
                      <div className="font-bold text-[#eaecef]">Bitrate Token (BRT)</div>
                      <div className="text-[11px] text-[#848e9c]">
                        Pre-Launch Token Allocation ($0.00 current value)
                      </div>
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="font-mono text-sm font-bold text-[#f0b90b]">
                      {(sandboxBalances.BRT ?? 0).toLocaleString()} BRT
                    </div>
                    <Link
                      href="/brt"
                      className="text-[11px] text-[#eaecef] hover:text-[#f0b90b] hover:underline"
                    >
                      View BRT Token
                    </Link>
                  </div>
                </div>
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={signOut}
                    className="inline-flex items-center gap-1.5 rounded border border-[#f6465d]/40 px-3 py-1.5 text-xs font-semibold text-[#f6465d] hover:bg-[#f6465d]/10"
                  >
                    <LogOut className="h-3.5 w-3.5" /> Sign Out
                  </button>
                </div>
              </div>
            ) : isAuthChecking ? (
              <div className="h-28 rounded-lg border border-[#2b3139] bg-[#0b0e11] binance-skeleton" />
            ) : (
              <div className="rounded-lg border border-[#2b3139] bg-[#0b0e11] p-6 text-center text-xs text-[#848e9c]">
                Sign in with Google to view your profile details.
              </div>
            )}
          </div>
        )}

        {section === "settings" && (
          <div className="rounded-xl border border-[#2b3139] bg-[#181a20] p-5 space-y-4 text-xs">
            <h2 className="text-base font-bold text-[#eaecef]">Preferences &amp; Settings</h2>
            <div className="grid gap-4 sm:grid-cols-3">
              <div className="rounded-lg border border-[#2b3139] bg-[#0b0e11] p-3.5">
                <div className="mb-2 text-[#848e9c]">Theme</div>
                <button
                  type="button"
                  onClick={toggleTheme}
                  className="w-full rounded bg-[#2b3139] py-2 font-semibold capitalize text-[#eaecef] hover:text-[#f0b90b]"
                >
                  {theme} Mode (Switch)
                </button>
              </div>
              <div className="rounded-lg border border-[#2b3139] bg-[#0b0e11] p-3.5">
                <div className="mb-2 text-[#848e9c]">Display Currency</div>
                <select
                  value={currency.code}
                  onChange={(e) => setCurrencyCode(e.target.value)}
                  className="w-full rounded border border-[#2b3139] bg-[#181a20] px-2.5 py-2 font-semibold text-[#eaecef]"
                >
                  {CURRENCIES.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="rounded-lg border border-[#2b3139] bg-[#0b0e11] p-3.5">
                <div className="mb-2 text-[#848e9c]">Language</div>
                <select
                  value={language}
                  onChange={(e) => setLanguage(e.target.value)}
                  className="w-full rounded border border-[#2b3139] bg-[#181a20] px-2.5 py-2 font-semibold text-[#eaecef]"
                >
                  {LANGUAGES.map((l) => (
                    <option key={l.code} value={l.code}>
                      {l.nativeName} ({l.englishName})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 rounded-lg border border-[#2b3139] bg-[#0b0e11] p-3.5">
              <div className="flex items-center gap-3">
                <img
                  src="/bitrate-logo.png"
                  alt="BRT"
                  className="h-8 w-8 shrink-0 rounded-full border border-[#2b3139] object-cover"
                />
                <div>
                  <div className="font-bold text-[#eaecef]">Bitrate Token (BRT) Allocation</div>
                  <div className="text-[11px] text-[#848e9c]">
                    Pre-launch reward balance ($0.00 value until blockchain TGE)
                  </div>
                </div>
              </div>
              <div className="text-right">
                <div className="font-mono text-sm font-bold text-[#f0b90b]">
                  {account ? `${(sandboxBalances.BRT ?? 0).toLocaleString()} BRT` : "2,000 BRT on Sign Up"}
                </div>
                <Link href="/brt" className="text-[11px] text-[#eaecef] hover:text-[#f0b90b] hover:underline">
                  BRT Token Details →
                </Link>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
