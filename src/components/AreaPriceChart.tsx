"use client";

import React, { useEffect, useMemo, useRef } from "react";
import {
  ColorType,
  createChart,
  type IChartApi,
  type ISeriesApi,
  type Time,
} from "lightweight-charts";
import type { CandlePoint } from "@/lib/types";
import { usePreferences } from "./PreferencesContext";

export const AreaPriceChart = React.memo(function AreaPriceChart({
  candles,
  livePrice,
  seriesKey,
  dataKey,
  initialBarsToShow,
  onLoadOlder,
  loadingOlder = false,
  height = 340,
}: {
  candles: CandlePoint[];
  livePrice?: number | null;
  seriesKey: string;
  /** Key of the dataset currently loaded inside `candles` (prevents fitting stale timeframe candles). */
  dataKey?: string;
  /** Optional number of latest bars to show on initial view (e.g. 365 for 1Y while keeping earlier bars scrollable). */
  initialBarsToShow?: number;
  onLoadOlder?: (earliestTime: number) => void;
  loadingOlder?: boolean;
  height?: number;
}) {
  const { theme, formatMoney } = usePreferences();
  const formatMoneyRef = useRef(formatMoney);
  formatMoneyRef.current = formatMoney;
  const ref = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const areaRef = useRef<ISeriesApi<"Area"> | null>(null);
  const lastPointRef = useRef<{ time: number; value: number } | null>(null);
  const initKeyRef = useRef<string>("");
  const prevMetaRef = useRef<{ key: string; firstTime: number; len: number }>({
    key: "",
    firstTime: 0,
    len: 0,
  });
  const sortedRef = useRef<CandlePoint[]>([]);
  const onLoadOlderRef = useRef(onLoadOlder);
  const loadingOlderRef = useRef(loadingOlder);
  onLoadOlderRef.current = onLoadOlder;
  loadingOlderRef.current = loadingOlder;

  const hoverBoxRef = useRef<HTMLDivElement | null>(null);
  const hoverPriceRef = useRef<HTMLSpanElement | null>(null);
  const hoverDateRef = useRef<HTMLSpanElement | null>(null);

  const sorted = useMemo(() => {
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
  sortedRef.current = sorted;

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const isLight = theme === "light";

    const chart = createChart(el, {
      layout: {
        background: { type: ColorType.Solid, color: isLight ? "#ffffff" : "#181a20" },
        textColor: isLight ? "#707a8a" : "#848e9c",
      },
      grid: {
        vertLines: { color: isLight ? "#f5f5f5" : "#20252d" },
        horzLines: { color: isLight ? "#f0f1f2" : "#22262e" },
      },
      crosshair: {
        mode: 0,
        vertLine: { color: "#474d57", labelBackgroundColor: "#2b3139" },
        horzLine: { color: "#474d57", labelBackgroundColor: "#2b3139" },
      },
      rightPriceScale: { borderColor: isLight ? "#eaecef" : "#2b3139" },
      timeScale: {
        borderColor: isLight ? "#eaecef" : "#2b3139",
        timeVisible: true,
        rightOffset: 4,
      },
      handleScroll: { mouseWheel: true, pressedMouseMove: true, horzTouchDrag: true },
      handleScale: { mouseWheel: true, pinch: true, axisPressedMouseMove: true },
      width: el.clientWidth,
      height,
    });

    const area = chart.addAreaSeries({
      lineColor: "#f0b90b",
      topColor: "rgba(240, 185, 11, 0.35)",
      bottomColor: "rgba(240, 185, 11, 0.0)",
      lineWidth: 2,
    });

    chartRef.current = chart;
    areaRef.current = area;

    chart.subscribeCrosshairMove((param) => {
      if (!param.time) {
        if (hoverBoxRef.current) hoverBoxRef.current.style.opacity = "0";
        return;
      }
      const pt = param.seriesData.get(area) as { value?: number } | undefined;
      if (pt?.value !== undefined) {
        if (hoverBoxRef.current) hoverBoxRef.current.style.opacity = "1";
        if (hoverPriceRef.current) hoverPriceRef.current.textContent = formatMoneyRef.current(pt.value);
        if (hoverDateRef.current) {
          hoverDateRef.current.textContent = new Date(Number(param.time) * 1000).toLocaleDateString(
            undefined,
            { year: "numeric", month: "short", day: "numeric" }
          );
        }
      }
    });

    let loadDebounce: ReturnType<typeof setTimeout> | null = null;
    const handleRangeChange = (range: { from: number; to: number } | null) => {
      if (!range || loadingOlderRef.current || !onLoadOlderRef.current) return;
      if (range.from < 25 && sortedRef.current.length > 0) {
        if (loadDebounce) clearTimeout(loadDebounce);
        loadDebounce = setTimeout(() => {
          const earliest = sortedRef.current[0]?.time;
          if (earliest && onLoadOlderRef.current && !loadingOlderRef.current) {
            onLoadOlderRef.current(earliest);
          }
        }, 120);
      }
    };
    chart.timeScale().subscribeVisibleLogicalRangeChange(handleRangeChange);

    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        chart.applyOptions({ width: entry.contentRect.width });
      }
    });
    ro.observe(el);

    return () => {
      if (loadDebounce) clearTimeout(loadDebounce);
      chart.timeScale().unsubscribeVisibleLogicalRangeChange(handleRangeChange);
      ro.disconnect();
      chart.remove();
      chartRef.current = null;
      areaRef.current = null;
      initKeyRef.current = "";
    };
  }, [height]); // eslint-disable-line react-hooks/exhaustive-deps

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
        vertLines: { color: isLight ? "#f5f5f5" : "#20252d" },
        horzLines: { color: isLight ? "#f0f1f2" : "#22262e" },
      },
      rightPriceScale: { borderColor: isLight ? "#eaecef" : "#2b3139" },
      timeScale: { borderColor: isLight ? "#eaecef" : "#2b3139" },
    });
  }, [theme]);

  useEffect(() => {
    const chart = chartRef.current;
    const area = areaRef.current;
    if (!chart || !area) return;

    const effectiveKey = dataKey ?? seriesKey;
    if (effectiveKey !== seriesKey || sorted.length === 0) {
      return;
    }

    const prev = prevMetaRef.current;
    const prependedCount =
      prev.key === seriesKey && prev.len > 0 && sorted[0].time < prev.firstTime
        ? sorted.length - prev.len
        : 0;

    const visBefore = prependedCount > 0 ? chart.timeScale().getVisibleLogicalRange() : null;

    area.setData(sorted.map((c) => ({ time: c.time as Time, value: c.close })));
    const last = sorted[sorted.length - 1];
    lastPointRef.current = { time: last.time, value: last.close };

    if (initKeyRef.current !== seriesKey) {
      initKeyRef.current = seriesKey;
      const len = sorted.length;
      if (initialBarsToShow && len > initialBarsToShow) {
        chart.timeScale().setVisibleLogicalRange({
          from: len - initialBarsToShow,
          to: len + 4,
        });
      } else {
        chart.timeScale().fitContent();
      }
    } else if (prependedCount > 0 && visBefore) {
      chart.timeScale().setVisibleLogicalRange({
        from: visBefore.from + prependedCount,
        to: visBefore.to + prependedCount,
      });
    }

    prevMetaRef.current = {
      key: seriesKey,
      firstTime: sorted[0].time,
      len: sorted.length,
    };
  }, [dataKey, initialBarsToShow, seriesKey, sorted]);

  // Smoothly update latest bar value on every WebSocket tick without breaking grid timestamps
  useEffect(() => {
    const area = areaRef.current;
    const last = lastPointRef.current;
    if (!area || !last || !livePrice || livePrice <= 0) return;
    if (dataKey && dataKey !== seriesKey) return;

    lastPointRef.current = { time: last.time, value: livePrice };
    area.update({ time: last.time as Time, value: livePrice });
  }, [dataKey, livePrice, seriesKey]);

  const handleReset = () => {
    const chart = chartRef.current;
    if (!chart) return;
    const len = sorted.length;
    if (initialBarsToShow && len > initialBarsToShow) {
      chart.timeScale().setVisibleLogicalRange({
        from: len - initialBarsToShow,
        to: len + 4,
      });
    } else {
      chart.timeScale().fitContent();
    }
  };

  return (
    <div className="relative w-full select-none">
      <div
        ref={hoverBoxRef}
        style={{ opacity: 0 }}
        className="pointer-events-none absolute left-2 top-2 z-10 flex items-center gap-3 rounded bg-[#181a20]/90 px-2.5 py-1 text-[11px] font-mono backdrop-blur-sm transition-opacity duration-75"
      >
        <span ref={hoverPriceRef} className="font-semibold text-[#f0b90b]" />
        <span ref={hoverDateRef} className="text-[#848e9c]" />
      </div>

      {loadingOlder && (
        <div className="pointer-events-none absolute left-1/2 top-2 z-10 -translate-x-1/2 rounded border border-[#2b3139] bg-[#181a20]/95 px-2.5 py-1 text-[10px] text-[#f0b90b]">
          Loading earlier history...
        </div>
      )}

      <button
        type="button"
        onClick={handleReset}
        className="absolute right-20 top-2 z-10 rounded border border-[#2b3139] bg-[#181a20]/90 px-2.5 py-1 text-[10px] font-medium text-[#848e9c] transition-colors hover:border-[#474d57] hover:text-[#eaecef]"
        title="Reset chart zoom & position"
      >
        Reset View
      </button>

      <div
        ref={ref}
        style={{ height }}
        className="w-full cursor-crosshair [&_canvas]:cursor-crosshair active:cursor-grabbing active:[&_canvas]:cursor-grabbing"
      />
    </div>
  );
});
