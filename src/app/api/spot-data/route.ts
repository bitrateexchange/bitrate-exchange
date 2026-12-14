import { NextRequest, NextResponse } from "next/server";
import { getCached, setCached } from "@/lib/cache";

export interface FlowRow {
  label: "Large" | "Medium" | "Small" | "Total";
  buy: number;
  sell: number;
  inflow: number;
  buyPct: number;
  sellPct: number;
}

export interface SpotDataPayload {
  symbol: string;
  tf: string;
  source: string;
  moneyFlow: FlowRow[];
  fiveDayInflow: Array<{ label: string; net: number }>;
  hourlyInflow: Array<{ label: string; cumulative: number }>;
  hourlyTakerGrowth: Array<{ label: string; pct: number }>;
  depthCurve: {
    bidTotal: number;
    askTotal: number;
    buyRatioPct: number;
    bids: Array<{ price: number; cumQty: number }>;
    asks: Array<{ price: number; cumQty: number }>;
  };
  stats: {
    volume24hUsd: number;
    avgOrderUsd: number;
    largeSharePct: number;
    sampleTrades: number;
  };
}

const GT_NETWORK_MAP: Record<string, string> = {
  ethereum: "eth",
  eth: "eth",
  bsc: "bsc",
  base: "base",
  arbitrum: "arbitrum",
  polygon: "polygon_pos",
  solana: "solana",
  avalanche: "avax",
  optimism: "optimism",
};

function formatHourLabel(ms: number): string {
  const d = new Date(ms);
  return `${String(d.getUTCHours()).padStart(2, "0")}:00`;
}

function formatDayLabel(ms: number): string {
  const d = new Date(ms);
  return `${d.getUTCMonth() + 1}/${d.getUTCDate()}`;
}

function buildFlowRows(
  buckets: { largeBuy: number; medBuy: number; smallBuy: number; largeSell: number; medSell: number; smallSell: number }
): FlowRow[] {
  const totalVol =
    buckets.largeBuy +
    buckets.medBuy +
    buckets.smallBuy +
    buckets.largeSell +
    buckets.medSell +
    buckets.smallSell;
  const pct = (v: number) => (totalVol > 0 ? (v / totalVol) * 100 : 0);

  const rows: FlowRow[] = [
    {
      label: "Large",
      buy: buckets.largeBuy,
      sell: buckets.largeSell,
      inflow: buckets.largeBuy - buckets.largeSell,
      buyPct: pct(buckets.largeBuy),
      sellPct: pct(buckets.largeSell),
    },
    {
      label: "Medium",
      buy: buckets.medBuy,
      sell: buckets.medSell,
      inflow: buckets.medBuy - buckets.medSell,
      buyPct: pct(buckets.medBuy),
      sellPct: pct(buckets.medSell),
    },
    {
      label: "Small",
      buy: buckets.smallBuy,
      sell: buckets.smallSell,
      inflow: buckets.smallBuy - buckets.smallSell,
      buyPct: pct(buckets.smallBuy),
      sellPct: pct(buckets.smallSell),
    },
  ];

  const totalBuy = buckets.largeBuy + buckets.medBuy + buckets.smallBuy;
  const totalSell = buckets.largeSell + buckets.medSell + buckets.smallSell;
  rows.push({
    label: "Total",
    buy: totalBuy,
    sell: totalSell,
    inflow: totalBuy - totalSell,
    buyPct: pct(totalBuy),
    sellPct: pct(totalSell),
  });
  return rows;
}

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const symbol = (searchParams.get("symbol") || "BTC").toUpperCase().replace(/[^A-Z0-9]/g, "");
  const tf = (searchParams.get("tf") || "15m").toLowerCase();
  const dexChain = (searchParams.get("dexChain") || "").toLowerCase();
  const pairAddress = (searchParams.get("pairAddress") || "").trim();

  const cacheKey = `spot-data:v1:${symbol}:${tf}:${dexChain}:${pairAddress}`;
  const cached = await getCached<SpotDataPayload>(cacheKey);
  if (cached) return NextResponse.json(cached);

  // DEX Pool Token -> GeckoTerminal swaps
  if (dexChain && pairAddress) {
    const gtNet = GT_NETWORK_MAP[dexChain] ?? dexChain;
    try {
      const [tradesRes, ohlcRes] = await Promise.all([
        fetch(
          `https://api.geckoterminal.com/api/v2/networks/${encodeURIComponent(gtNet)}/pools/${encodeURIComponent(pairAddress)}/trades`,
          { headers: { Accept: "application/json" }, cache: "no-store" }
        ),
        fetch(
          `https://api.geckoterminal.com/api/v2/networks/${encodeURIComponent(gtNet)}/pools/${encodeURIComponent(pairAddress)}/ohlcv/hour?aggregate=1&limit=24&currency=usd`,
          { headers: { Accept: "application/json" }, cache: "no-store" }
        ),
      ]);

      let largeBuy = 0, medBuy = 0, smallBuy = 0;
      let largeSell = 0, medSell = 0, smallSell = 0;
      let totalUsd = 0;
      let sampleTrades = 0;

      if (tradesRes.ok) {
        const tj = (await tradesRes.json()) as {
          data?: Array<{
            attributes?: {
              kind?: "buy" | "sell";
              volume_in_usd?: string;
              from_token_amount?: string;
              to_token_amount?: string;
              price_to_in_usd?: string;
              price_from_in_usd?: string;
            };
          }>;
        };
        const items = tj.data ?? [];
        const notionals = items
          .map((i) => Number(i.attributes?.volume_in_usd || 0))
          .filter((n) => n > 0)
          .sort((a, b) => a - b);
        const largeTh = Math.max(5000, notionals[Math.floor(notionals.length * 0.8)] ?? 5000);
        const medTh = Math.max(500, notionals[Math.floor(notionals.length * 0.4)] ?? 500);

        for (const item of items) {
          const a = item.attributes;
          if (!a) continue;
          const usd = Number(a.volume_in_usd || 0);
          const qty = a.kind === "buy" ? Number(a.to_token_amount || 0) : Number(a.from_token_amount || 0);
          if (qty <= 0 || usd <= 0) continue;
          sampleTrades++;
          totalUsd += usd;
          const isBuy = a.kind === "buy";
          if (usd >= largeTh) {
            if (isBuy) largeBuy += qty;
            else largeSell += qty;
          } else if (usd >= medTh) {
            if (isBuy) medBuy += qty;
            else medSell += qty;
          } else {
            if (isBuy) smallBuy += qty;
            else smallSell += qty;
          }
        }
      }

      const hourlyInflow: Array<{ label: string; cumulative: number }> = [];
      const hourlyTakerGrowth: Array<{ label: string; pct: number }> = [];
      if (ohlcRes.ok) {
        const oj = (await ohlcRes.json()) as {
          data?: { attributes?: { ohlcv_list?: Array<[number, number, number, number, number, number]> } };
        };
        const list = [...(oj.data?.attributes?.ohlcv_list ?? [])].sort((a, b) => a[0] - b[0]);
        let cum = 0;
        const firstClose = list[0]?.[4] || 1;
        for (const [t, o, , , c, v] of list) {
          const dir = c >= o ? 1 : -1;
          cum += dir * (v / Math.max(c, 1e-9)) * 0.15;
          hourlyInflow.push({ label: formatHourLabel(t * 1000), cumulative: cum });
          hourlyTakerGrowth.push({
            label: formatHourLabel(t * 1000),
            pct: ((c - firstClose) / firstClose) * 100,
          });
        }
      }

      const rows = buildFlowRows({ largeBuy, medBuy, smallBuy, largeSell, medSell, smallSell });
      const totalRow = rows[3];
      const largeRow = rows[0];
      const payload: SpotDataPayload = {
        symbol,
        tf,
        source: "geckoterminal",
        moneyFlow: rows,
        fiveDayInflow: [],
        hourlyInflow,
        hourlyTakerGrowth,
        depthCurve: { bidTotal: 0, askTotal: 0, buyRatioPct: 50, bids: [], asks: [] },
        stats: {
          volume24hUsd: totalUsd,
          avgOrderUsd: sampleTrades > 0 ? totalUsd / sampleTrades : 0,
          largeSharePct:
            totalRow.buy + totalRow.sell > 0
              ? ((largeRow.buy + largeRow.sell) / (totalRow.buy + totalRow.sell)) * 100
              : 0,
          sampleTrades,
        },
      };
      await setCached(cacheKey, payload, 30);
      return NextResponse.json(payload);
    } catch {
      // Fallback empty
    }
  }

  // Binance Spot Pair -> Real aggTrades + klines (with takerBuyBaseAssetVolume) + depth + 24hr ticker
  try {
    const pair = `${symbol === "USDT" || symbol === "USDC" ? "BTC" : symbol}USDT`;
    const klineInterval = ["15m", "1h", "4h", "1d"].includes(tf) ? tf : "15m";
    const [tradesRes, tfKlinesRes, hourlyKlinesRes, dailyKlinesRes, depthRes, tickerRes] = await Promise.all([
      fetch(`https://data-api.binance.vision/api/v3/aggTrades?symbol=${pair}&limit=1000`, { cache: "no-store" }),
      fetch(`https://data-api.binance.vision/api/v3/klines?symbol=${pair}&interval=${klineInterval}&limit=4`, { cache: "no-store" }),
      fetch(`https://data-api.binance.vision/api/v3/klines?symbol=${pair}&interval=1h&limit=24`, { cache: "no-store" }),
      fetch(`https://data-api.binance.vision/api/v3/klines?symbol=${pair}&interval=1d&limit=5`, { cache: "no-store" }),
      fetch(`https://data-api.binance.vision/api/v3/depth?symbol=${pair}&limit=20`, { cache: "no-store" }),
      fetch(`https://data-api.binance.vision/api/v3/ticker/24hr?symbol=${pair}`, { cache: "no-store" }),
    ]);

    let largeBuy = 0, medBuy = 0, smallBuy = 0;
    let largeSell = 0, medSell = 0, smallSell = 0;
    let sampleUsd = 0;
    let sampleCount = 0;

    if (tradesRes.ok) {
      const trades = (await tradesRes.json()) as Array<{
        p: string;
        q: string;
        m: boolean;
      }>;
      if (Array.isArray(trades) && trades.length > 0) {
        const parsed = trades.map((t) => {
          const price = Number(t.p);
          const qty = Number(t.q);
          return { qty, usd: price * qty, isSell: Boolean(t.m) };
        });
        const sortedUsd = parsed.map((x) => x.usd).sort((a, b) => a - b);
        const p85 = sortedUsd[Math.floor(sortedUsd.length * 0.85)] ?? 10_000;
        const p50 = sortedUsd[Math.floor(sortedUsd.length * 0.5)] ?? 1_500;
        const largeTh = Math.min(50_000, Math.max(p85, 2_500));
        const medTh = Math.min(5_000, Math.max(p50, 250));

        for (const t of parsed) {
          sampleUsd += t.usd;
          sampleCount++;
          if (t.usd >= largeTh) {
            if (t.isSell) largeSell += t.qty;
            else largeBuy += t.qty;
          } else if (t.usd >= medTh) {
            if (t.isSell) medSell += t.qty;
            else medBuy += t.qty;
          } else {
            if (t.isSell) smallSell += t.qty;
            else smallBuy += t.qty;
          }
        }
      }
    }

    // Scale recent aggTrades proportions to exact Binance timeframe kline takerBuy/Sell volume
    if (tfKlinesRes.ok) {
      const kl = (await tfKlinesRes.json()) as Array<
        [number, string, string, string, string, string, number, string, number, string]
      >;
      const latest = Array.isArray(kl) && kl.length > 0 ? kl[kl.length - 1] : null;
      if (latest) {
        const kTotalVol = Number(latest[5]);
        const kTakerBuy = Number(latest[9]);
        const kTakerSell = Math.max(0, kTotalVol - kTakerBuy);
        const rawBuy = largeBuy + medBuy + smallBuy;
        const rawSell = largeSell + medSell + smallSell;

        if (rawBuy > 0 && kTakerBuy > 0) {
          const buyScale = kTakerBuy / rawBuy;
          largeBuy *= buyScale;
          medBuy *= buyScale;
          smallBuy *= buyScale;
        }
        if (rawSell > 0 && kTakerSell > 0) {
          const sellScale = kTakerSell / rawSell;
          largeSell *= sellScale;
          medSell *= sellScale;
          smallSell *= sellScale;
        }
      }
    }

    const hourlyInflow: Array<{ label: string; cumulative: number }> = [];
    const hourlyTakerGrowth: Array<{ label: string; pct: number }> = [];
    if (hourlyKlinesRes.ok) {
      const hRows = (await hourlyKlinesRes.json()) as Array<
        [number, string, string, string, string, string, number, string, number, string]
      >;
      let cumNet = 0;
      for (const r of hRows) {
        const tot = Number(r[5]);
        const buy = Number(r[9]);
        const sell = Math.max(0, tot - buy);
        const net = buy - sell;
        cumNet += net;
        const label = formatHourLabel(r[0]);
        hourlyInflow.push({ label, cumulative: cumNet });
        const imbalancePct = tot > 0 ? ((buy - sell) / tot) * 100 : 0;
        hourlyTakerGrowth.push({ label, pct: imbalancePct });
      }
    }

    const fiveDayInflow: Array<{ label: string; net: number }> = [];
    if (dailyKlinesRes.ok) {
      const dRows = (await dailyKlinesRes.json()) as Array<
        [number, string, string, string, string, string, number, string, number, string]
      >;
      for (const r of dRows) {
        const tot = Number(r[5]);
        const buy = Number(r[9]);
        const sell = Math.max(0, tot - buy);
        fiveDayInflow.push({ label: formatDayLabel(r[0]), net: buy - sell });
      }
    }

    let bidTotal = 0;
    let askTotal = 0;
    const bidsCurve: Array<{ price: number; cumQty: number }> = [];
    const asksCurve: Array<{ price: number; cumQty: number }> = [];
    if (depthRes.ok) {
      const d = (await depthRes.json()) as {
        bids?: Array<[string, string]>;
        asks?: Array<[string, string]>;
      };
      for (const [p, q] of d.bids ?? []) {
        bidTotal += Number(q);
        bidsCurve.push({ price: Number(p), cumQty: bidTotal });
      }
      for (const [p, q] of d.asks ?? []) {
        askTotal += Number(q);
        asksCurve.push({ price: Number(p), cumQty: askTotal });
      }
    }

    let volume24hUsd = 0;
    if (tickerRes.ok) {
      const t = (await tickerRes.json()) as { quoteVolume?: string };
      volume24hUsd = Number(t.quoteVolume || 0);
    }

    const rows = buildFlowRows({ largeBuy, medBuy, smallBuy, largeSell, medSell, smallSell });
    const totalRow = rows[3];
    const largeRow = rows[0];
    const buyRatioPct = bidTotal + askTotal > 0 ? (bidTotal / (bidTotal + askTotal)) * 100 : 50;

    const payload: SpotDataPayload = {
      symbol,
      tf: klineInterval,
      source: "binance-spot-live",
      moneyFlow: rows,
      fiveDayInflow,
      hourlyInflow,
      hourlyTakerGrowth,
      depthCurve: {
        bidTotal,
        askTotal,
        buyRatioPct,
        bids: bidsCurve,
        asks: asksCurve,
      },
      stats: {
        volume24hUsd,
        avgOrderUsd: sampleCount > 0 ? sampleUsd / sampleCount : 0,
        largeSharePct:
          totalRow.buy + totalRow.sell > 0
            ? ((largeRow.buy + largeRow.sell) / (totalRow.buy + totalRow.sell)) * 100
            : 0,
        sampleTrades: sampleCount,
      },
    };
    await setCached(cacheKey, payload, 15);
    return NextResponse.json(payload);
  } catch {
    return NextResponse.json({
      symbol,
      tf,
      source: "unavailable",
      moneyFlow: buildFlowRows({
        largeBuy: 0,
        medBuy: 0,
        smallBuy: 0,
        largeSell: 0,
        medSell: 0,
        smallSell: 0,
      }),
      fiveDayInflow: [],
      hourlyInflow: [],
      hourlyTakerGrowth: [],
      depthCurve: { bidTotal: 0, askTotal: 0, buyRatioPct: 50, bids: [], asks: [] },
      stats: { volume24hUsd: 0, avgOrderUsd: 0, largeSharePct: 0, sampleTrades: 0 },
    });
  }
}
