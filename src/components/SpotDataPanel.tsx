"use client";

import React, { useEffect, useState } from "react";
import type { FlowRow, SpotDataPayload } from "@/app/api/spot-data/route";
import { formatCompactNumber, formatCompactUsd } from "@/lib/format";
import type { MarketCoin } from "@/lib/types";

function fmtQty(n: number): string {
  const abs = Math.abs(n);
  if (abs >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (abs >= 10_000) return `${(n / 1_000).toFixed(2)}K`;
  if (abs >= 100) return n.toFixed(2);
  return n.toFixed(4);
}

function MoneyFlowDonut({ rows }: { rows: FlowRow[] }) {
  const large = rows.find((r) => r.label === "Large");
  const med = rows.find((r) => r.label === "Medium");
  const small = rows.find((r) => r.label === "Small");

  const segments = [
    { label: "Large Sell", pct: large?.sellPct ?? 0, color: "#f6465d" },
    { label: "Medium Sell", pct: med?.sellPct ?? 0, color: "#fb6f82" },
    { label: "Small Sell", pct: small?.sellPct ?? 0, color: "#fca5a5" },
    { label: "Large Buy", pct: large?.buyPct ?? 0, color: "#0ecb81" },
    { label: "Medium Buy", pct: med?.buyPct ?? 0, color: "#2ebd85" },
    { label: "Small Buy", pct: small?.buyPct ?? 0, color: "#6ee7b7" },
  ];

  const totalPct = segments.reduce((acc, s) => acc + s.pct, 0);
  const r = 46;
  const c = 2 * Math.PI * r;
  let offset = 0;

  return (
    <div className="flex flex-col items-center gap-4 py-2 sm:flex-row sm:justify-around">
      <div className="relative h-40 w-40 shrink-0">
        <svg viewBox="0 0 120 120" className="h-full w-full -rotate-90">
          <circle cx="60" cy="60" r={r} fill="none" stroke="#2b3139" strokeWidth="18" />
          {totalPct > 0 &&
            segments.map((seg) => {
              if (seg.pct <= 0) return null;
              const dash = (seg.pct / 100) * c;
              const el = (
                <circle
                  key={seg.label}
                  cx="60"
                  cy="60"
                  r={r}
                  fill="none"
                  stroke={seg.color}
                  strokeWidth="18"
                  strokeDasharray={`${dash} ${c - dash}`}
                  strokeDashoffset={-offset}
                />
              );
              offset += dash;
              return el;
            })}
        </svg>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
          <span className="text-[10px] text-[#848e9c]">Net Flow</span>
          <span
            className={`font-mono text-xs font-bold ${
              (rows[3]?.inflow ?? 0) >= 0 ? "text-[#0ecb81]" : "text-[#f6465d]"
            }`}
          >
            {(rows[3]?.inflow ?? 0) >= 0 ? "+" : ""}
            {fmtQty(rows[3]?.inflow ?? 0)}
          </span>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-x-5 gap-y-1.5 text-[11px] tabular-nums">
        {segments.map((s) => (
          <div key={s.label} className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-[#848e9c]">
              <span className="h-2 w-2 rounded-sm" style={{ backgroundColor: s.color }} />
              {s.label}
            </span>
            <span className="font-mono font-medium text-[#eaecef]">{s.pct.toFixed(2)}%</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function AreaFlowSvg({
  points,
  unitSuffix = "",
}: {
  points: Array<{ label: string; value: number }>;
  unitSuffix?: string;
}) {
  if (points.length < 2) {
    return (
      <div className="flex h-36 items-center justify-center text-xs text-[#848e9c]">
        Insufficient real-time points yet
      </div>
    );
  }
  const w = 420;
  const h = 135;
  const padL = 6;
  const padR = 6;
  const padT = 12;
  const padB = 22;

  const vals = points.map((p) => p.value);
  let min = Math.min(...vals, 0);
  let max = Math.max(...vals, 0);
  if (max === min) {
    max += 1;
    min -= 1;
  }

  const x = (i: number) => padL + (i / (points.length - 1)) * (w - padL - padR);
  const y = (v: number) => padT + ((max - v) / (max - min)) * (h - padT - padB);
  const zeroY = y(0);

  const linePts = points.map((p, i) => `${x(i).toFixed(1)},${y(p.value).toFixed(1)}`).join(" ");
  const areaPts = `${x(0).toFixed(1)},${zeroY.toFixed(1)} ${linePts} ${x(points.length - 1).toFixed(1)},${zeroY.toFixed(1)}`;
  const gradId = `flowGrad-${Math.abs(Math.round(max * 100))}`;

  const labelIndices = [0, Math.floor(points.length / 2), points.length - 1];

  return (
    <div>
      <div className="mb-1 flex justify-between font-mono text-[10px] text-[#848e9c]">
        <span>
          High: {fmtQty(max)}
          {unitSuffix}
        </span>
        <span>
          Low: {fmtQty(min)}
          {unitSuffix}
        </span>
      </div>
      <svg viewBox={`0 0 ${w} ${h}`} className="h-36 w-full overflow-visible">
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#f0b90b" stopOpacity="0.32" />
            <stop offset="100%" stopColor="#f0b90b" stopOpacity="0.02" />
          </linearGradient>
        </defs>
        <line
          x1={padL}
          y1={zeroY}
          x2={w - padR}
          y2={zeroY}
          stroke="#2b3139"
          strokeDasharray="3 3"
          strokeWidth="1"
        />
        <polygon points={areaPts} fill={`url(#${gradId})`} />
        <polyline fill="none" stroke="#f0b90b" strokeWidth="1.75" points={linePts} />
        {labelIndices.map((idx) => (
          <text
            key={idx}
            x={x(idx)}
            y={h - 4}
            textAnchor={idx === 0 ? "start" : idx === points.length - 1 ? "end" : "middle"}
            className="fill-[#848e9c] text-[10px]"
          >
            {points[idx]?.label}
          </text>
        ))}
      </svg>
    </div>
  );
}

export function SpotDataPanel({ coin }: { coin: MarketCoin }) {
  const [tf, setTf] = useState<"15m" | "1h" | "4h" | "1d">("15m");
  const [data, setData] = useState<SpotDataPayload | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const load = async () => {
      const q = new URLSearchParams({
        symbol: coin.symbol.toUpperCase(),
        tf,
      });
      if (coin.dexChainId && coin.dexPairAddress) {
        q.set("dexChain", coin.dexChainId);
        q.set("pairAddress", coin.dexPairAddress);
      }
      const res = await fetch(`/api/spot-data?${q.toString()}`);
      if (res.ok && !cancelled) {
        setData((await res.json()) as SpotDataPayload);
        setLoading(false);
      }
    };
    void load();
    const timer = setInterval(() => void load(), 20_000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [coin.dexChainId, coin.dexPairAddress, coin.symbol, tf]);

  const sym = coin.symbol.toUpperCase();

  if (loading && !data) {
    return (
      <div className="grid gap-3 p-4 lg:grid-cols-2">
        <div className="flex h-72 items-center justify-center rounded-lg border border-[#2b3139] bg-[#0b0e11]">
          <div className="flex items-end gap-1.5">
            <span className="binance-bar h-6 w-1.5 rounded-sm bg-[#f0b90b]" style={{ animationDelay: "0ms" }} />
            <span className="binance-bar h-8 w-1.5 rounded-sm bg-[#f0b90b]" style={{ animationDelay: "140ms" }} />
            <span className="binance-bar h-5 w-1.5 rounded-sm bg-[#f0b90b]" style={{ animationDelay: "280ms" }} />
            <span className="binance-bar h-7 w-1.5 rounded-sm bg-[#f0b90b]" style={{ animationDelay: "420ms" }} />
          </div>
        </div>
        <div className="binance-skeleton h-72 rounded-lg border border-[#2b3139]" />
      </div>
    );
  }

  const flowRows = data?.moneyFlow ?? [];
  const fiveDay = data?.fiveDayInflow ?? [];
  const maxAbsDay = Math.max(...fiveDay.map((d) => Math.abs(d.net)), 1);

  return (
    <div className="grid gap-3 p-3.5 text-xs lg:grid-cols-2">
      {/* LEFT COLUMN: Money Flow Analysis + 5x24h Inflow + 24hr Cumulative Inflow */}
      <div className="space-y-3">
        {/* Card 1: Money Flow Analysis */}
        <div className="rounded-lg border border-[#2b3139] bg-[#0b0e11] p-3.5">
          <div className="mb-2 flex items-center justify-between">
            <h4 className="text-sm font-semibold text-[#eaecef]">Money Flow Analysis</h4>
            <div className="flex gap-1 rounded bg-[#181a20] p-0.5">
              {(["15m", "1h", "4h", "1d"] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setTf(t)}
                  className={`rounded px-2 py-0.5 text-[11px] font-medium transition ${
                    tf === t
                      ? "bg-[#2b3139] text-[#f0b90b]"
                      : "text-[#848e9c] hover:text-[#eaecef]"
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>
          </div>

          <MoneyFlowDonut rows={flowRows} />

          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-right text-[11px] tabular-nums">
              <thead>
                <tr className="border-b border-[#2b3139] text-[#848e9c]">
                  <th className="py-1.5 text-left font-medium">Orders</th>
                  <th className="py-1.5 font-medium">Buy ({sym})</th>
                  <th className="py-1.5 font-medium">Sell ({sym})</th>
                  <th className="py-1.5 font-medium">Inflow</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#2b3139]/50">
                {flowRows.map((row) => (
                  <tr key={row.label} className={row.label === "Total" ? "font-semibold" : ""}>
                    <td className="py-1.5 text-left text-[#eaecef]">{row.label}</td>
                    <td className="py-1.5 font-mono text-[#0ecb81]">{fmtQty(row.buy)}</td>
                    <td className="py-1.5 font-mono text-[#f6465d]">{fmtQty(row.sell)}</td>
                    <td
                      className={`py-1.5 font-mono ${
                        row.inflow >= 0 ? "text-[#0ecb81]" : "text-[#f6465d]"
                      }`}
                    >
                      {row.inflow >= 0 ? "+" : ""}
                      {fmtQty(row.inflow)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Card 2: 5 x 24h Inflow Bars */}
        {fiveDay.length > 0 && (
          <div className="rounded-lg border border-[#2b3139] bg-[#0b0e11] p-3.5">
            <h4 className="mb-3 text-xs font-semibold text-[#eaecef]">
              5 × 24h Net Inflow ({sym})
            </h4>
            <div className="grid grid-cols-5 items-end gap-2 pt-2 text-center font-mono text-[10px]">
              {fiveDay.map((d) => {
                const heightPct = Math.max(12, Math.round((Math.abs(d.net) / maxAbsDay) * 100));
                const pos = d.net >= 0;
                return (
                  <div key={d.label} className="flex flex-col items-center gap-1.5">
                    <div className="flex h-16 w-full items-end justify-center">
                      <div
                        className={`w-6 rounded-sm ${pos ? "bg-[#0ecb81]" : "bg-[#f6465d]"}`}
                        style={{ height: `${heightPct}%` }}
                      />
                    </div>
                    <span className={pos ? "text-[#0ecb81]" : "text-[#f6465d]"}>
                      {pos ? "+" : ""}
                      {fmtQty(d.net)}
                    </span>
                    <span className="text-[#848e9c]">{d.label}</span>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Card 3: 24hr Cumulative Net Inflow Curve */}
        <div className="rounded-lg border border-[#2b3139] bg-[#0b0e11] p-3.5">
          <h4 className="mb-2 text-xs font-semibold text-[#eaecef]">
            24hr Cumulative Inflow ({sym})
          </h4>
          <AreaFlowSvg
            points={(data?.hourlyInflow ?? []).map((p) => ({
              label: p.label,
              value: p.cumulative,
            }))}
          />
        </div>
      </div>

      {/* RIGHT COLUMN: Spot Taker Growth + Order Book Liquidity Depth + Spot Concentration */}
      <div className="space-y-3">
        {/* Card 1: 24h Taker Buy/Sell Momentum (%) */}
        <div className="rounded-lg border border-[#2b3139] bg-[#0b0e11] p-3.5">
          <div className="mb-2 flex items-center justify-between">
            <h4 className="text-sm font-semibold text-[#eaecef]">
              Taker Buy / Sell Imbalance
            </h4>
            <span className="rounded bg-[#181a20] px-2 py-0.5 text-[11px] text-[#848e9c]">
              24h • {sym}
            </span>
          </div>
          <AreaFlowSvg
            points={(data?.hourlyTakerGrowth ?? []).map((p) => ({
              label: p.label,
              value: p.pct,
            }))}
            unitSuffix="%"
          />
        </div>

        {/* Card 2: Spot Order Book Bid/Ask Liquidity Ratio */}
        <div className="rounded-lg border border-[#2b3139] bg-[#0b0e11] p-3.5 space-y-3">
          <div className="flex items-center justify-between">
            <h4 className="text-sm font-semibold text-[#eaecef]">
              Spot Bid / Ask Depth Ratio
            </h4>
            <span className="text-[11px] text-[#848e9c]">Top 20 Levels</span>
          </div>

          <div className="space-y-2">
            <div className="flex justify-between font-mono text-xs">
              <span className="font-semibold text-[#0ecb81]">
                Bid {data?.depthCurve.buyRatioPct.toFixed(1) ?? "50.0"}% ({fmtQty(data?.depthCurve.bidTotal ?? 0)} {sym})
              </span>
              <span className="font-semibold text-[#f6465d]">
                Ask {(100 - (data?.depthCurve.buyRatioPct ?? 50)).toFixed(1)}% ({fmtQty(data?.depthCurve.askTotal ?? 0)} {sym})
              </span>
            </div>
            <div className="flex h-2.5 overflow-hidden rounded-full bg-[#f6465d]">
              <div
                className="bg-[#0ecb81] transition-all duration-300"
                style={{ width: `${data?.depthCurve.buyRatioPct ?? 50}%` }}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5 pt-1">
            <div className="rounded border border-[#2b3139] bg-[#181a20] p-2.5">
              <div className="text-[11px] text-[#848e9c]">24h Spot Volume</div>
              <div className="mt-1 font-mono text-sm font-bold text-[#eaecef]">
                {formatCompactUsd(data?.stats.volume24hUsd || coin.total_volume)}
              </div>
            </div>
            <div className="rounded border border-[#2b3139] bg-[#181a20] p-2.5">
              <div className="text-[11px] text-[#848e9c]">Large Order Share</div>
              <div className="mt-1 font-mono text-sm font-bold text-[#f0b90b]">
                {(data?.stats.largeSharePct ?? 0).toFixed(1)}%
              </div>
            </div>
          </div>
        </div>

        {/* Card 3: Spot Order Concentration & Average Ticket */}
        <div className="rounded-lg border border-[#2b3139] bg-[#0b0e11] p-3.5 space-y-2.5">
          <div className="flex items-center justify-between">
            <h4 className="text-sm font-semibold text-[#eaecef]">
              Order Size Distribution ({sym})
            </h4>
            <span className="text-[11px] text-[#848e9c]">
              {data?.stats.sampleTrades ?? 0} recent fills
            </span>
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <div className="rounded border border-[#2b3139] bg-[#181a20] p-2.5">
              <div className="text-[11px] text-[#848e9c]">Avg Trade Value</div>
              <div className="mt-1 font-mono text-sm font-bold text-[#eaecef]">
                {data?.stats.avgOrderUsd ? formatCompactUsd(data.stats.avgOrderUsd) : "—"}
              </div>
            </div>
            <div className="rounded border border-[#2b3139] bg-[#181a20] p-2.5">
              <div className="text-[11px] text-[#848e9c]">Data Source</div>
              <div className="mt-1 font-mono text-xs font-semibold text-[#0ecb81]">
                {coin.contractAddress ? "On-Chain Swaps" : "Live Spot AggTrades"}
              </div>
            </div>
          </div>
          <div className="text-[11px] text-[#848e9c]">
            Aggregated across Spot order flow ({formatCompactNumber(coin.total_volume)} USDT 24h turnover).
          </div>
        </div>
      </div>
    </div>
  );
}
