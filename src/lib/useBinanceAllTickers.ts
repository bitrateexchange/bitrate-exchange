"use client";

import { useEffect, useRef, useState } from "react";

export interface LiveTickerEntry {
  price: number;
  change24h: number;
  high24h: number;
  low24h: number;
  volume24h: number;
}

interface MiniTickerPayload {
  s: string; // e.g. BTCUSDT
  c: string; // last price
  o: string; // 24h open
  h: string; // 24h high
  l: string; // 24h low
  q: string; // 24h quote volume
}

/**
 * Streams live 24h prices for all Binance USDT pairs in real time (~1s ticks).
 */
export function useBinanceAllTickers(): Record<string, LiveTickerEntry> {
  const [tickers, setTickers] = useState<Record<string, LiveTickerEntry>>({});
  const bufferRef = useRef<Record<string, LiveTickerEntry>>({});
  const dirtyRef = useRef(false);

  useEffect(() => {
    let ws: WebSocket | null = null;
    let closed = false;

    const flushTimer = setInterval(() => {
      if (dirtyRef.current && !closed) {
        dirtyRef.current = false;
        setTickers({ ...bufferRef.current });
      }
    }, 800);

    try {
      ws = new WebSocket("wss://data-stream.binance.vision:9443/ws/!miniTicker@arr");
      ws.onmessage = (ev) => {
        if (closed) return;
        try {
          const items = JSON.parse(ev.data as string) as MiniTickerPayload[];
          if (!Array.isArray(items)) return;
          for (const item of items) {
            if (!item.s || !item.s.endsWith("USDT")) continue;
            const sym = item.s.slice(0, -4).toUpperCase();
            const price = Number(item.c);
            const open = Number(item.o);
            if (!Number.isFinite(price) || price <= 0) continue;
            const change24h = open > 0 ? ((price - open) / open) * 100 : 0;

            bufferRef.current[sym] = {
              price,
              change24h,
              high24h: Number(item.h) || price,
              low24h: Number(item.l) || price,
              volume24h: Number(item.q) || 0,
            };
          }
          dirtyRef.current = true;
        } catch {
          // Ignore malformed frame
        }
      };
    } catch {
      // WebSocket unavailable
    }

    return () => {
      closed = true;
      clearInterval(flushTimer);
      if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
        ws.close();
      }
    };
  }, []);

  return tickers;
}
