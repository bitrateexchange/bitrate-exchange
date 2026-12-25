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
  BTC: ["btc", "bep20"],
  ETH: ["erc20", "base", "arbitrum", "bep20"],
  SOL: ["sol", "bep20"],
  BNB: ["bep20"],
  TRX: ["trc20", "bep20"],
  XRP: ["xrp", "bep20"],
  POL: ["polygon", "erc20"],
  DOGE: ["bep20"],
  ADA: ["bep20"],
  AVAX: ["bep20"],
  LINK: ["erc20", "bep20", "arbitrum"],
  SHIB: ["erc20", "bep20"],
  PEPE: ["erc20", "bep20"],
  UNI: ["erc20", "bep20", "arbitrum", "polygon"],
  AAVE: ["erc20", "bep20", "arbitrum", "polygon"],
  ARB: ["arbitrum", "erc20"],
  OP: ["erc20", "bep20"],
  TON: ["bep20", "erc20"],
  NEAR: ["bep20"],
  DOT: ["bep20"],
  LTC: ["bep20"],
  SUI: ["bep20"],
  BONK: ["sol"],
  WIF: ["sol"],
  PENGU: ["sol"],
  JUP: ["sol"],
  RAY: ["sol"],
  TRUMP: ["sol"],
  ENA: ["erc20"],
  ENS: ["erc20"],
  LDO: ["erc20"],
  MKR: ["erc20"],
  RPL: ["erc20"],
  QNT: ["erc20"],
  SNX: ["erc20"],
  COMP: ["erc20"],
  BAL: ["erc20"],
  BLUR: ["erc20"],
  EIGEN: ["erc20"],
  ONDO: ["erc20", "sol"],
  DAI: ["erc20", "bep20", "polygon", "arbitrum"],
  FDUSD: ["bep20", "erc20", "sol"],
};

export const DEPOSIT_COINS = Object.keys(COIN_NETWORK_MAP);

export function getNetworksForCoin(symbol: string): NetworkOption[] {
  const ids = COIN_NETWORK_MAP[symbol.toUpperCase()] ?? ["bep20", "erc20"];
  return ids.map((id) => DEPOSIT_NETWORKS[id]).filter(Boolean);
}

export function isNetworkSupportedForCoin(symbol: string, networkId: string): boolean {
  return getNetworksForCoin(symbol).some((n) => n.id === networkId);
}

export function getAddressPlaceholderForNetwork(networkId: string): string {
  const net = DEPOSIT_NETWORKS[networkId];
  if (!net) return "Enter destination address...";
  if (net.family === "btc") return "bc1q... / 1... / 3... (Bitcoin address)";
  if (net.family === "sol") return "Solana Base58 address (32–44 chars)...";
  if (net.family === "tron") return "T... (34-character TRON TRC20 address)";
  if (net.family === "xrp") return "r... (XRP Ledger address)";
  return `0x... (${net.shortName} EVM wallet address)`;
}

export function validateAddressForNetwork(
  address: string,
  networkId: string
): { valid: boolean; error?: string } {
  const trimmed = address.trim();
  const net = DEPOSIT_NETWORKS[networkId];
  if (!net) {
    return { valid: false, error: `Unsupported withdrawal network '${networkId}'.` };
  }
  if (!trimmed) {
    return { valid: false, error: "Enter a destination blockchain address." };
  }

  if (net.family === "evm") {
    if (!/^0x[a-fA-F0-9]{40}$/.test(trimmed)) {
      return {
        valid: false,
        error: `Invalid ${net.shortName} address. Enter a valid 42-character 0x EVM address.`,
      };
    }
    return { valid: true };
  }

  if (net.family === "btc") {
    const isBech32 = /^(bc1|tb1)[a-z0-9]{25,87}$/.test(trimmed.toLowerCase());
    const isBase58 = /^[13mn2][a-km-zA-HJ-NP-Z1-9]{25,39}$/.test(trimmed);
    if (!isBech32 && !isBase58) {
      return {
        valid: false,
        error: "Invalid Bitcoin address. Enter a valid BTC address (bc1..., 1..., or 3...).",
      };
    }
    return { valid: true };
  }

  if (net.family === "sol") {
    if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(trimmed)) {
      return {
        valid: false,
        error: "Invalid Solana address. Enter a valid 32–44 character Base58 Solana address.",
      };
    }
    return { valid: true };
  }

  if (net.family === "tron") {
    if (!/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(trimmed)) {
      return {
        valid: false,
        error: "Invalid TRON (TRC20) address. TRON addresses must start with 'T' (34 chars).",
      };
    }
    return { valid: true };
  }

  if (net.family === "xrp") {
    if (!/^r[1-9A-HJ-NP-Za-km-z]{24,34}$/.test(trimmed)) {
      return {
        valid: false,
        error: "Invalid XRP Ledger address. XRP addresses must start with 'r' (25–35 chars).",
      };
    }
    return { valid: true };
  }

  return { valid: true };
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
