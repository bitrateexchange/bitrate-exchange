"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { formatPercent } from "@/lib/format";
import { useBinanceAllTickers } from "@/lib/useBinanceAllTickers";

const FOOTER_PAIRS = [
  { sym: "BTC", id: "bitcoin" },
  { sym: "ETH", id: "ethereum" },
  { sym: "SOL", id: "solana" },
  { sym: "BNB", id: "binancecoin" },
  { sym: "XRP", id: "ripple" },
  { sym: "DOGE", id: "dogecoin" },
];

function formatCompactPrice(val: number): string {
  if (val < 1) return val.toFixed(4);
  if (val < 100) return val.toFixed(2);
  return val.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function LiveFooterTicker() {
  const pathname = usePathname();
  const tickers = useBinanceAllTickers();
  const hasFeed = Object.keys(tickers).length > 0;

  if (!pathname?.startsWith("/trade")) {
    return null;
  }

  return (
    <footer className="fixed bottom-0 left-0 right-0 z-30 hidden h-7 items-center justify-between border-t border-[#2b3139] bg-[#181a20] px-4 text-[11px] sm:flex">
      <div className="flex items-center gap-4 overflow-hidden">
        <div className="flex shrink-0 items-center gap-1.5 text-[#0ecb81]">
          <span className="relative flex h-2 w-2">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#0ecb81] opacity-60" />
            <span className="relative inline-flex h-2 w-2 rounded-full bg-[#0ecb81]" />
          </span>
          <span className="font-medium">{hasFeed ? "Stable connection" : "Connecting..."}</span>
        </div>

        <div className="flex items-center gap-5 overflow-x-auto tabular-nums">
          {FOOTER_PAIRS.map((p) => {
            const t = tickers[p.sym];
            if (!t) return null;
            return (
              <Link
                key={p.sym}
                href={`/trade?coin=${p.id}`}
                className="flex shrink-0 items-center gap-1.5 transition hover:opacity-80"
              >
                <span className="font-semibold text-[#eaecef]">{p.sym}/USDT</span>
                <span className={t.change24h >= 0 ? "text-[#0ecb81]" : "text-[#f6465d]"}>
                  {formatPercent(t.change24h)}
                </span>
                <span className="text-[#848e9c]">{formatCompactPrice(t.price)}</span>
              </Link>
            );
          })}
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-3 text-[#848e9c]">
        <Link href="/privacy" className="transition hover:text-[#eaecef]">
          Privacy
        </Link>
        <Link href="/terms" className="transition hover:text-[#eaecef]">
          Terms
        </Link>
        <span>Bitrate Spot • Zero KYC</span>
      </div>
    </footer>
  );
}
