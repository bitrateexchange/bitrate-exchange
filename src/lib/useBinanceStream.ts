"use client";

import { useEffect, useState } from "react";

export interface DepthLevel {
  price: number;
  size: number;
}

export interface LiveMarketTrade {
  id: number;
  price: number;
  qty: number;
  time: number;
  isBuyerMaker: boolean;
}

export interface LiveStreamState {
  livePrice: number | null;
  priceDirection: "up" | "down" | "flat";
  asks: DepthLevel[];
  bids: DepthLevel[];
  recentTrades: LiveMarketTrade[];
  wsConnected: boolean;
}

const NON_BINANCE_USDT = new Set(["USDT", "USDC", "FDUSD", "DAI", "TUSD", "PYUSD", "USDE"]);

export function useBinanceStream(symbol: string | undefined): LiveStreamState {
  const [state, setState] = useState<LiveStreamState>({
    livePrice: null,
    priceDirection: "flat",
    asks: [],
    bids: [],
    recentTrades: [],
    wsConnected: false,
  });

  useEffect(() => {
    const clean = symbol?.toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (!clean || NON_BINANCE_USDT.has(clean)) {
      setState({
        livePrice: null,
        priceDirection: "flat",
        asks: [],
        bids: [],
        recentTrades: [],
        wsConnected: false,
      });
      return;
    }

    const upperPair = `${clean}USDT`;
    const pair = upperPair.toLowerCase();
    const wsUrl = `wss://data-stream.binance.vision:9443/stream?streams=${pair}@trade/${pair}@depth10@100ms`;
    let ws: WebSocket | null = null;
    let closed = false;

    setState({
      livePrice: null,
      priceDirection: "flat",
      asks: [],
      bids: [],
      recentTrades: [],
      wsConnected: false,
    });

    // 1. Pre-fill recent Market Trades & Order Book immediately via Binance REST snapshot
    // so Market Trades is never empty while waiting for the next WebSocket tick
    const loadSnapshot = async () => {
      try {
        const [tradesRes, depthRes] = await Promise.all([
          fetch(`https://data-api.binance.vision/api/v3/trades?symbol=${upperPair}&limit=24`),
          fetch(`https://data-api.binance.vision/api/v3/depth?symbol=${upperPair}&limit=10`),
        ]);
        if (closed) return;

        let initialTrades: LiveMarketTrade[] = [];
        let initialPrice: number | null = null;
        if (tradesRes.ok) {
          const rows = (await tradesRes.json()) as Array<{
            id: number;
            price: string;
            qty: string;
            time: number;
            isBuyerMaker: boolean;
          }>;
          if (Array.isArray(rows) && rows.length > 0) {
            initialTrades = [...rows]
              .reverse()
              .map((r) => ({
                id: r.id,
                price: Number(r.price),
                qty: Number(r.qty),
                time: r.time,
                isBuyerMaker: r.isBuyerMaker,
              }));
            initialPrice = initialTrades[0]?.price ?? null;
          }
        }

        let initialAsks: DepthLevel[] = [];
        let initialBids: DepthLevel[] = [];
        if (depthRes.ok) {
          const d = (await depthRes.json()) as {
            asks?: Array<[string, string]>;
            bids?: Array<[string, string]>;
          };
          if (d.asks && d.bids) {
            initialAsks = d.asks
              .slice(0, 10)
              .map(([p, q]) => ({ price: Number(p), size: Number(q) }))
              .reverse();
            initialBids = d.bids
              .slice(0, 10)
              .map(([p, q]) => ({ price: Number(p), size: Number(q) }));
          }
        }

        setState((prev) => ({
          ...prev,
          livePrice: prev.livePrice ?? initialPrice,
          recentTrades: prev.recentTrades.length > 0 ? prev.recentTrades : initialTrades,
          asks: prev.asks.length > 0 ? prev.asks : initialAsks,
          bids: prev.bids.length > 0 ? prev.bids : initialBids,
        }));
      } catch {
        // WebSocket below will still populate data
      }
    };
    void loadSnapshot();

    // 2. Connect persistent live WebSocket stream (only tears down when `symbol` changes!)
    try {
      ws = new WebSocket(wsUrl);

      ws.onopen = () => {
        if (!closed) {
          setState((prev) => ({ ...prev, wsConnected: true }));
        }
      };

      ws.onmessage = (event) => {
        if (closed) return;
        try {
          const msg = JSON.parse(event.data as string) as {
            stream?: string;
            data?: {
              p?: string;
              q?: string;
              T?: number;
              t?: number;
              m?: boolean;
              bids?: Array<[string, string]>;
              asks?: Array<[string, string]>;
            };
          };

          if (!msg.stream || !msg.data) return;

          if (msg.stream.endsWith("@trade") && msg.data.p) {
            const nextPrice = Number(msg.data.p);
            const qty = Number(msg.data.q ?? "0");
            const tradeTime = msg.data.T ?? Date.now();
            const tradeId = msg.data.t ?? tradeTime;
            const isBuyerMaker = Boolean(msg.data.m);

            setState((prev) => {
              const dir =
                prev.livePrice === null
                  ? "flat"
                  : nextPrice > prev.livePrice
                    ? "up"
                    : nextPrice < prev.livePrice
                      ? "down"
                      : prev.priceDirection;

              return {
                ...prev,
                livePrice: nextPrice,
                priceDirection: dir,
                recentTrades: [
                  { id: tradeId, price: nextPrice, qty, time: tradeTime, isBuyerMaker },
                  ...prev.recentTrades,
                ].slice(0, 24),
              };
            });
          } else if (msg.stream.includes("@depth10") && msg.data.asks && msg.data.bids) {
            const asks: DepthLevel[] = msg.data.asks
              .slice(0, 10)
              .map(([p, q]) => ({ price: Number(p), size: Number(q) }))
              .reverse();
            const bids: DepthLevel[] = msg.data.bids
              .slice(0, 10)
              .map(([p, q]) => ({ price: Number(p), size: Number(q) }));

            setState((prev) => ({ ...prev, asks, bids }));
          }
        } catch {
          // Ignore malformed frame
        }
      };

      ws.onerror = () => {
        if (!closed) setState((prev) => ({ ...prev, wsConnected: false }));
      };

      ws.onclose = () => {
        if (!closed) setState((prev) => ({ ...prev, wsConnected: false }));
      };
    } catch {
      // WebSocket blocked or unavailable
    }

    return () => {
      closed = true;
      if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
        ws.close();
      }
    };
  }, [symbol]);

  return state;
}
