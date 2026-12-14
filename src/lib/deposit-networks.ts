export type AddressFamily = "evm" | "btc" | "sol" | "tron" | "xrp";

export interface DepositAddresses {
  evm: `0x${string}`;
  btc: string;
  sol: string;
  tron: string;
  xrp: string;
  xrpTag: string;
}

export interface NetworkOption {
  id: string;
  label: string;
  shortName: string;
  family: AddressFamily;
  confirmations: string;
}

export const DEPOSIT_NETWORKS: Record<string, NetworkOption> = {
  bep20: { id: "bep20", label: "BNB Smart Chain (BEP20)", shortName: "BEP20", family: "evm", confirmations: "15 blocks" },
  erc20: { id: "erc20", label: "Ethereum (ERC20)", shortName: "ERC20", family: "evm", confirmations: "12 blocks" },
  trc20: { id: "trc20", label: "TRON (TRC20)", shortName: "TRC20", family: "tron", confirmations: "19 blocks" },
  sol: { id: "sol", label: "Solana (SPL)", shortName: "SOL", family: "sol", confirmations: "1 block" },
  base: { id: "base", label: "Base Network", shortName: "BASE", family: "evm", confirmations: "12 blocks" },
  arbitrum: { id: "arbitrum", label: "Arbitrum One", shortName: "ARB", family: "evm", confirmations: "12 blocks" },
  polygon: { id: "polygon", label: "Polygon POS", shortName: "POL", family: "evm", confirmations: "64 blocks" },
  btc: { id: "btc", label: "Bitcoin (SegWit)", shortName: "BTC", family: "btc", confirmations: "2 blocks" },
  xrp: { id: "xrp", label: "Ripple (XRP Ledger)", shortName: "XRP", family: "xrp", confirmations: "1 ledger" },
};

export const COIN_NETWORK_MAP: Record<string, string[]> = {
  USDT: ["trc20", "bep20", "erc20", "sol", "arbitrum", "polygon"],
  USDC: ["erc20", "base", "sol", "arbitrum", "bep20", "polygon"],
  BTC: ["btc", "bep20", "erc20"],
  ETH: ["erc20", "base", "arbitrum", "bep20"],
  SOL: ["sol", "bep20"],
  BNB: ["bep20"],
  TRX: ["trc20", "bep20"],
  XRP: ["xrp", "bep20"],
  POL: ["polygon", "erc20"],
  DOGE: ["bep20", "erc20"],
  ADA: ["bep20"],
  AVAX: ["bep20", "erc20"],
  LINK: ["erc20", "bep20", "arbitrum"],
  SHIB: ["erc20", "bep20"],
  PEPE: ["erc20", "bep20"],
  UNI: ["erc20", "bep20", "arbitrum", "polygon"],
  AAVE: ["erc20", "bep20", "arbitrum", "polygon"],
  ARB: ["arbitrum", "erc20"],
  OP: ["erc20", "bep20"],
  TON: ["bep20", "erc20"],
  NEAR: ["bep20"],
  DOT: ["bep20", "erc20"],
  LTC: ["bep20"],
  SUI: ["bep20"],
  BONK: ["sol"],
  WIF: ["sol"],
  PENGU: ["sol"],
  JUP: ["sol"],
  RAY: ["sol"],
  TRUMP: ["sol"],
  ENA: ["erc20"],
  ONDO: ["erc20", "sol"],
  DAI: ["erc20", "bep20", "polygon", "arbitrum"],
  FDUSD: ["bep20", "erc20", "sol"],
};

export const DEPOSIT_COINS = Object.keys(COIN_NETWORK_MAP);

export function getNetworksForCoin(symbol: string): NetworkOption[] {
  const ids = COIN_NETWORK_MAP[symbol.toUpperCase()] ?? ["bep20", "erc20"];
  return ids.map((id) => DEPOSIT_NETWORKS[id]).filter(Boolean);
}

export function getAddressForFamily(
  addresses: DepositAddresses,
  family: AddressFamily
): string {
  if (family === "btc") return addresses.btc;
  if (family === "sol") return addresses.sol;
  if (family === "tron") return addresses.tron;
  if (family === "xrp") return addresses.xrp;
  return addresses.evm;
}

/**
 * Builds a wallet-scannable payment URI for QR generation (supports specific funding amounts).
 */
export function buildDepositQrValue(params: {
  symbol: string;
  family: AddressFamily;
  address: string;
  amount?: string;
}): string {
  const amt = Number(params.amount || "0");
  const hasAmt = Number.isFinite(amt) && amt > 0;

  if (params.family === "btc") {
    return hasAmt ? `bitcoin:${params.address}?amount=${amt}` : params.address;
  }
  if (params.family === "sol") {
    return hasAmt ? `solana:${params.address}?amount=${amt}` : params.address;
  }
  if (params.family === "evm" && hasAmt && params.symbol.toUpperCase() === "ETH") {
    const wei = BigInt(Math.floor(amt * 1e18)).toString();
    return `ethereum:${params.address}?value=${wei}`;
  }
  if (params.family === "tron" && hasAmt) {
    return `tron:${params.address}?amount=${amt}`;
  }
  if (params.family === "xrp" && hasAmt) {
    return `${params.address}?amount=${amt}`;
  }
  return params.address;
}
