"use client";

import React, { useEffect, useRef } from "react";
import { usePreferences } from "./PreferencesContext";

const TF_TO_TV: Record<string, string> = {
  "1m": "1",
  "5m": "5",
  "15m": "15",
  "30m": "30",
  "1h": "60",
  "4h": "240",
  "1d": "D",
  "1w": "W",
  "1M": "M",
};

export function TradingViewChart({
  symbol,
  timeframe,
  height = 390,
}: {
  symbol: string;
  timeframe: string;
  height?: number;
}) {
  const { theme } = usePreferences();
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    el.innerHTML = "";

    const cleanSym = symbol.toUpperCase().replace(/[^A-Z0-9]/g, "");
    const tvSymbol = `BINANCE:${cleanSym === "USDT" || cleanSym === "USDC" ? "BTC" : cleanSym}USDT`;
    const tvInterval = TF_TO_TV[timeframe] ?? "60";

    const widgetDiv = document.createElement("div");
    widgetDiv.className = "tradingview-widget-container__widget";
    widgetDiv.style.width = "100%";
    widgetDiv.style.height = `${height}px`;
    widgetDiv.style.minHeight = `${height}px`;

    const script = document.createElement("script");
    script.src = "https://s3.tradingview.com/external-embedding/embed-widget-advanced-chart.js";
    script.type = "text/javascript";
    script.async = true;
    script.innerHTML = JSON.stringify({
      autosize: false,
      width: "100%",
      height,
      symbol: tvSymbol,
      interval: tvInterval,
      timezone: "Etc/UTC",
      theme: theme === "light" ? "light" : "dark",
      style: "1",
      locale: "en",
      backgroundColor: theme === "light" ? "#ffffff" : "#181a20",
      gridColor: theme === "light" ? "#f0f1f2" : "#22262e",
      hide_top_toolbar: false,
      hide_side_toolbar: false,
      allow_symbol_change: false,
      save_image: true,
      calendar: false,
      support_host: "https://www.tradingview.com",
    });

    el.appendChild(widgetDiv);
    el.appendChild(script);

    return () => {
      el.innerHTML = "";
    };
  }, [height, symbol, theme, timeframe]);

  return (
    <div
      ref={containerRef}
      style={{ height, minHeight: height, width: "100%" }}
      className="tradingview-widget-container w-full overflow-hidden bg-[#181a20] [&_iframe]:!h-full [&_iframe]:!w-full"
    />
  );
}
