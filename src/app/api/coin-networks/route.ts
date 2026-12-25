import { NextRequest, NextResponse } from "next/server";
import { COIN_NETWORK_MAP, DEPOSIT_NETWORKS } from "@/lib/deposit-networks";
import { STATIC_MAINNET_EVM_TOKENS } from "@/lib/server/evm-tokens";

const COINGECKO_PLATFORM_TO_NET: Record<string, string> = {
  ethereum: "erc20",
  "binance-smart-chain": "bep20",
  base: "base",
  "arbitrum-one": "arbitrum",
  "polygon-pos": "polygon",
  solana: "sol",
  tron: "trc20",
};

const DEX_CHAIN_TO_NET: Record<string, string> = {
  ethereum: "erc20",
  bsc: "bep20",
  base: "base",
  arbitrum: "arbitrum",
  polygon: "polygon",
  solana: "sol",
};

const NETWORK_ORDER = ["erc20", "bep20", "base", "arbitrum", "polygon", "sol", "trc20", "btc", "xrp"];

const cache = new Map<string, { networks: string[]; source: string; expiresAt: number }>();
const CACHE_TTL_MS = 6 * 60 * 60 * 1000;

function sortNetworks(ids: Set<string>): string[] {
  return Array.from(ids)
    .filter((id) => Boolean(DEPOSIT_NETWORKS[id]))
    .sort((a, b) => {
      const ia = NETWORK_ORDER.indexOf(a);
      const ib = NETWORK_ORDER.indexOf(b);
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
    });
}

async function resolveLiveCoinNetworks(
  symbol: string,
  coinId?: string
): Promise<{ networks: string[]; source: string }> {
  const sym = symbol.trim().toUpperCase();
  if (!sym) return { networks: [], source: "none" };

  // 1. Explicit curated map (highest accuracy)
  const curated = COIN_NETWORK_MAP[sym];
  if (curated && curated.length > 0) {
    return { networks: curated.filter((id) => Boolean(DEPOSIT_NETWORKS[id])), source: "map" };
  }

  const cacheKey = `${sym}:${(coinId || "").toLowerCase()}`;
  const hit = cache.get(cacheKey);
  if (hit && hit.expiresAt > Date.now()) {
    return { networks: hit.networks, source: hit.source };
  }

  const found = new Set<string>();
  let source = "none";

  // 2. RPC-verified static EVM contracts
  for (const [netId, map] of Object.entries(STATIC_MAINNET_EVM_TOKENS)) {
    if (map[sym]) {
      found.add(netId);
      source = "rpc-static";
    }
  }

  // 3. CoinGecko live `platforms` check (exact chain deployments)
  try {
    let targetId = coinId?.trim().toLowerCase() || "";
    if (!targetId || targetId.startsWith("dex-")) {
      const searchRes = await fetch(
        `https://api.coingecko.com/api/v3/search?query=${encodeURIComponent(sym)}`,
        { cache: "no-store", signal: AbortSignal.timeout(4500) }
      );
      if (searchRes.ok) {
        const searchData = (await searchRes.json()) as {
          coins?: Array<{ id?: string; symbol?: string; market_cap_rank?: number | null }>;
        };
        const exact = (searchData.coins || [])
          .filter((c) => c.symbol?.toUpperCase() === sym && c.id)
          .sort((a, b) => (a.market_cap_rank ?? 999999) - (b.market_cap_rank ?? 999999));
        targetId = exact[0]?.id || "";
      }
    }

    if (targetId && !targetId.startsWith("dex-")) {
      const coinRes = await fetch(
        `https://api.coingecko.com/api/v3/coins/${encodeURIComponent(
          targetId
        )}?localization=false&tickers=false&market_data=false&community_data=false&developer_data=false&sparkline=false`,
        { cache: "no-store", signal: AbortSignal.timeout(4500) }
      );
      if (coinRes.ok) {
        const coinData = (await coinRes.json()) as {
          platforms?: Record<string, string | null>;
        };
        for (const [platform, addr] of Object.entries(coinData.platforms || {})) {
          const netId = COINGECKO_PLATFORM_TO_NET[platform];
          if (netId && addr && addr.trim().length > 10) {
            found.add(netId);
            source = "coingecko";
          }
        }
      }
    }
  } catch {
    // Fall through cleanly to DexScreener
  }

  // 4. DexScreener fallback (for newer/unlisted DEX tokens not on CoinGecko)
  if (found.size === 0) {
    try {
      const dexRes = await fetch(
        `https://api.dexscreener.com/latest/dex/search?q=${encodeURIComponent(sym)}`,
        { cache: "no-store", signal: AbortSignal.timeout(4500) }
      );
      if (dexRes.ok) {
        const dexData = (await dexRes.json()) as {
          pairs?: Array<{
            chainId?: string;
            baseToken?: { symbol?: string };
            liquidity?: { usd?: number };
          }>;
        };
        for (const p of dexData.pairs || []) {
          const netId = DEX_CHAIN_TO_NET[p.chainId || ""];
          if (
            netId &&
            p.baseToken?.symbol?.toUpperCase() === sym &&
            (p.liquidity?.usd ?? 0) >= 10_000
          ) {
            found.add(netId);
            source = "dexscreener";
          }
        }
      }
    } catch {
      // Leave empty safely
    }
  }

  const networks = sortNetworks(found);
  cache.set(cacheKey, { networks, source, expiresAt: Date.now() + CACHE_TTL_MS });
  return { networks, source };
}

export async function GET(req: NextRequest) {
  const symbol = (req.nextUrl.searchParams.get("symbol") || "").trim().toUpperCase();
  const coinId = (req.nextUrl.searchParams.get("coinId") || "").trim();

  if (!symbol || !/^[A-Z0-9._-]{1,24}$/.test(symbol)) {
    return NextResponse.json({ error: "Invalid token symbol." }, { status: 400 });
  }

  const result = await resolveLiveCoinNetworks(symbol, coinId);
  return NextResponse.json(
    { symbol, ...result },
    {
      headers: {
        "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=86400",
      },
    }
  );
}
