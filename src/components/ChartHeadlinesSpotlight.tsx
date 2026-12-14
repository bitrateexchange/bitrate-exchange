"use client";

import React, { useEffect, useState } from "react";
import { ChevronDown, ExternalLink, Newspaper, X } from "lucide-react";
import type { NewsItem } from "@/app/api/news/route";
import { CoinIcon } from "./CoinIcon";

function formatTimeAgo(unixSec: number): string {
  const diff = Math.max(1, Math.floor(Date.now() / 1000 - unixSec));
  if (diff < 60) return "Just now";
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)} hours ago`;
  return `${Math.floor(diff / 86400)}d ago`;
}

export function ChartHeadlinesSpotlight({
  symbol,
  coinImage,
}: {
  symbol: string;
  coinImage?: string;
}) {
  const [open, setOpen] = useState(false);
  const [news, setNews] = useState<NewsItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const load = async () => {
      try {
        const res = await fetch(`/api/news?symbol=${encodeURIComponent(symbol.toUpperCase())}`);
        if (res.ok && !cancelled) {
          const json = (await res.json()) as { news: NewsItem[] };
          setNews(json.news ?? []);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void load();
    const timer = setInterval(() => void load(), 120_000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [symbol]);

  const sym = symbol.toUpperCase();
  const visibleNews = expanded ? news.slice(0, 6) : news.slice(0, 2);

  return (
    <>
      {/* Floating Binance-Style Spotlight News Button inside Chart Canvas */}
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        title={`${sym} Headlines & Market Spotlight`}
        aria-label={`${sym} Headlines`}
        className="absolute bottom-10 right-20 z-20 flex h-7 w-7 items-center justify-center rounded-md border border-[#2b3139] bg-[#1e2329]/95 text-[#848e9c] shadow-lg transition hover:border-[#f0b90b] hover:text-[#eaecef]"
      >
        <Newspaper className="h-3.5 w-3.5" />
        <span className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-[#f0b90b]" />
      </button>

      {/* Binance-Style "[SYM] Headlines" Spotlight Modal Card */}
      {open && (
        <div className="animate-fadeIn absolute right-4 top-4 z-30 w-[calc(100%-2rem)] max-w-md rounded-xl border border-[#2b3139] bg-[#1e2329] p-4 shadow-2xl">
          <div className="mb-2 flex items-center justify-between">
            <h3 className="text-base font-bold text-[#eaecef]">{sym} Headlines</h3>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="rounded p-1 text-[#848e9c] hover:bg-[#2b3139] hover:text-[#eaecef]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <p className="mb-3 border-b border-[#2b3139] pb-2.5 text-[11px] leading-relaxed text-[#848e9c]">
            Disclaimer: Includes third-party crypto headlines and market commentary. Digital asset
            prices can be volatile. Do your own research.
          </p>

          <div className="max-h-64 space-y-3 overflow-y-auto pr-1">
            {loading && news.length === 0 ? (
              <div className="py-6 text-center text-xs text-[#848e9c]">
                Loading {sym} market headlines...
              </div>
            ) : visibleNews.length === 0 ? (
              <div className="py-6 text-center text-xs text-[#848e9c]">
                No recent headlines available right now.
              </div>
            ) : (
              visibleNews.map((item) => (
                <div key={item.id} className="space-y-1.5 border-l-2 border-[#2b3139] pl-3">
                  <div className="flex flex-wrap items-center gap-2 text-[11px]">
                    <CoinIcon src={coinImage} symbol={sym} size={16} />
                    <span className="rounded bg-[#2b3139] px-1.5 py-0.5 text-[#eaecef]">
                      {formatTimeAgo(item.publishedAt)}
                    </span>
                    <span className="rounded bg-[#f0b90b]/15 px-1.5 py-0.5 font-semibold text-[#f0b90b]">
                      News
                    </span>
                  </div>
                  <a
                    href={item.url}
                    target="_blank"
                    rel="noreferrer"
                    className="group flex items-start justify-between gap-1.5 text-xs font-bold leading-snug text-[#eaecef] hover:text-[#f0b90b]"
                  >
                    <span>{item.title}</span>
                    <ExternalLink className="mt-0.5 h-3 w-3 shrink-0 opacity-60 group-hover:opacity-100" />
                  </a>
                  {item.summary && (
                    <p className="line-clamp-3 text-[11px] leading-relaxed text-[#848e9c]">
                      {item.summary}
                    </p>
                  )}
                </div>
              ))
            )}
          </div>

          {news.length > 2 && (
            <button
              type="button"
              onClick={() => setExpanded((e) => !e)}
              className="mt-3 flex w-full items-center justify-center gap-1 border-t border-[#2b3139] pt-2 text-xs font-semibold text-[#f0b90b] hover:underline"
            >
              <span>{expanded ? "Show Less" : "View More"}</span>
              <ChevronDown
                className={`h-3.5 w-3.5 transition-transform ${expanded ? "rotate-180" : ""}`}
              />
            </button>
          )}
        </div>
      )}
    </>
  );
}
