"use client";

import React, { useEffect, useMemo, useState } from "react";
import { formatPricePlain } from "@/lib/format";
import type { DepthLevel } from "@/lib/useBinanceStream";

function fmtSum(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 10_000) return `${(n / 1_000).toFixed(2)}K`;
  if (n >= 100) return n.toFixed(2);
  return n.toFixed(5);
}

export function DepthChart({
  symbol,
  livePrice,
  bids: streamBids,
  asks: streamAsks,
  height = 390,
}: {
  symbol: string;
  livePrice: number;
  bids: DepthLevel[];
  asks: DepthLevel[];
  height?: number;
}) {
  const [deepBids, setDeepBids] = useState<DepthLevel[]>([]);
  const [deepAsks, setDeepAsks] = useState<DepthLevel[]>([]);
  const [hoverIdx, setHoverIdx] = useState<{ side: "bid" | "ask"; index: number } | null>(null);

  // Fetch deeper 100-level order book snapshot so Depth wall has rich stepped detail like Binance
  useEffect(() => {
    const clean = symbol.toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (!clean || ["USDT", "USDC", "FDUSD", "DAI"].includes(clean)) return;
    let cancelled = false;
    const loadDepth = async () => {
      try {
        const res = await fetch(`https://data-api.binance.vision/api/v3/depth?symbol=${clean}USDT&limit=100`);
        if (res.ok && !cancelled) {
          const d = (await res.json()) as {
            bids?: Array<[string, string]>;
            asks?: Array<[string, string]>;
          };
          if (d.bids && d.asks) {
            setDeepBids(d.bids.map(([p, q]) => ({ price: Number(p), size: Number(q) })));
            setDeepAsks(d.asks.map(([p, q]) => ({ price: Number(p), size: Number(q) })));
          }
        }
      } catch {
        // Fallback to live WebSocket 10-level depth
      }
    };
    void loadDepth();
    const timer = setInterval(() => void loadDepth(), 6_000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [symbol]);

  const { bidWall, askWall, minPrice, maxPrice, midPrice, maxCum } = useMemo(() => {
    const rawBids = (deepBids.length > 0 ? deepBids : streamBids)
      .filter((b) => b.price > 0 && b.size > 0)
      .sort((a, b) => b.price - a.price);
    const rawAsks = (deepAsks.length > 0 ? deepAsks : [...streamAsks].reverse())
      .filter((a) => a.price > 0 && a.size > 0)
      .sort((a, b) => a.price - b.price);

    let cumB = 0;
    let cumBUsd = 0;
    const bidsDesc = rawBids.map((b) => {
      cumB += b.size;
      cumBUsd += b.price * b.size;
      return { price: b.price, cumQty: cumB, cumUsd: cumBUsd };
    });
    const bidAsc = [...bidsDesc].reverse();

    let cumA = 0;
    let cumAUsd = 0;
    const askAsc = rawAsks.map((a) => {
      cumA += a.size;
      cumAUsd += a.price * a.size;
      return { price: a.price, cumQty: cumA, cumUsd: cumAUsd };
    });

    const bestBid = bidsDesc[0]?.price ?? livePrice;
    const bestAsk = askAsc[0]?.price ?? livePrice;
    const mid = livePrice || (bestBid + bestAsk) / 2 || 1;
    const lo = bidAsc[0]?.price ?? mid * 0.99;
    const hi = askAsc[askAsc.length - 1]?.price ?? mid * 1.01;
    const span = Math.max(mid - lo, hi - mid, mid * 0.002);

    return {
      bidWall: bidAsc,
      askWall: askAsc,
      midPrice: mid,
      minPrice: mid - span,
      maxPrice: mid + span,
      maxCum: Math.max(cumB, cumA, 1),
    };
  }, [deepAsks, deepBids, livePrice, streamAsks, streamBids]);

  const w = 900;
  const h = height;
  const padL = 16;
  const padR = 54;
  const padT = 26;
  const padB = 28;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;

  const xForPrice = (p: number) =>
    padL + ((p - minPrice) / Math.max(maxPrice - minPrice, 1e-9)) * plotW;
  const yForCum = (q: number) => padT + plotH - (q / maxCum) * plotH;

  // Build stepped bid polygon path (left side, high->low cum going right->left)
  const bidSteps = useMemo(() => {
    if (bidWall.length === 0) return { line: "", area: "" };
    const pts: string[] = [];
    for (let i = 0; i < bidWall.length; i++) {
      const x = xForPrice(bidWall[i].price);
      const y = yForCum(bidWall[i].cumQty);
      if (i > 0) {
        const prevY = yForCum(bidWall[i - 1].cumQty);
        pts.push(`${x.toFixed(1)},${prevY.toFixed(1)}`);
      }
      pts.push(`${x.toFixed(1)},${y.toFixed(1)}`);
    }
    const line = pts.join(" ");
    const firstX = xForPrice(bidWall[0].price);
    const lastX = xForPrice(bidWall[bidWall.length - 1].price);
    const bottomY = padT + plotH;
    const area = `${firstX.toFixed(1)},${bottomY} ${line} ${lastX.toFixed(1)},${bottomY}`;
    return { line, area };
  }, [bidWall, maxCum, maxPrice, minPrice, plotH, plotW]); // eslint-disable-line react-hooks/exhaustive-deps

  // Build stepped ask polygon path (right side)
  const askSteps = useMemo(() => {
    if (askWall.length === 0) return { line: "", area: "" };
    const pts: string[] = [];
    for (let i = 0; i < askWall.length; i++) {
      const x = xForPrice(askWall[i].price);
      const y = yForCum(askWall[i].cumQty);
      if (i > 0) {
        const prevX = x;
        const prevY = yForCum(askWall[i - 1].cumQty);
        pts.push(`${prevX.toFixed(1)},${prevY.toFixed(1)}`);
      }
      pts.push(`${x.toFixed(1)},${y.toFixed(1)}`);
    }
    const line = pts.join(" ");
    const firstX = xForPrice(askWall[0].price);
    const lastX = xForPrice(askWall[askWall.length - 1].price);
    const bottomY = padT + plotH;
    const area = `${firstX.toFixed(1)},${bottomY} ${line} ${lastX.toFixed(1)},${bottomY}`;
    return { line, area };
  }, [askWall, maxCum, maxPrice, minPrice, plotH, plotW]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = ((e.clientX - rect.left) / rect.width) * w;
    const price = minPrice + ((relX - padL) / plotW) * (maxPrice - minPrice);
    if (price <= midPrice && bidWall.length > 0) {
      let best = 0;
      let dist = Infinity;
      bidWall.forEach((b, idx) => {
        const d = Math.abs(b.price - price);
        if (d < dist) {
          dist = d;
          best = idx;
        }
      });
      setHoverIdx({ side: "bid", index: best });
    } else if (askWall.length > 0) {
      let best = 0;
      let dist = Infinity;
      askWall.forEach((a, idx) => {
        const d = Math.abs(a.price - price);
        if (d < dist) {
          dist = d;
          best = idx;
        }
      });
      setHoverIdx({ side: "ask", index: best });
    }
  };

  const activeHover =
    hoverIdx?.side === "bid"
      ? bidWall[hoverIdx.index]
      : hoverIdx?.side === "ask"
        ? askWall[hoverIdx.index]
        : null;

  const yTicks = [0.25, 0.5, 0.75, 1];
  const xTicks = [
    minPrice + (maxPrice - minPrice) * 0.15,
    minPrice + (maxPrice - minPrice) * 0.35,
    midPrice,
    minPrice + (maxPrice - minPrice) * 0.65,
    minPrice + (maxPrice - minPrice) * 0.85,
  ];
  const midX = xForPrice(midPrice);

  return (
    <div className="relative w-full select-none bg-[#0b0e11]" style={{ height }}>
      {activeHover && (
        <div className="pointer-events-none absolute left-4 top-3 z-20 rounded-md border border-[#2b3139] bg-[#eaecef] px-3 py-2 text-[11px] text-[#1e2329] shadow-lg tabular-nums">
          <div className="flex justify-between gap-4">
            <span className="text-[#707a8a]">Avg Price:</span>
            <span className="font-mono font-semibold">≈ {formatPricePlain(activeHover.price)}</span>
          </div>
          <div className="flex justify-between gap-4">
            <span className="text-[#707a8a]">Sum {symbol.toUpperCase()}:</span>
            <span className="font-mono font-semibold">{fmtSum(activeHover.cumQty)}</span>
          </div>
          <div className="flex justify-between gap-4">
            <span className="text-[#707a8a]">Sum USDT:</span>
            <span className="font-mono font-semibold">{fmtSum(activeHover.cumUsd)}</span>
          </div>
        </div>
      )}

      <svg
        viewBox={`0 0 ${w} ${h}`}
        className="h-full w-full"
        onMouseMove={handleMouseMove}
        onMouseLeave={() => setHoverIdx(null)}
      >
        {/* Horizontal Grid + Y Axis Labels */}
        {yTicks.map((t) => {
          const val = maxCum * t;
          const y = yForCum(val);
          return (
            <g key={t}>
              <line x1={padL} y1={y} x2={w - padR} y2={y} stroke="#161a1e" strokeWidth="1" />
              <text x={w - padR + 6} y={y + 4} className="fill-[#848e9c] font-mono text-[10px]">
                {fmtSum(val)}
              </text>
            </g>
          );
        })}

        {/* Center Mid-Price Hairline */}
        <line
          x1={midX}
          y1={padT}
          x2={midX}
          y2={padT + plotH}
          stroke="#2b3139"
          strokeDasharray="3 3"
          strokeWidth="1"
        />

        {/* Bids Green Wall */}
        {bidSteps.area && <polygon points={bidSteps.area} fill="rgba(14, 203, 129, 0.16)" />}
        {bidSteps.line && <polyline points={bidSteps.line} fill="none" stroke="#0ecb81" strokeWidth="1.75" />}

        {/* Asks Red Wall */}
        {askSteps.area && <polygon points={askSteps.area} fill="rgba(246, 70, 93, 0.16)" />}
        {askSteps.line && <polyline points={askSteps.line} fill="none" stroke="#f6465d" strokeWidth="1.75" />}

        {/* Active Hover Dot + Hairline */}
        {activeHover && (
          <g>
            <line
              x1={xForPrice(activeHover.price)}
              y1={padT}
              x2={xForPrice(activeHover.price)}
              y2={padT + plotH}
              stroke="#848e9c"
              strokeDasharray="3 3"
              strokeWidth="1"
            />
            <circle
              cx={xForPrice(activeHover.price)}
              cy={yForCum(activeHover.cumQty)}
              r="4.5"
              fill={hoverIdx?.side === "bid" ? "#0ecb81" : "#f6465d"}
              stroke="#0b0e11"
              strokeWidth="1.5"
            />
          </g>
        )}

        {/* X Axis Price Ticks */}
        {xTicks.map((p, idx) => (
          <text
            key={idx}
            x={xForPrice(p)}
            y={h - 8}
            textAnchor="middle"
            className="fill-[#848e9c] font-mono text-[10px]"
          >
            {formatPricePlain(p)}
          </text>
        ))}
      </svg>
    </div>
  );
}
