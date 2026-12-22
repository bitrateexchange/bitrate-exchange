export function formatPricePlain(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "0.00";
  const abs = Math.abs(value);
  if (abs === 0) return "0.00";
  if (abs < 0.0001) return value.toFixed(8);
  if (abs < 0.01) return value.toFixed(6);
  if (abs < 1) return value.toFixed(4);
  return value.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export function formatUsd(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "$0.00";
  return `$${formatPricePlain(value)}`;
}

/**
 * Formats small USD fees with 4 decimals (< $1) and 2 decimals (>= $1), matching Binance/Trust Wallet.
 */
export function formatFeeUsd(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value) || value === 0) return "0.00";
  const abs = Math.abs(value);
  if (abs < 0.0001) return value.toFixed(8);
  if (abs < 1) return value.toFixed(4);
  return value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

const BTC_LIKE = new Set(["BTC", "WBTC", "BTCB", "CBBTC"]);
const STABLE_LIKE = new Set(["USDT", "USDC", "DAI", "FDUSD"]);

/**
 * Formats crypto token quantities matching Binance / Trust Wallet / Bitget precision:
 * - BTC / wrapped BTC: up to 8 decimals (1 satoshi)
 * - Stablecoins (USDT/USDC/DAI/FDUSD): 2–6 decimals
 * - ETH / BNB / POL / SOL / ERC-20 / BEP-20: 4–8 decimals
 */
export function formatTokenAmount(value: number | null | undefined, symbol?: string): string {
  if (value === null || value === undefined || !Number.isFinite(value) || value === 0) {
    return "0.00";
  }
  const sym = (symbol || "").toUpperCase();
  const abs = Math.abs(value);
  let maxDecimals = 8;
  let minDecimals = 4;

  if (BTC_LIKE.has(sym)) {
    maxDecimals = 8;
    minDecimals = abs < 1 ? 8 : 6;
  } else if (STABLE_LIKE.has(sym)) {
    maxDecimals = 6;
    minDecimals = 2;
  } else {
    maxDecimals = 8;
    minDecimals = abs < 1 ? 6 : 4;
  }

  return value.toLocaleString("en-US", {
    minimumFractionDigits: minDecimals,
    maximumFractionDigits: maxDecimals,
  });
}

export function formatCompactUsd(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "$0";
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    notation: "compact",
    maximumFractionDigits: 2,
  }).format(value);
}

export function formatCompactNumber(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "0";
  return new Intl.NumberFormat("en-US", {
    notation: "compact",
    maximumFractionDigits: 2,
  }).format(value);
}

export function formatPercent(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "0.00%";
  const sign = value > 0 ? "+" : "";
  return `${sign}${value.toFixed(2)}%`;
}

export function shortenAddress(address: string, chars = 4): string {
  if (!address || address.length < chars * 2 + 2) return address;
  return `${address.slice(0, chars + 2)}...${address.slice(-chars)}`;
}
