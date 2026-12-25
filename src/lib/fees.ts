export const BITDECK_SPOT_FEE_BPS = Number(process.env.NEXT_PUBLIC_FEE_BPS || "8");
export const BITDECK_SPOT_FEE_RATE = BITDECK_SPOT_FEE_BPS / 10_000; // 0.0008 = 0.08%

export const BITRATE_LIMIT_MAKER_FEE_BPS = Number(process.env.NEXT_PUBLIC_LIMIT_MAKER_FEE_BPS || "8");
export const BITRATE_LIMIT_MAKER_FEE_RATE = BITRATE_LIMIT_MAKER_FEE_BPS / 10_000; // 0.0008 = 0.08%

// Withdrawal profit margin: 0.08% on top of live gas + route fees
export const BITRATE_WITHDRAW_PROFIT_BPS = Number(process.env.NEXT_PUBLIC_WITHDRAW_PROFIT_BPS || "8");
export const BITRATE_WITHDRAW_PROFIT_RATE = BITRATE_WITHDRAW_PROFIT_BPS / 10_000; // 0.0008 = 0.08%

export const MIN_DEPOSIT_USD = 5;
export const MIN_WITHDRAW_USD = 5;
export const HOT_MPC_AUTO_LIMIT_USD = 10_000;
export const BRT_SIGNUP_BONUS = 2000;
export const BRT_REFERRAL_BONUS = 1000;
export const BRT_FIRST_TRADE_BONUS = 50;
export const BRT_PER_TRADE_BONUS = 1;

// Treasury Watermarks & Hedger Thresholds (override via env for larger scale)
export const HOT_LOW_WATERMARK_USD = Number(process.env.HOT_LOW_WATERMARK_USD || "1000");
export const HOT_TARGET_FLOAT_USD = Number(process.env.HOT_TARGET_FLOAT_USD || "2000");
export const HOT_HIGH_WATERMARK_USD = Number(process.env.HOT_HIGH_WATERMARK_USD || "5000");
export const DIRECT_COLD_SWEEP_THRESHOLD_USD = 25_000;
export const HEDGE_BATCH_THRESHOLD_USD = Number(process.env.HEDGE_BATCH_THRESHOLD_USD || "5");
export const HOT_CHAIN_FLOOR_USD = Number(process.env.HOT_CHAIN_FLOOR_USD || "300");

export interface WithdrawNetworkFeeRule {
  networkId: string;
  shortName: string;
  label: string;
  /** Flat fee in USD equivalent (covers both send gas and deposit sweep gas, Binance-style) */
  flatFeeUsd: number;
  /** Optional native-coin flat fee when withdrawing native gas token directly (e.g. BTC on Bitcoin) */
  nativeSymbol?: string;
  nativeFlatFee?: number;
  minWithdrawUsd: number;
  estimatedTime: string;
}

export const WITHDRAW_NETWORK_FEES: Record<string, WithdrawNetworkFeeRule> = {
  bep20: {
    networkId: "bep20",
    shortName: "BEP20",
    label: "BNB Smart Chain (BEP20)",
    flatFeeUsd: 0.3,
    nativeSymbol: "BNB",
    nativeFlatFee: 0.0005,
    minWithdrawUsd: MIN_WITHDRAW_USD,
    estimatedTime: "~1 min",
  },
  base: {
    networkId: "base",
    shortName: "BASE",
    label: "Base Network",
    flatFeeUsd: 0.25,
    nativeSymbol: "ETH",
    nativeFlatFee: 0.0001,
    minWithdrawUsd: MIN_WITHDRAW_USD,
    estimatedTime: "~1 min",
  },
  arbitrum: {
    networkId: "arbitrum",
    shortName: "ARB",
    label: "Arbitrum One",
    flatFeeUsd: 0.3,
    nativeSymbol: "ETH",
    nativeFlatFee: 0.00012,
    minWithdrawUsd: MIN_WITHDRAW_USD,
    estimatedTime: "~1 min",
  },
  polygon: {
    networkId: "polygon",
    shortName: "POL",
    label: "Polygon POS",
    flatFeeUsd: 0.2,
    nativeSymbol: "POL",
    nativeFlatFee: 0.5,
    minWithdrawUsd: MIN_WITHDRAW_USD,
    estimatedTime: "~2 min",
  },
  sol: {
    networkId: "sol",
    shortName: "SOL",
    label: "Solana (SPL)",
    flatFeeUsd: 0.15,
    nativeSymbol: "SOL",
    nativeFlatFee: 0.001,
    minWithdrawUsd: MIN_WITHDRAW_USD,
    estimatedTime: "~30 sec",
  },
  trc20: {
    networkId: "trc20",
    shortName: "TRC20",
    label: "TRON (TRC20)",
    flatFeeUsd: 1.2,
    nativeSymbol: "TRX",
    nativeFlatFee: 5,
    minWithdrawUsd: MIN_WITHDRAW_USD,
    estimatedTime: "~2 min",
  },
  erc20: {
    networkId: "erc20",
    shortName: "ERC20",
    label: "Ethereum (ERC20)",
    flatFeeUsd: 4.0,
    nativeSymbol: "ETH",
    nativeFlatFee: 0.0015,
    minWithdrawUsd: 10,
    estimatedTime: "~3 min",
  },
  btc: {
    networkId: "btc",
    shortName: "BTC",
    label: "Bitcoin (SegWit)",
    flatFeeUsd: 8.5,
    nativeSymbol: "BTC",
    nativeFlatFee: 0.0001,
    minWithdrawUsd: 15,
    estimatedTime: "~20 min",
  },
  xrp: {
    networkId: "xrp",
    shortName: "XRP",
    label: "Ripple (XRP Ledger)",
    flatFeeUsd: 0.25,
    nativeSymbol: "XRP",
    nativeFlatFee: 0.2,
    minWithdrawUsd: MIN_WITHDRAW_USD,
    estimatedTime: "~30 sec",
  },
};

export const CHAIN_ID_TO_WITHDRAW_NETWORK: Record<number, string> = {
  1: "erc20",
  8453: "base",
  42161: "arbitrum",
  56: "bep20",
  137: "polygon",
};

export function getWithdrawFeeRule(networkId: string): WithdrawNetworkFeeRule {
  return WITHDRAW_NETWORK_FEES[networkId] ?? WITHDRAW_NETWORK_FEES.bep20;
}

/**
 * Computes fixed Binance-style withdrawal fee in token units and USD.
 * Covers outbound gas + deposit sweep gas into Hot/Cold Safe custody.
 */
export function computeFixedWithdrawFee(params: {
  symbol: string;
  networkId: string;
  assetPriceUsd?: number;
}): {
  feeToken: number;
  feeUsd: number;
  minWithdrawToken: number;
  minWithdrawUsd: number;
  rule: WithdrawNetworkFeeRule;
} {
  const sym = params.symbol.toUpperCase();
  const rule = getWithdrawFeeRule(params.networkId);
  const price =
    params.assetPriceUsd && params.assetPriceUsd > 0
      ? params.assetPriceUsd
      : sym === "USDT" || sym === "USDC" || sym === "DAI" || sym === "FDUSD"
        ? 1
        : 0;

  let feeToken: number;
  let feeUsd: number;

  if (rule.nativeSymbol === sym && rule.nativeFlatFee !== undefined) {
    feeToken = rule.nativeFlatFee;
    feeUsd = price > 0 ? Number((feeToken * price).toFixed(4)) : rule.flatFeeUsd;
  } else if (price > 0) {
    feeUsd = rule.flatFeeUsd;
    feeToken = Number((rule.flatFeeUsd / price).toFixed(8));
  } else {
    feeUsd = rule.flatFeeUsd;
    feeToken = rule.flatFeeUsd;
  }

  const minWithdrawToken =
    price > 0 ? Number((rule.minWithdrawUsd / price).toFixed(8)) : rule.minWithdrawUsd;

  return {
    feeToken,
    feeUsd,
    minWithdrawToken,
    minWithdrawUsd: rule.minWithdrawUsd,
    rule,
  };
}

/**
 * Computes transparent live withdrawal fee = live network gas + cross-chain/DEX route cost + 0.08% Bitrate profit.
 * The 0.08% profit is on the NOTIONAL USD value (amount * price), ensuring Bitrate makes margin on every withdrawal.
 */
export function computeDynamicWithdrawFee(params: {
  symbol: string;
  networkId: string;
  amount: number;
  assetPriceUsd?: number;
  liveNetworkGasUsd: number;
  routeFeeUsd?: number;
}): {
  gasUsd: number;
  routeFeeUsd: number;
  profitBps: number;
  profitUsd: number;
  totalFeeUsd: number;
  feeToken: number;
  notionalUsd: number;
  minWithdrawToken: number;
  minWithdrawUsd: number;
  rule: WithdrawNetworkFeeRule;
} {
  const baseline = computeFixedWithdrawFee({
    symbol: params.symbol,
    networkId: params.networkId,
    assetPriceUsd: params.assetPriceUsd,
  });
  const sym = params.symbol.toUpperCase();
  const price =
    params.assetPriceUsd && params.assetPriceUsd > 0
      ? params.assetPriceUsd
      : sym === "USDT" || sym === "USDC" || sym === "DAI" || sym === "FDUSD"
        ? 1
        : 0;
  const notionalUsd = price > 0 && params.amount > 0 ? params.amount * price : 0;
  const gasUsd = Number(Math.max(0.01, params.liveNetworkGasUsd).toFixed(4));
  const routeFeeUsd = Number(Math.max(0, params.routeFeeUsd ?? 0).toFixed(4));
  
  // 0.08% profit on NOTIONAL USD value (amount * price) - this is Bitrate's margin
  const profitUsd = Number(((notionalUsd * BITRATE_WITHDRAW_PROFIT_BPS) / 10_000).toFixed(4));
  const totalFeeUsd = Number((gasUsd + routeFeeUsd + profitUsd).toFixed(4));
  const feeToken =
    price > 0
      ? Number((totalFeeUsd / price).toFixed(8))
      : baseline.feeToken;

  return {
    gasUsd,
    routeFeeUsd,
    profitBps: BITRATE_WITHDRAW_PROFIT_BPS,
    profitUsd,
    totalFeeUsd,
    feeToken,
    notionalUsd: Number(notionalUsd.toFixed(2)),
    minWithdrawToken: baseline.minWithdrawToken,
    minWithdrawUsd: baseline.minWithdrawUsd,
    rule: baseline.rule,
  };
}