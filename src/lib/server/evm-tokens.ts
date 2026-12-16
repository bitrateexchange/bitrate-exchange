import { createPublicClient, http } from "viem";
import { arbitrum, base, bsc, mainnet, polygon } from "viem/chains";
import { ensureSchema, getPool, isDatabaseConfigured } from "./db";

export interface MappedEvmToken {
  address: `0x${string}`;
  decimals: number;
}

const ERC20_META_ABI = [
  { type: "function", name: "symbol", stateMutability: "view", inputs: [], outputs: [{ type: "string" }] },
  { type: "function", name: "decimals", stateMutability: "view", inputs: [], outputs: [{ type: "uint8" }] },
] as const;

const DEXSCREENER_CHAIN_BY_NET: Record<string, string> = {
  erc20: "ethereum",
  bep20: "bsc",
  base: "base",
  arbitrum: "arbitrum",
  polygon: "polygon",
};

/**
 * RPC-verified Mainnet contract addresses + exact decimals across all 5 active EVM chains.
 * Every entry verified against live Mainnet RPCs (`symbol()` + `decimals()`).
 */
export const STATIC_MAINNET_EVM_TOKENS: Record<string, Record<string, MappedEvmToken>> = {
  erc20: {
    USDT: { address: "0xdAC17F958D2ee523a2206206994597C13D831ec7", decimals: 6 },
    USDC: { address: "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48", decimals: 6 },
    DAI: { address: "0x6B175474E89094C44Da98b954EedeAC495271d0F", decimals: 18 },
    FDUSD: { address: "0xc5f0f7b66764F6ec8C8Dff7BA683102295E16409", decimals: 18 },
    BTC: { address: "0x2260FAC5E5542a773Aa44fBCfeDf7C193bc2C599", decimals: 8 }, // WBTC
    WBTC: { address: "0x2260FAC5E5542a773Aa44fBCfeDf7C193bc2C599", decimals: 8 },
    LINK: { address: "0x514910771AF9Ca656af840dff83E8264EcF986CA", decimals: 18 },
    UNI: { address: "0x1f9840a85d5aF5bf1D1762F925BDADdC4201F984", decimals: 18 },
    AAVE: { address: "0x7Fc66500c84A76Ad7e9c93437bFc5Ac33E2DDaE9", decimals: 18 },
    SHIB: { address: "0x95aD61b0a150d79219dCF64E1E6Cc01f0B64C4cE", decimals: 18 },
    PEPE: { address: "0x6982508145454Ce325dDbE47a25d4ec3d2311933", decimals: 18 },
    ARB: { address: "0xB50721BCf8d664c30412Cfbc6cf7a15145234ad1", decimals: 18 },
    TON: { address: "0x582d872A1B094FC48F5DE31D3B73F2D9bE47def1", decimals: 9 },
    ENA: { address: "0x57e114B691Db790C35207b2e685D4A43181e6061", decimals: 18 },
    ONDO: { address: "0xfAbA6f8e4a5E8Ab82F62fe7C39859FA577269BE3", decimals: 18 },
  },
  bep20: {
    USDT: { address: "0x55d398326f99059fF775485246999027B3197955", decimals: 18 },
    USDC: { address: "0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d", decimals: 18 },
    DAI: { address: "0x1AF3F329e8BE154074D8769D1FFa4eE058B1DBc3", decimals: 18 },
    FDUSD: { address: "0xc5f0f7b66764F6ec8C8Dff7BA683102295E16409", decimals: 18 },
    ETH: { address: "0x2170Ed0880ac9A755fd29B2688956BD959F933F8", decimals: 18 },
    BTC: { address: "0x7130d2A12B9BCbFAe4f2634d864A1Ee1Ce3Ead9c", decimals: 18 }, // BTCB
    BTCB: { address: "0x7130d2A12B9BCbFAe4f2634d864A1Ee1Ce3Ead9c", decimals: 18 },
    SOL: { address: "0x570A5D26f7765Ecb712C0924E4De545B89fD43dF", decimals: 18 },
    TRX: { address: "0xCE7de646e7208a4Ef112cb6ed5038FA6cC6b12e3", decimals: 6 },
    XRP: { address: "0x1D2F0da169ceB9fC7B3144628dB156f3F6c60dBE", decimals: 18 },
    DOGE: { address: "0xbA2aE424d960c26247Dd6c32edC70B295c744C43", decimals: 8 },
    ADA: { address: "0x3EE2200Efb3400fAbB9AacF31297cBdD1d435D47", decimals: 18 },
    AVAX: { address: "0x1CE0c2827e2eF14D5C4f29a091d735A204794041", decimals: 18 },
    LINK: { address: "0xF8A0BF9cF54Bb92F17374d9e9A321E6a111a51bD", decimals: 18 },
    SHIB: { address: "0x2859e4544C4bB03966803b044A93563Bd2D0DD4D", decimals: 18 },
    PEPE: { address: "0x25d887Ce7a35172C62FeBFD67a1856F20FaEbB00", decimals: 18 },
    UNI: { address: "0xBf5140A22578168FD562DCcF235E5D43A02ce9B1", decimals: 18 },
    AAVE: { address: "0xfb6115445Bff7b52FeB98650C87f44907E58f802", decimals: 18 },
    DOT: { address: "0x7083609fCE4d1d8Dc0C979AAb8c869Ea2C873402", decimals: 18 },
    LTC: { address: "0x4338665CBB7B2485A8855A139b75D5e34AB0DB94", decimals: 18 },
    TON: { address: "0x76A797A59Ba2C17726896976B7B3747BfD1d220f", decimals: 9 },
    NEAR: { address: "0x1Fa4a73a3F0133f0025378af00236f3aBDEE5D63", decimals: 18 },
  },
  base: {
    USDC: { address: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", decimals: 6 },
    DAI: { address: "0x50c5725949A6F0c72E6C4a641F24049A917DB0Cb", decimals: 18 },
    BTC: { address: "0xcbB7C0000aB88B473b1f5aFd9ef808440eed33Bf", decimals: 8 }, // cbBTC
  },
  arbitrum: {
    USDT: { address: "0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9", decimals: 6 },
    USDC: { address: "0xaf88d065e77c8cC2239327C5EDb3A432268e5831", decimals: 6 },
    DAI: { address: "0xDA10009cBd5D07dd0CeCc66161FC93D7c9000da1", decimals: 18 },
    BTC: { address: "0x2f2a2543B76A4166549F7aaB2e75Bef0aefC5B0f", decimals: 8 }, // WBTC
    ARB: { address: "0x912CE59144191C1204E64559FE8253a0e49E6548", decimals: 18 },
    LINK: { address: "0xf97f4df75117a78c1A5a0DBb814Af92458539FB4", decimals: 18 },
    UNI: { address: "0xFa7F8980b0f1E64A2062791cc3b0871572f1F7f0", decimals: 18 },
    AAVE: { address: "0xba5DdD1f9d7F570dc94a51479a000E3BCE967196", decimals: 18 },
  },
  polygon: {
    USDT: { address: "0xc2132D05D31c914a87C6611C10748AEb04B58e8F", decimals: 6 },
    USDC: { address: "0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359", decimals: 6 },
    DAI: { address: "0x8f3Cf7ad23Cd3CaDbD9735AFf958023239c6A063", decimals: 18 },
    UNI: { address: "0xb33EaAd8d922B1083446DC23f610c2567fB5180f", decimals: 18 },
    AAVE: { address: "0xD6DF932A45C0f255f85145f286eA0b292B21C90B", decimals: 18 },
  },
};

const CANONICAL_BY_NET_ADDR: Record<string, Record<string, { symbol: string; decimals: number }>> = {};
for (const [net, map] of Object.entries(STATIC_MAINNET_EVM_TOKENS)) {
  CANONICAL_BY_NET_ADDR[net] = {};
  for (const [sym, cfg] of Object.entries(map)) {
    const k = cfg.address.toLowerCase();
    // Prefer canonical primary ticker (BTC over WBTC/BTCB, USDT over USD₮0)
    if (!CANONICAL_BY_NET_ADDR[net][k] || sym.length <= CANONICAL_BY_NET_ADDR[net][k].symbol.length) {
      CANONICAL_BY_NET_ADDR[net][k] = { symbol: sym, decimals: cfg.decimals };
    }
  }
}

function getMainnetPublicClient(networkId: string) {
  if (networkId === "bep20") {
    return createPublicClient({
      chain: bsc,
      transport: http(process.env.BSC_RPC_URL?.trim() || "https://bsc-dataseed.binance.org"),
    });
  }
  if (networkId === "base") {
    return createPublicClient({
      chain: base,
      transport: http(process.env.BASE_RPC_URL?.trim() || "https://mainnet.base.org"),
    });
  }
  if (networkId === "arbitrum") {
    return createPublicClient({
      chain: arbitrum,
      transport: http(process.env.ARBITRUM_RPC_URL?.trim() || "https://arb1.arbitrum.io/rpc"),
    });
  }
  if (networkId === "polygon") {
    return createPublicClient({
      chain: polygon,
      transport: http(process.env.POLYGON_RPC_URL?.trim() || "https://polygon-bor-rpc.publicnode.com"),
    });
  }
  return createPublicClient({
    chain: mainnet,
    transport: http(process.env.ETHEREUM_RPC_URL?.trim() || "https://ethereum-rpc.publicnode.com"),
  });
}

async function cacheResolvedToken(
  networkId: string,
  symbol: string,
  address: `0x${string}`,
  decimals: number,
  source: string
): Promise<void> {
  if (!isDatabaseConfigured()) return;
  try {
    await ensureSchema();
    const pool = getPool();
    await pool.query(
      `INSERT INTO token_contracts_cache (network_id, symbol, contract_address, decimals, source)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (network_id, symbol) DO UPDATE SET
         contract_address = EXCLUDED.contract_address,
         decimals = EXCLUDED.decimals,
         source = EXCLUDED.source,
         updated_at = NOW()`,
      [networkId, symbol.toUpperCase(), address, decimals, source]
    );
  } catch {
    // Cache failure should never block trade/withdraw resolution
  }
}

/**
 * Resolves any EVM ERC-20 / BEP-20 contract address + exact decimals on Mainnet:
 * 1) Static verified registry (50+ major Binance contracts)
 * 2) Postgres token_contracts_cache
 * 3) On-demand DexScreener lookup + live on-chain `decimals()` verification
 */
export async function resolveEvmTokenContract(
  networkId: string,
  symbol: string,
  hintAddress?: string
): Promise<MappedEvmToken | null> {
  if (process.env.BITRATE_CHAIN_MODE?.trim().toLowerCase() !== "mainnet") {
    return null;
  }
  const sym = symbol.trim().toUpperCase();
  const staticHit = STATIC_MAINNET_EVM_TOKENS[networkId]?.[sym];
  if (staticHit) return staticHit;

  if (isDatabaseConfigured()) {
    try {
      await ensureSchema();
      const pool = getPool();
      const cached = await pool.query<{ contract_address: string; decimals: number }>(
        `SELECT contract_address, decimals FROM token_contracts_cache
         WHERE network_id = $1 AND symbol = $2 LIMIT 1`,
        [networkId, sym]
      );
      if (cached.rows[0]?.contract_address) {
        return {
          address: cached.rows[0].contract_address as `0x${string}`,
          decimals: Number(cached.rows[0].decimals),
        };
      }
    } catch {
      // Fall through cleanly
    }
  }

  const client = getMainnetPublicClient(networkId);

  if (hintAddress && /^0x[a-fA-F0-9]{40}$/.test(hintAddress.trim())) {
    try {
      const addr = hintAddress.trim() as `0x${string}`;
      const dec = await client.readContract({
        address: addr,
        abi: ERC20_META_ABI,
        functionName: "decimals",
      });
      const decimals = Number(dec);
      await cacheResolvedToken(networkId, sym, addr, decimals, "user-contract");
      return { address: addr, decimals };
    } catch {
      // Not deployed on this networkId
    }
  }

  const dexChain = DEXSCREENER_CHAIN_BY_NET[networkId];
  if (!dexChain) return null;

  try {
    const res = await fetch(
      `https://api.dexscreener.com/latest/dex/search?q=${encodeURIComponent(sym)}`,
      { cache: "no-store", signal: AbortSignal.timeout(5000) }
    );
    if (!res.ok) return null;
    const data = (await res.json()) as {
      pairs?: Array<{
        chainId?: string;
        liquidity?: { usd?: number };
        baseToken?: { address?: string; symbol?: string };
      }>;
    };
    const match = (data.pairs ?? [])
      .filter(
        (p) =>
          p.chainId === dexChain &&
          (p.liquidity?.usd ?? 0) >= 15_000 &&
          p.baseToken?.symbol?.trim().toUpperCase() === sym &&
          /^0x[a-fA-F0-9]{40}$/.test(p.baseToken?.address || "")
      )
      .sort((a, b) => (b.liquidity?.usd ?? 0) - (a.liquidity?.usd ?? 0))[0];

    if (!match?.baseToken?.address) return null;
    const addr = match.baseToken.address as `0x${string}`;
    const dec = await client.readContract({
      address: addr,
      abi: ERC20_META_ABI,
      functionName: "decimals",
    });
    const decimals = Number(dec);
    await cacheResolvedToken(networkId, sym, addr, decimals, "dexscreener");
    return { address: addr, decimals };
  } catch {
    return null;
  }
}

/**
 * Reverse-resolves any inbound ERC-20 / BEP-20 contract address into `{ symbol, decimals }`
 * for universal deposit scanning across all tokens.
 */
export async function resolveEvmTokenByAddress(
  networkId: string,
  contractAddress: string
): Promise<{ symbol: string; decimals: number } | null> {
  const lower = contractAddress.trim().toLowerCase();
  const staticMatch = CANONICAL_BY_NET_ADDR[networkId]?.[lower];
  if (staticMatch) return staticMatch;

  if (isDatabaseConfigured()) {
    try {
      await ensureSchema();
      const pool = getPool();
      const cached = await pool.query<{ symbol: string; decimals: number }>(
        `SELECT symbol, decimals FROM token_contracts_cache
         WHERE network_id = $1 AND LOWER(contract_address) = $2 LIMIT 1`,
        [networkId, lower]
      );
      if (cached.rows[0]) {
        return {
          symbol: cached.rows[0].symbol.toUpperCase(),
          decimals: Number(cached.rows[0].decimals),
        };
      }
    } catch {
      // Fall through cleanly
    }
  }

  if (process.env.BITRATE_CHAIN_MODE?.trim().toLowerCase() !== "mainnet") {
    return null;
  }

  try {
    const client = getMainnetPublicClient(networkId);
    const addr = contractAddress.trim() as `0x${string}`;
    const [onChainSym, onChainDec] = await Promise.all([
      client.readContract({ address: addr, abi: ERC20_META_ABI, functionName: "symbol" }),
      client.readContract({ address: addr, abi: ERC20_META_ABI, functionName: "decimals" }),
    ]);
    const rawSym = String(onChainSym || "").trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (!rawSym || rawSym.length > 16) return null;
    const decimals = Number(onChainDec);
    await cacheResolvedToken(networkId, rawSym, addr, decimals, "onchain-log");
    return { symbol: rawSym, decimals };
  } catch {
    return null;
  }
}
