import { NextRequest, NextResponse } from "next/server";
import { getCached, setCached } from "@/lib/cache";

export interface CoinInfoPayload {
  id: string;
  name: string;
  symbol: string;
  rank: number | null;
  marketCapUsd: number;
  fdvUsd: number;
  volume24hUsd: number;
  dominancePct: number | null;
  circulatingSupply: number;
  totalSupply: number | null;
  maxSupply: number | null;
  athUsd: number;
  athDate: string | null;
  atlUsd: number;
  atlDate: string | null;
  genesisDate: string | null;
  description: string;
  website: string | null;
  whitepaper: string | null;
  explorers: string[];
  github: string | null;
  source: "coingecko" | "dexscreener" | "fallback";
}

const EXPLORER_BY_CHAIN: Record<string, string> = {
  ethereum: "https://etherscan.io/token/",
  bsc: "https://bscscan.com/token/",
  base: "https://basescan.org/token/",
  arbitrum: "https://arbiscan.io/token/",
  polygon: "https://polygonscan.com/token/",
  solana: "https://solscan.io/token/",
  avalanche: "https://snowtrace.io/token/",
  optimism: "https://optimistic.etherscan.io/token/",
};

function stripHtml(raw: string): string {
  return raw.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
}

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const coinId = (searchParams.get("id") || "").trim().toLowerCase();
  const symbol = (searchParams.get("symbol") || "").trim().toLowerCase();
  const address = (searchParams.get("address") || "").trim();
  const chain = (searchParams.get("chain") || "").trim().toLowerCase();
  const globalMcap = Number(searchParams.get("globalMcap") || "0");

  const cacheKey = `coin-info:v2:${coinId}:${symbol}:${address}:${chain}`;
  const cached = await getCached<CoinInfoPayload>(cacheKey);
  if (cached) {
    return NextResponse.json(cached);
  }

  // 1. DEX Token Info via DexScreener
  if (address) {
    try {
      const res = await fetch(
        `https://api.dexscreener.com/latest/dex/tokens/${encodeURIComponent(address)}`,
        { cache: "no-store" }
      );
      if (res.ok) {
        const data = (await res.json()) as {
          pairs?: Array<{
            chainId: string;
            dexId: string;
            pairAddress: string;
            url?: string;
            baseToken: { address: string; name: string; symbol: string };
            priceUsd?: string;
            volume?: { h24?: number };
            liquidity?: { usd?: number };
            fdv?: number;
            marketCap?: number;
            pairCreatedAt?: number;
            info?: {
              websites?: Array<{ url: string; label?: string }>;
              socials?: Array<{ type: string; url: string }>;
            };
          }>;
        };
        const best = (data.pairs ?? []).sort(
          (a, b) => (b.liquidity?.usd ?? 0) - (a.liquidity?.usd ?? 0)
        )[0];

        if (best) {
          const mcap = best.marketCap ?? best.fdv ?? 0;
          const explorerPrefix = EXPLORER_BY_CHAIN[best.chainId.toLowerCase()];
          const explorers: string[] = [];
          if (explorerPrefix) explorers.push(`${explorerPrefix}${best.baseToken.address}`);
          if (best.url) explorers.push(best.url);

          const payload: CoinInfoPayload = {
            id: coinId || `dex-${best.chainId}-${best.baseToken.address}`,
            name: best.baseToken.name,
            symbol: best.baseToken.symbol.toUpperCase(),
            rank: null,
            marketCapUsd: mcap,
            fdvUsd: best.fdv ?? mcap,
            volume24hUsd: best.volume?.h24 ?? 0,
            dominancePct: globalMcap > 0 && mcap > 0 ? (mcap / globalMcap) * 100 : null,
            circulatingSupply: 0,
            totalSupply: null,
            maxSupply: null,
            athUsd: Number(best.priceUsd) || 0,
            athDate: null,
            atlUsd: 0,
            atlDate: null,
            genesisDate: best.pairCreatedAt
              ? new Date(best.pairCreatedAt).toISOString().slice(0, 10)
              : null,
            description: `${best.baseToken.name} (${best.baseToken.symbol.toUpperCase()}) is an on-chain token deployed on ${best.chainId.toUpperCase()} and traded via ${best.dexId} liquidity pools.`,
            website: best.info?.websites?.[0]?.url ?? null,
            whitepaper: null,
            explorers,
            github: best.info?.socials?.find((s) => s.type === "twitter")?.url ?? null,
            source: "dexscreener",
          };
          await setCached(cacheKey, payload, 300);
          return NextResponse.json(payload);
        }
      }
    } catch {
      // Fall through
    }
  }

  // 2. CoinGecko full metadata (official website, whitepaper, explorers, intro, supplies, FDV)
  if ((coinId && !coinId.startsWith("dex-")) || symbol) {
    try {
      const apiKey = process.env.COINGECKO_API_KEY;
      const headers: Record<string, string> = { Accept: "application/json" };
      if (apiKey) headers["x-cg-demo-api-key"] = apiKey;

      let resolvedCgId = coinId && !coinId.startsWith("binance-") && !coinId.startsWith("dex-") ? coinId : "";
      if (!resolvedCgId && symbol) {
        try {
          const searchRes = await fetch(
            `https://api.coingecko.com/api/v3/search?query=${encodeURIComponent(symbol)}`,
            { headers, cache: "no-store" }
          );
          if (searchRes.ok) {
            const sData = (await searchRes.json()) as {
              coins?: Array<{ id: string; symbol: string; market_cap_rank?: number | null }>;
            };
            const exact = (sData.coins ?? []).find(
              (c) => c.symbol.toLowerCase() === symbol
            );
            resolvedCgId = exact?.id || "";
          }
        } catch {
          // Ignore CoinGecko search miss
        }
      }

      if (resolvedCgId) {
        const url = `https://api.coingecko.com/api/v3/coins/${encodeURIComponent(
          resolvedCgId
        )}?localization=false&tickers=false&market_data=true&community_data=false&developer_data=false&sparkline=false`;

        const res = await fetch(url, { headers, cache: "no-store" });
        if (res.ok) {
          const cg = (await res.json()) as {
            id: string;
            name: string;
            symbol: string;
            market_cap_rank?: number;
            genesis_date?: string | null;
            description?: { en?: string };
            links?: {
              homepage?: string[];
              whitepaper?: string;
              blockchain_site?: string[];
              repos_url?: { github?: string[] };
            };
            market_data?: {
              market_cap?: { usd?: number };
              fully_diluted_valuation?: { usd?: number };
              total_volume?: { usd?: number };
              circulating_supply?: number;
              total_supply?: number | null;
              max_supply?: number | null;
              ath?: { usd?: number };
              ath_date?: { usd?: string };
              atl?: { usd?: number };
              atl_date?: { usd?: string };
            };
          };

          const md = cg.market_data;
          const mcap = md?.market_cap?.usd ?? 0;
          const payload: CoinInfoPayload = {
            id: cg.id,
            name: cg.name,
            symbol: cg.symbol.toUpperCase(),
            rank: cg.market_cap_rank ?? null,
            marketCapUsd: mcap,
            fdvUsd: md?.fully_diluted_valuation?.usd ?? mcap,
            volume24hUsd: md?.total_volume?.usd ?? 0,
            dominancePct: globalMcap > 0 && mcap > 0 ? (mcap / globalMcap) * 100 : null,
            circulatingSupply: md?.circulating_supply ?? 0,
            totalSupply: md?.total_supply ?? null,
            maxSupply: md?.max_supply ?? null,
            athUsd: md?.ath?.usd ?? 0,
            athDate: md?.ath_date?.usd ? md.ath_date.usd.slice(0, 10) : null,
            atlUsd: md?.atl?.usd ?? 0,
            atlDate: md?.atl_date?.usd ? md.atl_date.usd.slice(0, 10) : null,
            genesisDate: cg.genesis_date ?? null,
            description: stripHtml(cg.description?.en || ""),
            website: cg.links?.homepage?.find((u) => Boolean(u)) ?? null,
            whitepaper: cg.links?.whitepaper || null,
            explorers: (cg.links?.blockchain_site ?? []).filter((u) => Boolean(u)).slice(0, 3),
            github: cg.links?.repos_url?.github?.find((u) => Boolean(u)) ?? null,
            source: "coingecko",
          };
          await setCached(cacheKey, payload, 3600);
          return NextResponse.json(payload);
        }
      }
    } catch {
      // Fall through
    }
  }

  return NextResponse.json({ error: "No metadata found" }, { status: 404 });
}
