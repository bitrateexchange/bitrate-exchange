import { arbitrum, base, bsc, mainnet, polygon, type Chain } from "viem/chains";

export interface SupportedChainConfig {
  id: number;
  name: string;
  shortName: string;
  nativeSymbol: string;
  rpcUrl: string;
  explorerUrl: string;
  viemChain: Chain;
  usdtAddress?: `0x${string}`;
  usdcAddress?: `0x${string}`;
  zeroXSupported: boolean;
}

export const SUPPORTED_CHAINS: SupportedChainConfig[] = [
  {
    id: 1,
    name: "Ethereum",
    shortName: "ETH",
    nativeSymbol: "ETH",
    rpcUrl: "https://ethereum-rpc.publicnode.com",
    explorerUrl: "https://etherscan.io",
    viemChain: mainnet,
    usdtAddress: "0xdAC17F958D2ee523a2206206994597C13D831ec7",
    usdcAddress: "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48",
    zeroXSupported: true,
  },
  {
    id: 8453,
    name: "Base",
    shortName: "BASE",
    nativeSymbol: "ETH",
    rpcUrl: "https://mainnet.base.org",
    explorerUrl: "https://basescan.org",
    viemChain: base,
    usdcAddress: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
    zeroXSupported: true,
  },
  {
    id: 42161,
    name: "Arbitrum One",
    shortName: "ARB",
    nativeSymbol: "ETH",
    rpcUrl: "https://arb1.arbitrum.io/rpc",
    explorerUrl: "https://arbiscan.io",
    viemChain: arbitrum,
    usdtAddress: "0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9",
    usdcAddress: "0xaf88d065e77c8cC2239327C5EDb3A432268e5831",
    zeroXSupported: true,
  },
  {
    id: 56,
    name: "BNB Smart Chain",
    shortName: "BSC",
    nativeSymbol: "BNB",
    rpcUrl: "https://bsc-dataseed.binance.org",
    explorerUrl: "https://bscscan.com",
    viemChain: bsc,
    usdtAddress: "0x55d398326f99059fF775485246999027B3197955",
    usdcAddress: "0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d",
    zeroXSupported: true,
  },
  {
    id: 137,
    name: "Polygon",
    shortName: "POL",
    nativeSymbol: "POL",
    rpcUrl: "https://polygon-bor-rpc.publicnode.com",
    explorerUrl: "https://polygonscan.com",
    viemChain: polygon,
    usdtAddress: "0xc2132D05D31c914a87C6611C10748AEb04B58e8F",
    usdcAddress: "0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359",
    zeroXSupported: true,
  },
];

export const ERC20_MIN_ABI = [
  {
    type: "function",
    name: "balanceOf",
    stateMutability: "view",
    inputs: [{ name: "account", type: "address" }],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "decimals",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "uint8" }],
  },
  {
    type: "function",
    name: "allowance",
    stateMutability: "view",
    inputs: [
      { name: "owner", type: "address" },
      { name: "spender", type: "address" },
    ],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "approve",
    stateMutability: "nonpayable",
    inputs: [
      { name: "spender", type: "address" },
      { name: "amount", type: "uint256" },
    ],
    outputs: [{ name: "", type: "bool" }],
  },
] as const;

export function getChainById(chainId: number): SupportedChainConfig {
  return SUPPORTED_CHAINS.find((c) => c.id === chainId) ?? SUPPORTED_CHAINS[0];
}
