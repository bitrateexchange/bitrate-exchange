"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Globe, Moon, Search, Sun, User, Wallet } from "lucide-react";
import { shortenAddress } from "@/lib/format";
import type { MarketCoin } from "@/lib/types";
import { useMarketsList } from "@/lib/useMarketsList";
import { CoinIcon } from "./CoinIcon";
import { CURRENCIES, LANGUAGES, usePreferences } from "./PreferencesContext";
import { useWallet } from "./WalletContext";

function looksLikeAddress(q: string): boolean {
  const s = q.trim();
  return /^0x[a-fA-F0-9]{12,42}$/.test(s) || /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s);
}

export function Navbar() {
  const pathname = usePathname();
  const router = useRouter();
  const [quickQuery, setQuickQuery] = useState("");
  const [searchFocused, setSearchFocused] = useState(false);
  const { coins: allCoins } = useMarketsList();
  const [dexHits, setDexHits] = useState<MarketCoin[]>([]);
  const [searchingDex, setSearchingDex] = useState(false);

  // Language & Currency Popover state (matches Binance Globe popover)
  const [localeOpen, setLocaleOpen] = useState(false);
  const [langFilter, setLangFilter] = useState("");
  const [currFilter, setCurrFilter] = useState("");

  const {
    theme,
    toggleTheme,
    language,
    setLanguage,
    currency,
    setCurrencyCode,
    formatMoney,
    t,
  } = usePreferences();

  const {
    account,
    address,
    sandboxBalances,
    openWalletModal,
  } = useWallet();

  const navLinks = [
    { href: "/markets", label: t("markets") },
    { href: "/trade", label: t("spot") },
    { href: "/swap", label: t("swap") },
    { href: "/wallet", label: t("assets") },
    { href: "/about", label: t("about") },
  ];

  useEffect(() => {
    const q = quickQuery.trim();
    if (!q || (!looksLikeAddress(q) && q.length < 2)) {
      setDexHits([]);
      setSearchingDex(false);
      return;
    }
    const localHits = allCoins.filter(
      (c) =>
        c.symbol.toLowerCase().includes(q.toLowerCase()) ||
        c.name.toLowerCase().includes(q.toLowerCase())
    );
    if (!looksLikeAddress(q) && localHits.length > 0) {
      setDexHits([]);
      setSearchingDex(false);
      return;
    }

    let cancelled = false;
    setSearchingDex(true);
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/token-lookup?q=${encodeURIComponent(q)}`);
        if (res.ok && !cancelled) {
          const json = (await res.json()) as { tokens: MarketCoin[] };
          setDexHits(json.tokens ?? []);
        }
      } finally {
        if (!cancelled) setSearchingDex(false);
      }
    }, 220);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [allCoins, quickQuery]);

  const searchResults = useMemo(() => {
    const q = quickQuery.trim().toLowerCase();
    if (!q) return [];
    if (looksLikeAddress(q)) return dexHits;
    const local = allCoins
      .filter((c) => c.symbol.toLowerCase().includes(q) || c.name.toLowerCase().includes(q))
      .slice(0, 8);
    return local.length > 0 ? local : dexHits;
  }, [allCoins, dexHits, quickQuery]);

  const filteredLanguages = useMemo(() => {
    const q = langFilter.trim().toLowerCase();
    if (!q) return LANGUAGES;
    return LANGUAGES.filter(
      (l) => l.nativeName.toLowerCase().includes(q) || l.englishName.toLowerCase().includes(q)
    );
  }, [langFilter]);

  const filteredCurrencies = useMemo(() => {
    const q = currFilter.trim().toLowerCase();
    if (!q) return CURRENCIES;
    return CURRENCIES.filter(
      (c) => c.code.toLowerCase().includes(q) || c.label.toLowerCase().includes(q)
    );
  }, [currFilter]);

  const navigateToCoin = (c: MarketCoin) => {
    setQuickQuery("");
    setSearchFocused(false);
    if (c.contractAddress) {
      router.push(
        `/trade?address=${encodeURIComponent(c.contractAddress)}&chain=${encodeURIComponent(c.dexChainId || "ethereum")}`
      );
    } else {
      router.push(`/trade?coin=${encodeURIComponent(c.id)}`);
    }
  };

  const handleQuickSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = quickQuery.trim();
    if (!q) return;
    if (searchResults[0]) {
      navigateToCoin(searchResults[0]);
      return;
    }
    if (looksLikeAddress(q)) {
      setQuickQuery("");
      setSearchFocused(false);
      router.push(`/trade?address=${encodeURIComponent(q)}`);
    }
  };

  return (
    <header className="sticky top-0 z-40 border-b border-[#2b3139] bg-[#181a20]">
      <div className="mx-auto flex h-14 max-w-[1600px] items-center justify-between gap-3 px-3 sm:px-5">
        {/* Left: Brand + Nav */}
        <div className="flex items-center gap-6">
          <Link href="/" className="flex items-center gap-2 select-none">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/bitrate-logo.png"
              alt="Bitrate"
              className="h-[26px] w-[26px] shrink-0 object-contain"
            />
            <span className="text-[17px] font-bold uppercase tracking-[0.11em] text-[#f0b90b]">
              BITRATE
            </span>
          </Link>

          <nav className="hidden items-center gap-1 md:flex">
            {navLinks.map((link) => {
              const active = pathname?.startsWith(link.href);
              return (
                <Link
                  key={link.href}
                  href={link.href}
                  className={`relative px-3 py-4 text-sm font-medium transition ${
                    active ? "text-[#f0b90b]" : "text-[#eaecef] hover:text-[#f0b90b]"
                  }`}
                >
                  {link.label}
                  {active && (
                    <span className="absolute bottom-0 left-3 right-3 h-0.5 bg-[#f0b90b]" />
                  )}
                </Link>
              );
            })}
          </nav>
        </div>

        {/* Right: Search + Mode + Chain + Account + Language/Currency + Theme */}
        <div className="flex items-center gap-2">
          <div className="relative hidden lg:block">
            <form onSubmit={handleQuickSubmit}>
              <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#848e9c]" />
              <input
                type="text"
                value={quickQuery}
                onFocus={() => setSearchFocused(true)}
                onBlur={() => setTimeout(() => setSearchFocused(false), 180)}
                onChange={(e) => setQuickQuery(e.target.value)}
                placeholder="Search coin or paste 0x / Solana address"
                className="w-60 rounded border border-[#2b3139] bg-[#0b0e11] py-1.5 pl-8 pr-2.5 text-xs text-[#eaecef] placeholder-[#848e9c] focus:border-[#f0b90b] focus:outline-none"
              />
            </form>

            {searchFocused && quickQuery.trim().length > 0 && (
              <div className="absolute right-0 top-full z-50 mt-1.5 w-80 rounded border border-[#2b3139] bg-[#181a20] p-1.5 shadow-2xl">
                {searchingDex && searchResults.length === 0 ? (
                  <div className="px-3 py-3 text-center text-xs text-[#848e9c]">
                    Searching markets &amp; on-chain tokens...
                  </div>
                ) : searchResults.length === 0 ? (
                  <div className="px-3 py-3 text-center text-xs text-[#848e9c]">
                    {looksLikeAddress(quickQuery)
                      ? "Looking up token contract..."
                      : "No coin found. Paste a contract address to load any token."}
                  </div>
                ) : (
                  searchResults.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onMouseDown={() => navigateToCoin(c)}
                      className="flex w-full items-center justify-between rounded px-2.5 py-2 text-xs hover:bg-[#1e2329]"
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <CoinIcon src={c.image} symbol={c.symbol} size={18} />
                        <span className="font-bold uppercase text-[#eaecef]">{c.symbol}/USDT</span>
                        <span className="max-w-[80px] truncate text-[#848e9c]">{c.name}</span>
                        {c.dexChainId && (
                          <span className="rounded bg-[#2b3139] px-1 py-0.5 text-[9px] font-semibold uppercase text-[#f0b90b]">
                            {c.dexChainId}
                          </span>
                        )}
                      </div>
                      <span className="shrink-0 font-mono text-[#eaecef]">
                        {formatMoney(c.current_price)}
                      </span>
                    </button>
                  ))
                )}
              </div>
            )}
          </div>

          {address ? (
            <div className="flex items-center gap-1.5">
              <button
                onClick={openWalletModal}
                className="rounded bg-[#f0b90b] px-3 py-1.5 text-xs font-semibold text-[#0b0e11] hover:bg-[#fcd535]"
              >
                {t("deposit")}
              </button>
              <Link
                href="/wallet"
                className="flex items-center gap-1.5 rounded border border-[#2b3139] bg-[#0b0e11] px-2.5 py-1.5 text-xs text-[#eaecef] hover:border-[#474d57]"
                title="Account Dashboard & Assets"
              >
                <User className="h-3.5 w-3.5 text-[#f0b90b]" />
                <span className="hidden md:inline">{account?.name?.split(" ")[0] || "Dashboard"}</span>
                <span className="font-mono text-[#848e9c]">{shortenAddress(address, 3)}</span>
                <span className="hidden rounded bg-[#1e2329] px-1.5 py-0.5 font-mono text-[10px] text-[#0ecb81] lg:inline">
                  {formatMoney(sandboxBalances.USDT ?? 0)}
                </span>
              </Link>
            </div>
          ) : (
            <button
              onClick={openWalletModal}
              className="flex items-center gap-1.5 rounded bg-[#f0b90b] px-3.5 py-1.5 text-xs font-semibold text-[#0b0e11] hover:bg-[#fcd535]"
            >
              <Wallet className="h-3.5 w-3.5" />
              {t("signIn")}
            </button>
          )}

          {/* Language & Currency Globe Picker (Matches Binance Screenshot) */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setLocaleOpen((o) => !o)}
              className="flex items-center gap-1 rounded p-1.5 text-[#eaecef] hover:bg-[#1e2329] hover:text-[#f0b90b]"
              title={`Language & Currency (${currency.code})`}
              aria-label="Language and currency settings"
            >
              <Globe className="h-4 w-4" />
            </button>

            {localeOpen && (
              <div className="absolute right-0 top-full z-50 mt-2 w-[340px] rounded-lg border border-[#2b3139] bg-[#181a20] p-3.5 shadow-2xl sm:w-[400px]">
                <div className="grid grid-cols-2 gap-4">
                  {/* Language Column */}
                  <div>
                    <div className="mb-2 text-xs font-medium text-[#848e9c]">Language</div>
                    <input
                      type="text"
                      value={langFilter}
                      onChange={(e) => setLangFilter(e.target.value)}
                      placeholder="Search"
                      className="mb-2 w-full rounded border border-[#2b3139] bg-[#0b0e11] px-2.5 py-1 text-xs text-[#eaecef] placeholder-[#848e9c] focus:border-[#f0b90b] focus:outline-none"
                    />
                    <div className="max-h-60 space-y-1 overflow-y-auto pr-1">
                      {filteredLanguages.map((lang) => (
                        <button
                          key={lang.code}
                          type="button"
                          onClick={() => {
                            setLanguage(lang.code);
                            setLocaleOpen(false);
                          }}
                          className={`block w-full rounded px-2 py-1.5 text-left transition hover:bg-[#1e2329] ${
                            language === lang.code ? "text-[#f0b90b]" : "text-[#eaecef]"
                          }`}
                        >
                          <div className="text-xs font-semibold">{lang.nativeName}</div>
                          <div className="text-[11px] text-[#848e9c]">{lang.englishName}</div>
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Currency Column */}
                  <div>
                    <div className="mb-2 text-xs font-medium text-[#848e9c]">Currency</div>
                    <input
                      type="text"
                      value={currFilter}
                      onChange={(e) => setCurrFilter(e.target.value)}
                      placeholder="Search"
                      className="mb-2 w-full rounded border border-[#2b3139] bg-[#0b0e11] px-2.5 py-1 text-xs text-[#eaecef] placeholder-[#848e9c] focus:border-[#f0b90b] focus:outline-none"
                    />
                    <div className="max-h-60 space-y-1 overflow-y-auto pr-1">
                      {filteredCurrencies.map((cur) => (
                        <button
                          key={cur.code}
                          type="button"
                          onClick={() => {
                            setCurrencyCode(cur.code);
                            setLocaleOpen(false);
                          }}
                          className={`block w-full rounded px-2 py-1.5 text-left text-xs font-semibold transition hover:bg-[#1e2329] ${
                            currency.code === cur.code ? "text-[#f0b90b]" : "text-[#eaecef]"
                          }`}
                        >
                          {cur.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Light / Dark Theme Toggle (Matches Binance Sun/Moon Icon) */}
          <button
            type="button"
            onClick={toggleTheme}
            className="rounded p-1.5 text-[#eaecef] hover:bg-[#1e2329] hover:text-[#f0b90b]"
            title={theme === "dark" ? "Switch to Light Mode" : "Switch to Dark Mode"}
            aria-label="Toggle light or dark theme"
          >
            {theme === "dark" ? <Sun className="h-4 w-4 text-[#f0b90b]" /> : <Moon className="h-4 w-4" />}
          </button>
        </div>
      </div>

      {/* Mobile Nav */}
      <div className="flex items-center justify-around border-t border-[#2b3139] py-1.5 text-xs md:hidden">
        {navLinks.map((link) => {
          const active = pathname?.startsWith(link.href);
          return (
            <Link
              key={link.href}
              href={link.href}
              className={`px-2 py-1 font-medium ${active ? "text-[#f0b90b]" : "text-[#848e9c]"}`}
            >
              {link.label}
            </Link>
          );
        })}
      </div>
    </header>
  );
}
