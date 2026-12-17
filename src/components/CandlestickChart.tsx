"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ColorType,
  createChart,
  PriceScaleMode,
  type IChartApi,
  type ISeriesApi,
  type SeriesMarker,
  type Time,
} from "lightweight-charts";
import { formatPricePlain } from "@/lib/format";
import type { CandlePoint } from "@/lib/types";
import { usePreferences } from "./PreferencesContext";

function computeMA(candles: CandlePoint[], period: number) {
  const out: Array<{ time: Time; value: number }> = [];
  let sum = 0;
  for (let i = 0; i < candles.length; i++) {
    sum += candles[i].close;
    if (i >= period) {
      sum -= candles[i - period].close;
    }
    if (i >= period - 1) {
      out.push({
        time: candles[i].time as Time,
        value: Number((sum / period).toPrecision(6)),
      });
    }
  }
  return out;
}

function computeEMA(candles: CandlePoint[], period: number) {
  const out: Array<{ time: Time; value: number }> = [];
  if (candles.length === 0) return out;
  const k = 2 / (period + 1);
  let ema = candles[0].close;
  for (let i = 0; i < candles.length; i++) {
    ema = i === 0 ? candles[i].close : candles[i].close * k + ema * (1 - k);
    if (i >= period - 1) {
      out.push({ time: candles[i].time as Time, value: Number(ema.toPrecision(6)) });
    }
  }
  return out;
}

function computeBOLL(candles: CandlePoint[], period = 20, mult = 2) {
  const mid: Array<{ time: Time; value: number }> = [];
  const up: Array<{ time: Time; value: number }> = [];
  const dn: Array<{ time: Time; value: number }> = [];
  for (let i = period - 1; i < candles.length; i++) {
    let sum = 0;
    for (let j = i - period + 1; j <= i; j++) sum += candles[j].close;
    const mean = sum / period;
    let sq = 0;
    for (let j = i - period + 1; j <= i; j++) {
      const d = candles[j].close - mean;
      sq += d * d;
    }
    const sd = Math.sqrt(sq / period);
    const t = candles[i].time as Time;
    mid.push({ time: t, value: Number(mean.toPrecision(6)) });
    up.push({ time: t, value: Number((mean + mult * sd).toPrecision(6)) });
    dn.push({ time: t, value: Number((mean - mult * sd).toPrecision(6)) });
  }
  return { mid, up, dn };
}

export const CandlestickChart = React.memo(function CandlestickChart({
  candles,
  livePrice,
  seriesKey,
  dataKey,
  intervalSeconds = 3600,
  onLoadOlder,
  loadingOlder = false,
  height = 420,
}: {
  candles: CandlePoint[];
  livePrice?: number | null;
  seriesKey: string;
  dataKey?: string;
  intervalSeconds?: number;
  onLoadOlder?: (earliestTime: number) => void;
  loadingOlder?: boolean;
  height?: number;
}) {
  const { theme } = usePreferences();
  const themeRef = useRef(theme);
  themeRef.current = theme;
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const candleSeriesRef = useRef<ISeriesApi<"Candlestick"> | null>(null);
  const volumeSeriesRef = useRef<ISeriesApi<"Histogram"> | null>(null);
  const lastCandleRef = useRef<CandlePoint | null>(null);
  const initializedKeyRef = useRef<string>("");
  const prevMetaRef = useRef<{ key: string; firstTime: number; len: number }>({
    key: "",
    firstTime: 0,
    len: 0,
  });
  const onLoadOlderRef = useRef(onLoadOlder);
  const loadingOlderRef = useRef(loadingOlder);
  onLoadOlderRef.current = onLoadOlder;
  loadingOlderRef.current = loadingOlder;

  const openElRef = useRef<HTMLSpanElement | null>(null);
  const highElRef = useRef<HTMLSpanElement | null>(null);
  const lowElRef = useRef<HTMLSpanElement | null>(null);
  const closeElRef = useRef<HTMLSpanElement | null>(null);
  const lastMarkerRangeRef = useRef<{ start: number; end: number }>({ start: -1, end: -1 });

  const [indicator, setIndicator] = useState<"MA" | "EMA" | "BOLL" | "OFF">("MA");
  const [scaleMode, setScaleMode] = useState<"normal" | "pct" | "log">("normal");

  const sortedCandles = useMemo(() => {
    let alreadySorted = true;
    for (let i = 1; i < candles.length; i++) {
      if (candles[i].time <= candles[i - 1].time) {
        alreadySorted = false;
        break;
      }
    }
    if (alreadySorted) return candles;
    const map = new Map<number, CandlePoint>();
    for (const c of candles) map.set(c.time, c);
    return Array.from(map.values()).sort((a, b) => a.time - b.time);
  }, [candles]);
  const sortedCandlesRef = useRef<CandlePoint[]>(sortedCandles);
  sortedCandlesRef.current = sortedCandles;

  const updateHighLowMarkers = React.useCallback((fromIdx?: number, toIdx?: number) => {
    const candleSeries = candleSeriesRef.current;
    const list = sortedCandlesRef.current;
    if (!candleSeries || list.length === 0) return;

    const start = Math.max(0, Math.floor(fromIdx ?? Math.max(0, list.length - 90)));
    const end = Math.min(list.length - 1, Math.ceil(toIdx ?? list.length - 1));
    if (end < start) return;

    const prevBounds = lastMarkerRangeRef.current;
    if (prevBounds.start === start && prevBounds.end === end) return;
    lastMarkerRangeRef.current = { start, end };

    let maxC = list[start];
    let minC = list[start];
    for (let i = start + 1; i <= end; i++) {
      if (list[i].high > maxC.high) maxC = list[i];
      if (list[i].low < minC.low) minC = list[i];
    }

    const markerColor = themeRef.current === "light" ? "#1e2329" : "#eaecef";
    const markers: SeriesMarker<Time>[] = [];
    markers.push({
      time: maxC.time as Time,
      position: "aboveBar",
      color: markerColor,
      shape: "arrowDown",
      text: formatPricePlain(maxC.high),
    });
    if (minC.time !== maxC.time) {
      markers.push({
        time: minC.time as Time,
        position: "belowBar",
        color: markerColor,
        shape: "arrowUp",
        text: formatPricePlain(minC.low),
      });
    }
    markers.sort((a, b) => Number(a.time) - Number(b.time));
    candleSeries.setMarkers(markers);
  }, []);

  // Create the chart instance once and keep it interactive (freely draggable/zoomable)
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const chart = createChart(el, {
      layout: {
        background: { type: ColorType.Solid, color: "#181a20" },
        textColor: "#848e9c",
      },
      grid: {
        vertLines: { color: "#22262e" },
        horzLines: { color: "#22262e" },
      },
      crosshair: {
        mode: 0, // Free crosshair movement anywhere on chart
        vertLine: { color: "#474d57", labelBackgroundColor: "#2b3139" },
        horzLine: { color: "#474d57", labelBackgroundColor: "#2b3139" },
      },
      handleScroll: {
        mouseWheel: true,
        pressedMouseMove: true,
        horzTouchDrag: true,
        vertTouchDrag: true,
      },
      handleScale: {
        axisPressedMouseMove: {
          time: true,
          price: true,
        },
        mouseWheel: true,
        pinch: true,
      },
      rightPriceScale: {
        borderColor: "#2b3139",
        autoScale: true,
      },
      timeScale: {
        borderColor: "#2b3139",
        timeVisible: true,
        secondsVisible: false,
        rightOffset: 8,
        barSpacing: 8,
      },
      width: el.clientWidth,
      height,
    });

    const candleSeries = chart.addCandlestickSeries({
      upColor: "#0ecb81",
      downColor: "#f6465d",
      borderVisible: false,
      wickUpColor: "#0ecb81",
      wickDownColor: "#f6465d",
    });

    const ma7Series = chart.addLineSeries({
      color: "#f0b90b",
      lineWidth: 1,
      priceLineVisible: false,
      lastValueVisible: false,
    });

    const ma25Series = chart.addLineSeries({
      color: "#eb40b5",
      lineWidth: 1,
      priceLineVisible: false,
      lastValueVisible: false,
    });

    const ma99Series = chart.addLineSeries({
      color: "#7c3aed",
      lineWidth: 1,
      priceLineVisible: false,
      lastValueVisible: false,
    });

    const volumeSeries = chart.addHistogramSeries({
      priceFormat: { type: "volume" },
      priceScaleId: "",
    });
    volumeSeries.priceScale().applyOptions({
      scaleMargins: { top: 0.82, bottom: 0 },
    });

    chartRef.current = chart;
    candleSeriesRef.current = candleSeries;
    volumeSeriesRef.current = volumeSeries;

    const applyLegendDom = (bar: { open: number; high: number; low: number; close: number } | undefined) => {
      if (!bar) return;
      if (openElRef.current) openElRef.current.textContent = formatPricePlain(bar.open);
      if (highElRef.current) highElRef.current.textContent = formatPricePlain(bar.high);
      if (lowElRef.current) lowElRef.current.textContent = formatPricePlain(bar.low);
      if (closeElRef.current) {
        closeElRef.current.textContent = formatPricePlain(bar.close);
        closeElRef.current.className = bar.close >= bar.open ? "text-[#0ecb81]" : "text-[#f6465d]";
      }
    };

    chart.subscribeCrosshairMove((param) => {
      if (!param.time) {
        const list = sortedCandlesRef.current;
        applyLegendDom(lastCandleRef.current ?? list[list.length - 1]);
        return;
      }
      const data = param.seriesData.get(candleSeries) as
        | { open: number; high: number; low: number; close: number }
        | undefined;
      if (data) applyLegendDom(data);
    });

    // Attach MA refs via closure dataset updater below
    (chart as unknown as {
      __maRefs?: {
        ma7: ISeriesApi<"Line">;
        ma25: ISeriesApi<"Line">;
        ma99: ISeriesApi<"Line">;
      };
    }).__maRefs = { ma7: ma7Series, ma25: ma25Series, ma99: ma99Series };

    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        chart.applyOptions({ width: entry.contentRect.width });
      }
    });
    ro.observe(el);

    let markerTimer: ReturnType<typeof setTimeout> | null = null;
    let olderTimer: ReturnType<typeof setTimeout> | null = null;
    const handleRangeChange = (range: { from: number; to: number } | null) => {
      if (!range) return;
      if (markerTimer) clearTimeout(markerTimer);
      markerTimer = setTimeout(() => {
        updateHighLowMarkers(range.from, range.to);
      }, 180);

      if (range.from < 25 && onLoadOlderRef.current && !loadingOlderRef.current) {
        if (olderTimer) clearTimeout(olderTimer);
        olderTimer = setTimeout(() => {
          const earliest = sortedCandlesRef.current[0]?.time;
          if (earliest && onLoadOlderRef.current && !loadingOlderRef.current) {
            onLoadOlderRef.current(earliest);
          }
        }, 160);
      }
    };
    chart.timeScale().subscribeVisibleLogicalRangeChange(handleRangeChange);

    return () => {
      if (markerTimer) clearTimeout(markerTimer);
      if (olderTimer) clearTimeout(olderTimer);
      chart.timeScale().unsubscribeVisibleLogicalRangeChange(handleRangeChange);
      ro.disconnect();
      chart.remove();
      chartRef.current = null;
      candleSeriesRef.current = null;
      volumeSeriesRef.current = null;
    };
  }, [height, updateHighLowMarkers]);

  // Update chart colors dynamically when switching Light / Dark theme without resetting zoom/pan
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    const isLight = theme === "light";
    chart.applyOptions({
      layout: {
        background: { type: ColorType.Solid, color: isLight ? "#ffffff" : "#181a20" },
        textColor: isLight ? "#707a8a" : "#848e9c",
      },
      grid: {
        vertLines: { color: isLight ? "#f0f1f2" : "#22262e" },
        horzLines: { color: isLight ? "#f0f1f2" : "#22262e" },
      },
      rightPriceScale: { borderColor: isLight ? "#eaecef" : "#2b3139" },
      timeScale: { borderColor: isLight ? "#eaecef" : "#2b3139" },
    });
  }, [theme]);

  // Populate historical data ONLY when candles array for the active seriesKey loads/changes
  useEffect(() => {
    const chart = chartRef.current;
    const candleSeries = candleSeriesRef.current;
    const volumeSeries = volumeSeriesRef.current;
    if (!chart || !candleSeries || !volumeSeries) return;

    const effectiveKey = dataKey ?? seriesKey;
    if (effectiveKey !== seriesKey || sortedCandles.length === 0) {
      return;
    }

    const maRefs = (
      chart as unknown as {
        __maRefs?: {
          ma7: ISeriesApi<"Line">;
          ma25: ISeriesApi<"Line">;
          ma99: ISeriesApi<"Line">;
        };
      }
    ).__maRefs;

    const prev = prevMetaRef.current;
    const prependedCount =
      prev.key === seriesKey && prev.len > 0 && sortedCandles[0].time < prev.firstTime
        ? sortedCandles.length - prev.len
        : 0;
    const visBefore = prependedCount > 0 ? chart.timeScale().getVisibleLogicalRange() : null;

    candleSeries.setData(
      sortedCandles.map((c) => ({
        time: c.time as Time,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
      }))
    );

    if (maRefs) {
      if (indicator === "MA") {
        maRefs.ma7.setData(computeMA(sortedCandles, 7));
        maRefs.ma25.setData(computeMA(sortedCandles, 25));
        maRefs.ma99.setData(computeMA(sortedCandles, 99));
      } else if (indicator === "EMA") {
        maRefs.ma7.setData(computeEMA(sortedCandles, 7));
        maRefs.ma25.setData(computeEMA(sortedCandles, 25));
        maRefs.ma99.setData(computeEMA(sortedCandles, 99));
      } else if (indicator === "BOLL") {
        const b = computeBOLL(sortedCandles, 20, 2);
        maRefs.ma7.setData(b.up);
        maRefs.ma25.setData(b.mid);
        maRefs.ma99.setData(b.dn);
      } else {
        maRefs.ma7.setData([]);
        maRefs.ma25.setData([]);
        maRefs.ma99.setData([]);
      }
    }

    const hasVol = sortedCandles.some((c) => typeof c.volume === "number" && c.volume > 0);
    if (hasVol) {
      volumeSeries.setData(
        sortedCandles.map((c) => ({
          time: c.time as Time,
          value: c.volume ?? 0,
          color: c.close >= c.open ? "rgba(14, 203, 129, 0.3)" : "rgba(246, 70, 93, 0.3)",
        }))
      );
    } else {
      volumeSeries.setData([]);
    }

    lastCandleRef.current = sortedCandles[sortedCandles.length - 1];

    // Only auto-fit when switching coin or timeframe — NEVER overwrite user pan/scroll!
    if (initializedKeyRef.current !== seriesKey) {
      initializedKeyRef.current = seriesKey;
      const len = sortedCandles.length;
      if (len > 90) {
        chart.timeScale().setVisibleLogicalRange({ from: len - 90, to: len + 6 });
        updateHighLowMarkers(len - 90, len - 1);
      } else {
        chart.timeScale().fitContent();
        updateHighLowMarkers(0, len - 1);
      }
    } else if (prependedCount > 0 && visBefore) {
      const nextFrom = visBefore.from + prependedCount;
      const nextTo = visBefore.to + prependedCount;
      chart.timeScale().setVisibleLogicalRange({ from: nextFrom, to: nextTo });
      updateHighLowMarkers(nextFrom, nextTo);
    } else {
      const vis = chart.timeScale().getVisibleLogicalRange();
      if (vis) updateHighLowMarkers(vis.from, vis.to);
    }

    prevMetaRef.current = {
      key: seriesKey,
      firstTime: sortedCandles[0].time,
      len: sortedCandles.length,
    };
  }, [dataKey, indicator, seriesKey, sortedCandles, updateHighLowMarkers]);

  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    chart.priceScale("right").applyOptions({
      mode:
        scaleMode === "log"
          ? PriceScaleMode.Logarithmic
          : scaleMode === "pct"
            ? PriceScaleMode.Percentage
            : PriceScaleMode.Normal,
    });
  }, [scaleMode]);

  // Smoothly update ONLY the active candle (or open a new bar on boundary cross) via series.update()
  useEffect(() => {
    const candleSeries = candleSeriesRef.current;
    const last = lastCandleRef.current;
    if (!candleSeries || !last || !livePrice || livePrice <= 0) return;

    const currentBucket = Math.floor(Date.now() / 1000 / intervalSeconds) * intervalSeconds;
    const updated: CandlePoint =
      currentBucket > last.time
        ? {
            time: currentBucket,
            open: last.close,
            high: Math.max(last.close, livePrice),
            low: Math.min(last.close, livePrice),
            close: livePrice,
          }
        : {
            ...last,
            close: livePrice,
            high: Math.max(last.high, livePrice),
            low: Math.min(last.low, livePrice),
          };
    lastCandleRef.current = updated;

    candleSeries.update({
      time: updated.time as Time,
      open: updated.open,
      high: updated.high,
      low: updated.low,
      close: updated.close,
    });
  }, [intervalSeconds, livePrice]);

  const activeBar = sortedCandles[sortedCandles.length - 1] ?? null;

  const chartReady = (dataKey ?? seriesKey) === seriesKey && sortedCandles.length > 0;

  return (
    <div className="relative w-full">
      {/* Binance-style OHLC + Indicator Legend Overlay (updated via refs to avoid mouse-move re-renders) */}
      {activeBar && (
        <div className="pointer-events-none absolute left-3 top-2 z-10 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] tabular-nums">
          <span className="text-[#848e9c]">
            O{" "}
            <span ref={openElRef} className="text-[#0ecb81]">
              {formatPricePlain(activeBar.open)}
            </span>
          </span>
          <span className="text-[#848e9c]">
            H{" "}
            <span ref={highElRef} className="text-[#0ecb81]">
              {formatPricePlain(activeBar.high)}
            </span>
          </span>
          <span className="text-[#848e9c]">
            L{" "}
            <span ref={lowElRef} className="text-[#f6465d]">
              {formatPricePlain(activeBar.low)}
            </span>
          </span>
          <span className="text-[#848e9c]">
            C{" "}
            <span
              ref={closeElRef}
              className={activeBar.close >= activeBar.open ? "text-[#0ecb81]" : "text-[#f6465d]"}
            >
              {formatPricePlain(activeBar.close)}
            </span>
          </span>
          {indicator !== "OFF" && (
            <>
              <span className="hidden text-[#f0b90b] sm:inline">
                {indicator === "BOLL" ? "UP(20,2)" : `${indicator}(7)`}
              </span>
              <span className="hidden text-[#eb40b5] sm:inline">
                {indicator === "BOLL" ? "MB(20)" : `${indicator}(25)`}
              </span>
              <span className="hidden text-[#7c3aed] sm:inline">
                {indicator === "BOLL" ? "DN(20,2)" : `${indicator}(99)`}
              </span>
            </>
          )}
        </div>
      )}

      {/* Top-right Tools: Indicator Switcher (MA/EMA/BOLL) + Reset View */}
      <div className="absolute right-20 top-2 z-10 flex items-center gap-1.5">
        <div className="hidden items-center gap-0.5 rounded border border-[#2b3139] bg-[#181a20]/90 p-0.5 sm:flex">
          {(["MA", "EMA", "BOLL", "OFF"] as const).map((ind) => (
            <button
              key={ind}
              type="button"
              onClick={() => setIndicator(ind)}
              className={`rounded px-1.5 py-0.5 text-[10px] font-medium transition ${
                indicator === ind
                  ? "bg-[#2b3139] text-[#f0b90b]"
                  : "text-[#848e9c] hover:text-[#eaecef]"
              }`}
            >
              {ind}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() => {
            const chart = chartRef.current;
            if (!chart) return;
            setScaleMode("normal");
            chart.priceScale("right").applyOptions({
              autoScale: true,
              mode: PriceScaleMode.Normal,
            });
            const len = sortedCandles.length;
            if (len > 90) {
              chart.timeScale().setVisibleLogicalRange({ from: len - 90, to: len + 6 });
            } else {
              chart.timeScale().fitContent();
            }
          }}
          className="rounded border border-[#2b3139] bg-[#181a20]/90 px-2 py-0.5 text-[10px] font-medium text-[#848e9c] transition-colors hover:border-[#474d57] hover:text-[#eaecef]"
          title="Reset chart zoom & position"
        >
          Reset View
        </button>
      </div>

      {/* Bottom-right Scale Mode Switcher (% | log | auto) matching Binance */}
      <div className="absolute bottom-1 right-2 z-10 flex items-center gap-1 rounded bg-[#181a20]/95 px-1.5 py-0.5 text-[10px]">
        <button
          type="button"
          onClick={() => setScaleMode((m) => (m === "pct" ? "normal" : "pct"))}
          className={scaleMode === "pct" ? "font-bold text-[#f0b90b]" : "text-[#848e9c] hover:text-[#eaecef]"}
          title="Percentage price scale"
        >
          %
        </button>
        <button
          type="button"
          onClick={() => setScaleMode((m) => (m === "log" ? "normal" : "log"))}
          className={scaleMode === "log" ? "font-bold text-[#f0b90b]" : "text-[#848e9c] hover:text-[#eaecef]"}
          title="Logarithmic price scale"
        >
          log
        </button>
        <button
          type="button"
          onClick={() => {
            const chart = chartRef.current;
            if (chart) chart.priceScale("right").applyOptions({ autoScale: true });
          }}
          className="text-[#848e9c] hover:text-[#eaecef]"
          title="Auto-fit price axis"
        >
          auto
        </button>
      </div>

      {loadingOlder && (
        <div className="pointer-events-none absolute left-1/2 top-2 z-10 -translate-x-1/2 rounded border border-[#2b3139] bg-[#181a20]/95 px-2.5 py-1 text-[10px] text-[#f0b90b]">
          Loading earlier candles...
        </div>
      )}

      <div
        ref={containerRef}
        style={{ height, width: "100%" }}
        className="w-full cursor-crosshair [&_canvas]:cursor-crosshair active:cursor-grabbing active:[&_canvas]:cursor-grabbing"
      />
      {!chartReady && (
        <div className="pointer-events-none absolute inset-0 z-20 flex flex-col items-center justify-center bg-[#0b0e11]/85 backdrop-blur-[1px]">
          <div className="flex items-end gap-1.5" aria-label="Loading candles">
            <span className="binance-bar h-6 w-1.5 rounded-sm bg-[#f0b90b]" style={{ animationDelay: "0ms" }} />
            <span className="binance-bar h-8 w-1.5 rounded-sm bg-[#f0b90b]" style={{ animationDelay: "140ms" }} />
            <span className="binance-bar h-5 w-1.5 rounded-sm bg-[#f0b90b]" style={{ animationDelay: "280ms" }} />
            <span className="binance-bar h-7 w-1.5 rounded-sm bg-[#f0b90b]" style={{ animationDelay: "420ms" }} />
          </div>
        </div>
      )}
    </div>
  );
});
