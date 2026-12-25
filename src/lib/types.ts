export interface MarketCoin {
  id: string;
  symbol: string;
  name: string;
  image: string;
  current_price: number;
  market_cap: number;
  market_cap_rank: number;
  total_volume: number;
  high_24h: number;
  low_24h: number;
  price_change_percentage_1h_in_currency?: number;
  price_change_percentage_24h: number;
  price_change_percentage_7d_in_currency?: number;
  circulating_supply: number;
  total_supply: number | null;
  max_supply: number | null;
  ath: number;
  sparkline_in_7d?: {
    price: number[];
  };
  // Optional metadata for on-chain DEX tokens resolved by contract address
  contractAddress?: string;
  dexChainId?: string;
  dexId?: string;
  dexPairAddress?: string;
  liquidityUsd?: number;
  isBinanceListed?: boolean;
}

export interface GlobalMarketStats {
  totalMarketCapUsd: number;
  totalVolume24hUsd: number;
  btcDominance: number;
  ethDominance: number;
  activeCryptocurrencies: number;
  marketCapChange24h: number;
  source: "live" | "cached" | "fallback";
}

export interface CandlePoint {
  time: number; // Unix timestamp in seconds
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
}

export interface SwapQuote {
  sellSymbol: string;
  buySymbol: string;
  sellAmount: string;
  buyAmount: string;
  executionPrice: number;
  platformFeeBps: number;
  platformFeeUsd: number;
  estimatedGasUsd: number;
  bridgeFeeUsd?: number;
  feeWarning?: string;
  priceImpactPct: number;
  routeLabel: string;
  mode: "0x-live" | "market-router";
  quoteToken?: string;
  expiresAt?: number;
  tx?: {
    to: string;
    data: string;
    value: string;
    gas?: string;
  };
}

export type ExperienceLevel = "beginner" | "intermediate" | "advanced";

export interface GoogleUser {
  email: string;
  name: string;
  age?: number;
  experienceLevel?: ExperienceLevel;
  picture?: string;
  signedInAt: number;
}

export interface TradeRecord {
  id: string;
  timestamp: number;
  side: "BUY" | "SELL" | "SWAP";
  sellSymbol: string;
  sellAmount: number;
  buySymbol: string;
  buyAmount: number;
  priceUsd: number;
  feeUsd: number;
  mode: "on-chain" | "sandbox";
  chainName: string;
  txHash?: string;
  status: "confirmed" | "pending" | "failed";
}

export interface LimitOrder {
  id: string;
  createdAt: number;
  coinId: string;
  symbol: string;
  side: "BUY" | "SELL";
  limitPriceUsd: number;
  amountUsdt: number;
  tokenAmount: number;
  status: "open" | "filled" | "cancelled";
}

export interface TransferRecord {
  id: string;
  direction: "RECEIVE" | "SEND";
  symbol: string;
  amount: number;
  feeAmount?: number;
  usdValue: number;
  networkId: string;
  fromAddress?: string;
  toAddress?: string;
  txHash?: string;
  status: string;
  timestamp: number;
}

export type ExecutionMode = "sandbox" | "on-chain";
