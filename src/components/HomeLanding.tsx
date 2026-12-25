"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowRight, ChevronDown, ChevronRight, Globe, QrCode, ShieldCheck, Zap } from "lucide-react";
import type { NewsItem } from "@/app/api/news/route";
import { formatPercent } from "@/lib/format";
import type { GlobalMarketStats } from "@/lib/types";
import { useBinanceAllTickers } from "@/lib/useBinanceAllTickers";
import { useMarketsList } from "@/lib/useMarketsList";
import { CoinIcon } from "./CoinIcon";
import { usePreferences } from "./PreferencesContext";
import { useWallet } from "./WalletContext";

const FAQS = [
  {
    q: "What is Bitrate Exchange (Bitrate DEX) and how is it different?",
    a: "Bitrate Exchange (also known as Bitrate DEX at bitratedex.com) is a zero-KYC crypto spot exchange modeled on Binance's trading workflow. Sign in with Google to get an instant trading account and unique per-coin deposit addresses without uploading ID documents or connecting fiat banks.",
  },
  {
    q: "Do I need KYC or fiat cash to start trading?",
    a: "No. Bitrate is strictly crypto-only with zero KYC gates. Fund your account by sending crypto (BTC, ETH, USDT, USDC, SOL, BNB, TRX, XRP) to your dedicated per-coin deposit addresses via QR code.",
  },
  {
    q: "How do per-coin deposit addresses and amount QR codes work?",
    a: "Inside Deposit Crypto, choose any coin and network (such as BTC SegWit bc1q..., TRC20 T..., Solana, or EVM 0x...) to view your dedicated address. Entering an optional amount generates a wallet-scannable QR payment URI for that exact transfer.",
  },
  {
    q: "Can I trade tokens that are not listed in the Top 100?",
    a: "Yes. Bitrate indexes 600+ active Binance spot pairs, and you can also paste any EVM (0x...) or Solana token contract address into the search bar to pull its live on-chain chart, pool liquidity, and swaps.",
  },
];

const STABLES = new Set(["usdt", "usdc", "dai", "fdusd", "usde", "tusd", "pyusd"]);

export function HomeLanding() {
  const { formatMoney, formatCompactMoney } = usePreferences();
  const { address, isAuthChecking, openWalletModal } = useWallet();
  const { coins } = useMarketsList();
  const liveTickers = useBinanceAllTickers();

  const [marketTab, setMarketTab] = useState<"popular" | "gainers" | "volume">("popular");
  const [globalStats, setGlobalStats] = useState<GlobalMarketStats | null>(null);
  const [news, setNews] = useState<NewsItem[]>([]);
  const [showAllNews, setShowAllNews] = useState(false);
  const [openFaq, setOpenFaq] = useState<number | null>(0);

  useEffect(() => {
    const loadGlobal = async () => {
      try {
        const [gRes, nRes] = await Promise.all([fetch("/api/global"), fetch("/api/news")]);
        if (gRes.ok) setGlobalStats((await gRes.json()) as GlobalMarketStats);
        if (nRes.ok) {
          const nj = (await nRes.json()) as { news: NewsItem[] };
          setNews(nj.news ?? []);
        }
      } catch {
        // Ignore
      }
    };
    void loadGlobal();
  }, []);

  const liveCoins = useMemo(() => {
    return coins.map((c) => {
      const lt = liveTickers[c.symbol.toUpperCase()];
      if (!lt) return c;
      return {
        ...c,
        current_price: lt.price,
        price_change_percentage_24h: lt.change24h,
        total_volume: lt.volume24h > c.total_volume ? lt.volume24h : c.total_volume,
      };
    });
  }, [coins, liveTickers]);

  const cardRows = useMemo(() => {
    if (marketTab === "gainers") {
      return [...liveCoins]
        .filter((c) => !STABLES.has(c.symbol.toLowerCase()) && c.total_volume > 1_000_000)
        .sort((a, b) => (b.price_change_percentage_24h ?? 0) - (a.price_change_percentage_24h ?? 0))
        .slice(0, 5);
    }
    if (marketTab === "volume") {
      return [...liveCoins]
        .filter((c) => !STABLES.has(c.symbol.toLowerCase()))
        .sort((a, b) => b.total_volume - a.total_volume)
        .slice(0, 5);
    }
    return liveCoins.filter((c) => !STABLES.has(c.symbol.toLowerCase())).slice(0, 5);
  }, [liveCoins, marketTab]);

  const topMovers = useMemo(
    () =>
      [...liveCoins]
        .filter((c) => !STABLES.has(c.symbol.toLowerCase()) && c.total_volume > 5_000_000)
        .sort(
          (a, b) =>
            Math.abs(b.price_change_percentage_24h ?? 0) -
            Math.abs(a.price_change_percentage_24h ?? 0)
        )
        .slice(0, 3),
    [liveCoins]
  );

  return (
    <div className="mx-auto max-w-[1200px] space-y-12 py-4 sm:py-8">
      {/* HERO SECTION (Matches Binance.com Home Layout) */}
      <section className="grid grid-cols-1 items-center gap-10 lg:grid-cols-12">
        {/* Left Hero Column */}
        <div className="min-w-0 space-y-6 lg:col-span-6">
          <div className="space-y-2">
            <div className="text-xs font-bold uppercase tracking-[0.18em] text-[#848e9c]">
              Bitrate Exchange · Bitrate DEX (bitratedex.com)
            </div>
            <div className="text-4xl font-extrabold tracking-tight text-[#f0b90b] sm:text-5xl tabular-nums">
              {liveCoins.length > 0 ? `${liveCoins.length}+ PAIRS` : "600+ PAIRS"}
            </div>
            <h1 className="text-4xl font-extrabold leading-tight tracking-tight text-[#eaecef] sm:text-5xl">
              BITRATE — TRADE CRYPTO
              <br />
              WITH ZERO KYC
            </h1>
            <p className="pt-1 text-sm text-[#848e9c] sm:text-base">
              Fast Google onboarding, dedicated multi-chain deposit addresses, and real-time Spot
              execution—without bank gates or ID uploads.
            </p>
          </div>

          {/* Trust Pillars (Matches Binance Laurel Stats) */}
          <div className="flex flex-wrap gap-8 pt-1">
            <div className="flex items-center gap-2.5">
              <div className="flex h-10 w-10 items-center justify-center rounded-full border border-[#f0b90b]/40 bg-[#f0b90b]/10 text-[#f0b90b]">
                <ShieldCheck className="h-5 w-5" />
              </div>
              <div>
                <div className="text-sm font-bold text-[#eaecef]">Zero KYC</div>
                <div className="text-xs text-[#848e9c]">Crypto-Only Access</div>
              </div>
            </div>
            <div className="flex items-center gap-2.5">
              <div className="flex h-10 w-10 items-center justify-center rounded-full border border-[#f0b90b]/40 bg-[#f0b90b]/10 text-[#f0b90b]">
                <Zap className="h-5 w-5" />
              </div>
              <div>
                <div className="text-sm font-bold text-[#eaecef]">0.08% Spot Fee</div>
                <div className="text-xs text-[#848e9c]">Instant Zero-Gas Fill</div>
              </div>
            </div>
          </div>

          {/* Action Row */}
          <div className="flex flex-wrap items-center gap-3 pt-2">
            {address ? (
              <Link
                href="/trade"
                className="inline-flex items-center gap-2 rounded-lg bg-[#f0b90b] px-7 py-3.5 text-sm font-bold text-[#0b0e11] transition hover:bg-[#fcd535]"
              >
                Open Spot Terminal <ArrowRight className="h-4 w-4" />
              </Link>
            ) : isAuthChecking ? (
              <div className="h-12 w-52 rounded-lg border border-[#2b3139] bg-[#181a20] binance-skeleton" />
            ) : (
              <button
                type="button"
                onClick={openWalletModal}
                className="inline-flex items-center gap-2.5 rounded-lg bg-[#f0b90b] px-6 py-3.5 text-sm font-bold text-[#0b0e11] transition hover:bg-[#fcd535]"
              >
                <span className="flex h-5 w-5 items-center justify-center rounded-full bg-[#0b0e11] text-xs font-black text-[#f0b90b]">
                  G
                </span>
                <span>Sign Up with Google</span>
                <span className="rounded bg-[#0b0e11]/15 px-1.5 py-0.5 text-[11px] font-extrabold text-[#0b0e11]">
                  +2,000 BRT
                </span>
              </button>
            )}
            <Link
              href="/markets"
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#2b3139] bg-[#181a20] px-6 py-3.5 text-sm font-semibold text-[#eaecef] transition hover:border-[#f0b90b] hover:text-[#f0b90b]"
            >
              Explore Markets
            </Link>
            <Link
              href="/brt"
              className="inline-flex items-center gap-2 rounded-lg border border-[#2b3139] bg-[#181a20] px-4 py-3.5 text-xs font-semibold text-[#eaecef] transition hover:border-[#f0b90b] hover:text-[#f0b90b]"
            >
              <img src="/bitrate-logo.png" alt="BRT" className="h-4 w-4 rounded-full object-cover" />
              BRT Token Reward
            </Link>
          </div>
        </div>

        {/* Right Hero Column: Stacked Live Cards (Matches Binance Home Cards) */}
        <div className="space-y-4 lg:col-span-6">
          {/* Top Card: Popular / Top Gainer / Top Volume */}
          <div className="rounded-xl border border-[#2b3139] bg-[#181a20] p-4 sm:p-5">
            <div className="mb-3 flex items-center justify-between border-b border-[#2b3139] pb-2.5">
              <div className="flex gap-5 text-sm font-semibold">
                {(
                  [
                    ["popular", "Popular"],
                    ["gainers", "Top Gainer"],
                    ["volume", "Top Volume"],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setMarketTab(key)}
                    className={`relative pb-2.5 -mb-[11px] transition ${
                      marketTab === key
                        ? "text-[#eaecef]"
                        : "text-[#848e9c] hover:text-[#eaecef]"
                    }`}
                  >
                    {label}
                    {marketTab === key && (
                      <span className="absolute bottom-0 left-1/2 h-[3px] w-4 -translate-x-1/2 rounded-full bg-[#f0b90b]" />
                    )}
                  </button>
                ))}
              </div>
              <Link
                href="/markets"
                className="inline-flex items-center gap-0.5 text-xs text-[#848e9c] hover:text-[#f0b90b]"
              >
                View All <ChevronRight className="h-3.5 w-3.5" />
              </Link>
            </div>

            <div className="space-y-1.5">
              {cardRows.length === 0
                ? Array.from({ length: 5 }).map((_, i) => (
                    <div key={i} className="h-9 animate-pulse rounded bg-[#1e2329]" />
                  ))
                : cardRows.map((c) => (
                    <Link
                      key={c.id}
                      href={`/coin/${encodeURIComponent(c.id)}`}
                      className="grid grid-cols-12 items-center rounded-lg px-2 py-2.5 text-sm transition hover:bg-[#1e2329]"
                    >
                      <div className="col-span-5 flex items-center gap-2.5">
                        <CoinIcon src={c.image} symbol={c.symbol} size={26} />
                        <span className="font-bold uppercase text-[#eaecef]">{c.symbol}</span>
                        <span className="truncate text-xs text-[#848e9c]">{c.name}</span>
                      </div>
                      <div className="col-span-4 text-right font-semibold text-[#eaecef] tabular-nums">
                        {formatMoney(c.current_price)}
                      </div>
                      <div
                        className={`col-span-3 text-right font-semibold tabular-nums ${
                          c.price_change_percentage_24h >= 0 ? "text-[#0ecb81]" : "text-[#f6465d]"
                        }`}
                      >
                        {formatPercent(c.price_change_percentage_24h)}
                      </div>
                    </Link>
                  ))}
            </div>
          </div>

          {/* Bottom Card: Live Crypto News Spotlight (Matches Binance Home News Card) */}
          <div className="rounded-2xl border border-[#2b3139] bg-[#181a20] p-4 sm:p-5">
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <span className="text-sm font-bold text-[#eaecef]">News</span>
                {globalStats && (
                  <span className="hidden text-[11px] text-[#848e9c] sm:inline">
                    Cap {formatCompactMoney(globalStats.totalMarketCapUsd)} • BTC Dom{" "}
                    <span className="text-[#f0b90b]">{globalStats.btcDominance.toFixed(1)}%</span>
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => setShowAllNews((v) => !v)}
                className="inline-flex items-center gap-0.5 text-xs text-[#848e9c] hover:text-[#f0b90b]"
              >
                {showAllNews ? "Show Less" : "View All News"}{" "}
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>

            {news.length > 0 ? (
              <div className="space-y-2.5 text-xs">
                {(showAllNews ? news.slice(0, 7) : news.slice(0, 4)).map((item) => (
                  <a
                    key={item.id}
                    href={item.url}
                    target="_blank"
                    rel="noreferrer"
                    className="block rounded px-1 py-0.5 text-[13px] leading-snug text-[#eaecef] transition hover:text-[#f0b90b]"
                  >
                    {item.title}
                  </a>
                ))}
              </div>
            ) : (
              <div className="space-y-1.5 text-xs">
                {topMovers.map((m) => (
                  <Link
                    key={m.id}
                    href={`/trade?coin=${encodeURIComponent(m.id)}`}
                    className="flex items-center justify-between rounded px-2 py-1 hover:bg-[#1e2329]"
                  >
                    <span className="text-[#eaecef]">
                      <strong className="uppercase">{m.symbol}/USDT</strong> active 24h momentum
                    </span>
                    <span
                      className={`font-semibold tabular-nums ${
                        m.price_change_percentage_24h >= 0 ? "text-[#0ecb81]" : "text-[#f6465d]"
                      }`}
                    >
                      {formatPercent(m.price_change_percentage_24h)} →
                    </span>
                  </Link>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* 3-STEP ONBOARDING STRIP */}
      <section className="space-y-5">
        <h2 className="text-xl font-bold text-[#eaecef] sm:text-2xl">
          Start Trading in 3 Simple Steps
        </h2>
        <div className="grid gap-4 md:grid-cols-3">
          {[
            {
              step: "01",
              icon: ShieldCheck,
              title: "Sign In with Google",
              desc: "Create your Bitrate account in seconds—no KYC documents or bank linking required.",
            },
            {
              step: "02",
              icon: QrCode,
              title: "Deposit via Coin QR",
              desc: "Receive dedicated deposit addresses for BTC, EVM, Solana, TRON & XRP with custom amount QRs.",
            },
            {
              step: "03",
              icon: Globe,
              title: "Trade Spot & Any Address",
              desc: "Trade 600+ Binance pairs with live order books, or paste any 0x / Solana contract address.",
            },
          ].map((item) => (
            <div
              key={item.step}
              className="rounded-xl border border-[#2b3139] bg-[#181a20] p-5 transition hover:border-[#f0b90b]/50"
            >
              <div className="mb-3 flex items-center justify-between">
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#f0b90b]/15 text-[#f0b90b]">
                  <item.icon className="h-4 w-4" />
                </div>
                <span className="text-xs font-bold text-[#848e9c]">{item.step}</span>
              </div>
              <h3 className="text-sm font-bold text-[#eaecef]">{item.title}</h3>
              <p className="mt-1.5 text-xs leading-relaxed text-[#848e9c]">{item.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* FAQ SECTION (Classic Binance Home Bottom) */}
      <section className="space-y-4">
        <h2 className="text-xl font-bold text-[#eaecef] sm:text-2xl">
          Frequently Asked Questions
        </h2>
        <div className="divide-y divide-[#2b3139] rounded-xl border border-[#2b3139] bg-[#181a20]">
          {FAQS.map((faq, idx) => {
            const isOpen = openFaq === idx;
            return (
              <div key={faq.q} className="px-5 py-3.5">
                <button
                  type="button"
                  onClick={() => setOpenFaq(isOpen ? null : idx)}
                  className="flex w-full items-center justify-between gap-4 text-left text-sm font-semibold text-[#eaecef]"
                >
                  <span>{faq.q}</span>
                  <ChevronDown
                    className={`h-4 w-4 shrink-0 text-[#848e9c] transition-transform ${
                      isOpen ? "rotate-180 text-[#f0b90b]" : ""
                    }`}
                  />
                </button>
                {isOpen && (
                  <p className="mt-2.5 text-xs leading-relaxed text-[#848e9c]">{faq.a}</p>
                )}
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
