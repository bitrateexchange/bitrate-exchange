import type { GlobalMarketStats, MarketCoin } from "./types";

function makeSparkline(base: number, changePct: number): number[] {
  const pts: number[] = [];
  const start = base / (1 + changePct / 100);
  for (let i = 0; i < 24; i++) {
    const t = i / 23;
    const wave = Math.sin(i * 0.8) * 0.012 + Math.cos(i * 1.4) * 0.006;
    pts.push(Number((start + (base - start) * t + base * wave).toFixed(6)));
  }
  return pts;
}

export const FALLBACK_GLOBAL_STATS: GlobalMarketStats = {
  totalMarketCapUsd: 3_340_000_000_000,
  totalVolume24hUsd: 148_500_000_000,
  btcDominance: 57.4,
  ethDominance: 12.1,
  activeCryptocurrencies: 15840,
  marketCapChange24h: 1.84,
  source: "fallback",
};

const SEED_COINS: Array<[string, string, string, number, number, number, number, number, number]> = [
  ["bitcoin", "btc", "Bitcoin", 97420.5, 1928000000000, 48200000000, 2.34, 0.42, 6.18],
  ["ethereum", "eth", "Ethereum", 3425.18, 412500000000, 24100000000, 3.12, 0.65, 8.4],
  ["tether", "usdt", "Tether", 1.0, 141000000000, 76400000000, 0.01, 0.0, 0.02],
  ["ripple", "xrp", "XRP", 2.41, 138400000000, 9800000000, 4.82, 1.12, 14.5],
  ["solana", "sol", "Solana", 218.64, 104200000000, 6750000000, 5.47, 0.91, 11.2],
  ["binancecoin", "bnb", "BNB", 684.2, 98600000000, 2150000000, 1.24, 0.15, 3.9],
  ["usd-coin", "usdc", "USDC", 1.0, 45200000000, 8900000000, 0.0, 0.0, 0.01],
  ["dogecoin", "doge", "Dogecoin", 0.382, 56300000000, 4120000000, -1.85, -0.4, 9.2],
  ["cardano", "ada", "Cardano", 1.04, 36500000000, 1840000000, 2.65, 0.34, 7.1],
  ["tron", "trx", "TRON", 0.258, 22200000000, 1120000000, 0.92, 0.12, 2.4],
  ["avalanche-2", "avax", "Avalanche", 44.15, 18100000000, 940000000, 3.95, 0.72, 10.3],
  ["chainlink", "link", "Chainlink", 24.8, 15800000000, 1150000000, 6.24, 1.4, 15.8],
  ["sui", "sui", "Sui", 4.42, 13200000000, 1680000000, 7.81, 1.85, 22.1],
  ["shiba-inu", "shib", "Shiba Inu", 0.0000248, 14600000000, 820000000, -2.14, -0.5, 4.7],
  ["toncoin", "ton", "Toncoin", 5.84, 14800000000, 410000000, 1.15, 0.18, -1.9],
  ["polkadot", "dot", "Polkadot", 8.12, 12300000000, 520000000, 2.04, 0.22, 5.6],
  ["uniswap", "uni", "Uniswap", 14.92, 8950000000, 610000000, 4.35, 0.88, 12.4],
  ["litecoin", "ltc", "Litecoin", 112.4, 8450000000, 790000000, 1.62, 0.3, 6.8],
  ["near", "near", "NEAR Protocol", 6.18, 7420000000, 540000000, 3.41, 0.6, 8.9],
  ["pepe", "pepe", "Pepe", 0.0000192, 8080000000, 2340000000, 8.95, 2.1, 19.4],
  ["aave", "aave", "Aave", 318.5, 4780000000, 580000000, 5.12, 0.94, 16.2],
  ["arbitrum", "arb", "Arbitrum", 0.94, 3850000000, 490000000, 2.88, 0.51, 9.7],
  ["optimism", "op", "Optimism", 2.14, 2890000000, 340000000, 1.94, 0.44, 6.2],
  ["matic-network", "pol", "Polygon", 0.54, 4120000000, 310000000, -0.82, -0.15, 3.1],
  ["cosmos", "atom", "Cosmos Hub", 7.45, 2910000000, 260000000, 1.48, 0.25, 4.9],
];

export const FALLBACK_MARKETS: MarketCoin[] = SEED_COINS.map(
  ([id, symbol, name, price, mcap, vol, ch24, ch1h, ch7d], idx) => ({
    id,
    symbol,
    name,
    image: `https://bin.bnbstatic.com/static/assets/logos/${symbol.toUpperCase()}.png`,
    current_price: price,
    market_cap: mcap,
    market_cap_rank: idx + 1,
    total_volume: vol,
    high_24h: price * 1.045,
    low_24h: price * 0.955,
    price_change_percentage_1h_in_currency: ch1h,
    price_change_percentage_24h: ch24,
    price_change_percentage_7d_in_currency: ch7d,
    circulating_supply: mcap / price,
    total_supply: (mcap / price) * 1.15,
    max_supply: null,
    ath: price * 1.35,
    sparkline_in_7d: {
      price: makeSparkline(price, ch7d),
    },
  })
);
