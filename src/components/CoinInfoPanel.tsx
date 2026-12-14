"use client";

import React, { useEffect, useState } from "react";
import { ExternalLink } from "lucide-react";
import type { CoinInfoPayload } from "@/app/api/coin-info/route";
import { formatUsd } from "@/lib/format";
import type { MarketCoin } from "@/lib/types";
import { CoinIcon } from "./CoinIcon";
import { usePreferences } from "./PreferencesContext";

function formatExactSupply(val: number | null | undefined, symbol: string): string {
  if (val === null || val === undefined || val <= 0) return "—";
  return `${Math.round(val).toLocaleString("en-US")} ${symbol.toUpperCase()}`;
}

export function CoinInfoPanel({ coin }: { coin: MarketCoin }) {
  const { formatCompactMoney, formatMoney } = usePreferences();
  const [subTab, setSubTab] = useState<"info" | "params">("info");
  const [info, setInfo] = useState<CoinInfoPayload | null>(null);
  const [globalMcap, setGlobalMcap] = useState<number>(0);

  useEffect(() => {
    const loadGlobal = async () => {
      try {
        const res = await fetch("/api/global");
        if (res.ok) {
          const g = (await res.json()) as { totalMarketCapUsd?: number };
          if (g.totalMarketCapUsd) setGlobalMcap(g.totalMarketCapUsd);
        }
      } catch {
        // Ignore
      }
    };
    void loadGlobal();
  }, []);

  useEffect(() => {
    let cancelled = false;
    setInfo(null);
    const loadInfo = async () => {
      const q = new URLSearchParams({ id: coin.id, symbol: coin.symbol });
      if (coin.contractAddress) q.set("address", coin.contractAddress);
      if (coin.dexChainId) q.set("chain", coin.dexChainId);
      if (globalMcap > 0) q.set("globalMcap", String(globalMcap));
      const res = await fetch(`/api/coin-info?${q.toString()}`);
      if (res.ok && !cancelled) {
        setInfo((await res.json()) as CoinInfoPayload);
      }
    };
    void loadInfo();
    return () => {
      cancelled = true;
    };
  }, [coin.contractAddress, coin.dexChainId, coin.id, coin.symbol, globalMcap]);

  const sym = coin.symbol.toUpperCase();
  const mcap = info?.marketCapUsd || coin.market_cap;
  const fdv =
    info?.fdvUsd ||
    (coin.max_supply && coin.current_price > 0 ? coin.max_supply * coin.current_price : mcap);
  const vol = info?.volume24hUsd || coin.total_volume;
  const volMcapRatio = mcap > 0 && vol > 0 ? ((vol / mcap) * 100).toFixed(2) + "%" : "—";
  const dominance =
    info?.dominancePct !== null && info?.dominancePct !== undefined
      ? `${info.dominancePct.toFixed(4)}%`
      : globalMcap > 0 && mcap > 0
        ? `${((mcap / globalMcap) * 100).toFixed(4)}%`
        : "—";

  const circSupply = info?.circulatingSupply || coin.circulating_supply;
  const maxSupply = info?.maxSupply ?? coin.max_supply;
  const totalSupply = info?.totalSupply ?? coin.total_supply ?? circSupply;

  return (
    <div className="space-y-4 p-4 text-xs">
      {/* Binance-Style Sub-Tabs: Info | Trading Parameters */}
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => setSubTab("info")}
          className={`rounded px-2.5 py-1 text-xs font-semibold transition ${
            subTab === "info"
              ? "bg-[#2b3139] text-[#eaecef]"
              : "text-[#848e9c] hover:text-[#eaecef]"
          }`}
        >
          Info
        </button>
        <button
          type="button"
          onClick={() => setSubTab("params")}
          className={`rounded px-2.5 py-1 text-xs font-semibold transition ${
            subTab === "params"
              ? "bg-[#2b3139] text-[#eaecef]"
              : "text-[#848e9c] hover:text-[#eaecef]"
          }`}
        >
          Trading Parameters
        </button>
      </div>

      {subTab === "info" ? (
        <div className="space-y-4">
          <div className="flex items-center gap-2.5">
            <CoinIcon src={coin.image} symbol={coin.symbol} size={24} />
            <span className="text-base font-bold text-[#eaecef]">{info?.name || coin.name}</span>
          </div>

          <div className="grid gap-6 md:grid-cols-12">
            {/* Left Column: Market Stats (Matches Binance Info Layout) */}
            <div className="space-y-2.5 md:col-span-6">
              <div className="flex justify-between">
                <span className="text-[#848e9c]">Rank</span>
                <span className="font-semibold text-[#eaecef]">
                  {info?.rank || coin.market_cap_rank ? `No. ${info?.rank || coin.market_cap_rank}` : "—"}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#848e9c]">Market Capitalization</span>
                <span className="font-mono font-semibold text-[#eaecef]">
                  {mcap > 0 ? formatCompactMoney(mcap) : "—"}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#848e9c]">Fully Diluted Market Cap</span>
                <span className="font-mono font-semibold text-[#eaecef]">
                  {fdv > 0 ? formatCompactMoney(fdv) : "—"}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#848e9c]">Market Dominance</span>
                <span className="font-mono font-semibold text-[#eaecef]">{dominance}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#848e9c]">Volume</span>
                <span className="font-mono font-semibold text-[#eaecef]">
                  {vol > 0 ? formatCompactMoney(vol) : "—"}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#848e9c]">Volume/Market Cap</span>
                <span className="font-mono font-semibold text-[#eaecef]">{volMcapRatio}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#848e9c]">Circulating Supply</span>
                <span className="font-mono font-semibold text-[#eaecef]">
                  {formatExactSupply(circSupply, sym)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#848e9c]">Maximum Supply</span>
                <span className="font-mono font-semibold text-[#eaecef]">
                  {formatExactSupply(maxSupply, sym)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#848e9c]">Total Supply</span>
                <span className="font-mono font-semibold text-[#eaecef]">
                  {formatExactSupply(totalSupply, sym)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#848e9c]">All-Time High</span>
                <span className="font-mono font-semibold text-[#eaecef]">
                  {info?.athUsd || coin.ath ? formatMoney(info?.athUsd || coin.ath) : "—"}
                  {info?.athDate ? ` (${info.athDate})` : ""}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#848e9c]">All-Time Low</span>
                <span className="font-mono font-semibold text-[#eaecef]">
                  {info?.atlUsd ? formatMoney(info.atlUsd) : "—"}
                  {info?.atlDate ? ` (${info.atlDate})` : ""}
                </span>
              </div>
              {info?.genesisDate && (
                <div className="flex justify-between">
                  <span className="text-[#848e9c]">Issue Date</span>
                  <span className="font-mono text-[#eaecef]">{info.genesisDate}</span>
                </div>
              )}
            </div>

            {/* Right Column: Official Links & Intro */}
            <div className="space-y-4 md:col-span-6">
              <div>
                <h4 className="mb-2.5 text-sm font-bold text-[#eaecef]">Links</h4>
                <div className="space-y-2">
                  {info?.website && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#848e9c]">Website</span>
                      <a
                        href={info.website}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 rounded bg-[#2b3139] px-2.5 py-1 text-[11px] font-medium text-[#eaecef] hover:text-[#f0b90b]"
                      >
                        Official Website <ExternalLink className="h-3 w-3" />
                      </a>
                    </div>
                  )}
                  {info?.whitepaper && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#848e9c]">Whitepaper</span>
                      <a
                        href={info.whitepaper}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 rounded bg-[#2b3139] px-2.5 py-1 text-[11px] font-medium text-[#eaecef] hover:text-[#f0b90b]"
                      >
                        Whitepaper <ExternalLink className="h-3 w-3" />
                      </a>
                    </div>
                  )}
                  {info && info.explorers.length > 0 && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#848e9c]">Block Explorer</span>
                      <div className="flex flex-wrap justify-end gap-1.5">
                        {info.explorers.slice(0, 2).map((url) => {
                          let host = "Explorer";
                          try {
                            host = new URL(url).hostname.replace(/^www\./, "");
                          } catch {
                            // Ignore
                          }
                          return (
                            <a
                              key={url}
                              href={url}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 rounded bg-[#2b3139] px-2 py-1 text-[11px] font-medium text-[#eaecef] hover:text-[#f0b90b]"
                            >
                              {host} <ExternalLink className="h-3 w-3" />
                            </a>
                          );
                        })}
                      </div>
                    </div>
                  )}
                  {info?.github && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#848e9c]">Community / Code</span>
                      <a
                        href={info.github}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 rounded bg-[#2b3139] px-2.5 py-1 text-[11px] font-medium text-[#eaecef] hover:text-[#f0b90b]"
                      >
                        Source / Social <ExternalLink className="h-3 w-3" />
                      </a>
                    </div>
                  )}
                  {!info && (
                    <div className="text-[11px] text-[#848e9c]">Loading official links...</div>
                  )}
                </div>
              </div>

              <div>
                <h4 className="mb-1.5 text-sm font-bold text-[#eaecef]">Intro</h4>
                <p className="max-h-40 overflow-y-auto pr-1 text-[11px] leading-relaxed text-[#848e9c]">
                  {info?.description ||
                    `${coin.name} (${sym}) live market spot pair traded against USDT.`}
                </p>
              </div>
            </div>
          </div>
        </div>
      ) : (
        /* Trading Parameters Sub-Tab */
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2.5 rounded border border-[#2b3139] bg-[#0b0e11] p-3.5">
            <div className="flex justify-between">
              <span className="text-[#848e9c]">Trading Pair</span>
              <span className="font-semibold text-[#eaecef]">{sym}/USDT</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#848e9c]">Spot Maker / Taker Fee</span>
              <span className="font-mono text-[#eaecef]">0.01% / 0.01%</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#848e9c]">Minimum Order Value</span>
              <span className="font-mono text-[#eaecef]">$1.00 USDT</span>
            </div>
          </div>
          <div className="space-y-2.5 rounded border border-[#2b3139] bg-[#0b0e11] p-3.5">
            <div className="flex justify-between">
              <span className="text-[#848e9c]">Current Reference Price</span>
              <span className="font-mono text-[#eaecef]">{formatUsd(coin.current_price)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#848e9c]">Settlement</span>
              <span className="text-[#0ecb81]">Instant (Zero Gas)</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#848e9c]">KYC / Fiat Gate</span>
              <span className="text-[#eaecef]">None (Crypto-Only)</span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
