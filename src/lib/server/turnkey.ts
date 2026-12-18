import {
  defaultBitcoinMainnetP2WPKHAccountAtIndex,
  defaultBitcoinTestnetP2WPKHAccountAtIndex,
  defaultEthereumAccountAtIndex,
  defaultSolanaAccountAtIndex,
  defaultTronAccountAtIndex,
  defaultXrpAccountAtIndex,
  Turnkey,
} from "@turnkey/sdk-server";
import { createAccount } from "@turnkey/viem";
import {
  createPublicClient,
  createWalletClient,
  formatEther,
  formatUnits,
  http,
  parseEther,
  parseUnits,
  type Chain,
} from "viem";
import {
  arbitrum,
  arbitrumSepolia,
  base,
  baseSepolia,
  bsc,
  bscTestnet,
  mainnet,
  polygon,
  polygonAmoy,
  sepolia,
} from "viem/chains";
import type { DepositAddresses } from "@/lib/deposit-networks";
import { isDatabaseConfigured, withTransaction } from "./db";
import { resolveEvmTokenContract, STATIC_MAINNET_EVM_TOKENS } from "./evm-tokens";

const ERC20_TRANSFER_ABI = [
  {
    type: "function",
    name: "transfer",
    stateMutability: "nonpayable",
    inputs: [
      { name: "to", type: "address" },
      { name: "value", type: "uint256" },
    ],
    outputs: [{ name: "", type: "bool" }],
  },
  {
    type: "function",
    name: "approve",
    stateMutability: "nonpayable",
    inputs: [
      { name: "spender", type: "address" },
      { name: "value", type: "uint256" },
    ],
    outputs: [{ name: "", type: "bool" }],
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
] as const;

export const ZEROX_NATIVE_SENTINEL = "0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE";
export const ACTIVE_EVM_NETWORKS = ["base", "arbitrum", "bep20", "polygon", "erc20"] as const;

export function getColdVaultSafeAddress(): `0x${string}` | null {
  const addr =
    process.env.COLD_VAULT_SAFE_ADDRESS?.trim() ||
    process.env.NEXT_PUBLIC_FEE_RECIPIENT?.trim();
  if (!addr || !addr.startsWith("0x") || addr === "0x0000000000000000000000000000000000000000") {
    return null;
  }
  return addr as `0x${string}`;
}

export function getChainMode(): "mainnet" | "testnet" {
  return process.env.BITRATE_CHAIN_MODE?.trim().toLowerCase() === "mainnet"
    ? "mainnet"
    : "testnet";
}

export function isTurnkeyConfigured(): boolean {
  return Boolean(
    process.env.TURNKEY_ORGANIZATION_ID?.trim() &&
      process.env.TURNKEY_API_PUBLIC_KEY?.trim() &&
      process.env.TURNKEY_API_PRIVATE_KEY?.trim() &&
      process.env.TURNKEY_MASTER_WALLET_ID?.trim()
  );
}

export function isTurnkeyHotSignerReady(): boolean {
  return Boolean(
    isTurnkeyConfigured() &&
      process.env.TURNKEY_HOT_WALLET_ADDRESS?.trim()?.startsWith("0x")
  );
}

function getTurnkeySdk() {
  const organizationId = process.env.TURNKEY_ORGANIZATION_ID!.trim();
  const apiPublicKey = process.env.TURNKEY_API_PUBLIC_KEY!.trim();
  const apiPrivateKey = process.env.TURNKEY_API_PRIVATE_KEY!.trim();

  const tk = new Turnkey({
    apiBaseUrl: "https://api.turnkey.com",
    defaultOrganizationId: organizationId,
    apiPublicKey,
    apiPrivateKey,
  });

  return { organizationId, client: tk.apiClient() };
}

export interface EvmRuntimeConfig {
  chain: Chain;
  rpcUrl: string;
  nativeSymbol: string;
  tokenContracts: Record<string, { address: `0x${string}`; decimals: number }>;
}

export function getEvmRuntimeConfig(networkId: string): EvmRuntimeConfig {
  const isMainnet = getChainMode() === "mainnet";

  if (networkId === "bep20") {
    return isMainnet
      ? {
          chain: bsc,
          rpcUrl: process.env.BSC_RPC_URL?.trim() || "https://bsc-dataseed.binance.org",
          nativeSymbol: "BNB",
          tokenContracts: STATIC_MAINNET_EVM_TOKENS.bep20,
        }
      : {
          chain: bscTestnet,
          rpcUrl:
            process.env.BSC_TESTNET_RPC_URL?.trim() ||
            "https://data-seed-prebsc-1-s1.binance.org:8545",
          nativeSymbol: "BNB",
          tokenContracts: {},
        };
  }

  if (networkId === "base") {
    return isMainnet
      ? {
          chain: base,
          rpcUrl: process.env.BASE_RPC_URL?.trim() || "https://mainnet.base.org",
          nativeSymbol: "ETH",
          tokenContracts: STATIC_MAINNET_EVM_TOKENS.base,
        }
      : {
          chain: baseSepolia,
          rpcUrl: process.env.BASE_SEPOLIA_RPC_URL?.trim() || "https://sepolia.base.org",
          nativeSymbol: "ETH",
          tokenContracts: {},
        };
  }

  if (networkId === "arbitrum") {
    return isMainnet
      ? {
          chain: arbitrum,
          rpcUrl: process.env.ARBITRUM_RPC_URL?.trim() || "https://arb1.arbitrum.io/rpc",
          nativeSymbol: "ETH",
          tokenContracts: STATIC_MAINNET_EVM_TOKENS.arbitrum,
        }
      : {
          chain: arbitrumSepolia,
          rpcUrl:
            process.env.ARBITRUM_SEPOLIA_RPC_URL?.trim() ||
            "https://sepolia-rollup.arbitrum.io/rpc",
          nativeSymbol: "ETH",
          tokenContracts: {},
        };
  }

  if (networkId === "polygon") {
    return isMainnet
      ? {
          chain: polygon,
          rpcUrl: process.env.POLYGON_RPC_URL?.trim() || "https://polygon-bor-rpc.publicnode.com",
          nativeSymbol: "POL",
          tokenContracts: STATIC_MAINNET_EVM_TOKENS.polygon,
        }
      : {
          chain: polygonAmoy,
          rpcUrl:
            process.env.POLYGON_AMOY_RPC_URL?.trim() || "https://rpc-amoy.polygon.technology",
          nativeSymbol: "POL",
          tokenContracts: {},
        };
  }

  return isMainnet
    ? {
        chain: mainnet,
        rpcUrl: process.env.ETHEREUM_RPC_URL?.trim() || "https://ethereum-rpc.publicnode.com",
        nativeSymbol: "ETH",
        tokenContracts: STATIC_MAINNET_EVM_TOKENS.erc20,
      }
    : {
        chain: sepolia,
        rpcUrl: process.env.SEPOLIA_RPC_URL?.trim() || "https://ethereum-sepolia-rpc.publicnode.com",
        nativeSymbol: "ETH",
        tokenContracts: {},
      };
}

/**
 * Provisions real MPC-backed deposit addresses inside Turnkey for EVM, BTC, SOL, TRON & XRP
 * under Bitrate's Master HD Wallet at deterministic derivation index.
 */
export async function provisionTurnkeyDepositAddresses(
  hdIndex: number
): Promise<Omit<DepositAddresses, "xrpTag"> & { custodySource: "turnkey-mpc"; walletId: string }> {
  const { organizationId, client } = getTurnkeySdk();
  const walletId = process.env.TURNKEY_MASTER_WALLET_ID!.trim();
  const isTestnet = getChainMode() === "testnet";

  const accounts = [
    defaultEthereumAccountAtIndex(hdIndex),
    isTestnet
      ? defaultBitcoinTestnetP2WPKHAccountAtIndex(hdIndex)
      : defaultBitcoinMainnetP2WPKHAccountAtIndex(hdIndex),
    defaultSolanaAccountAtIndex(hdIndex),
    defaultTronAccountAtIndex(hdIndex),
    defaultXrpAccountAtIndex(hdIndex),
  ];

  const created = await client.createWalletAccounts({
    organizationId,
    walletId,
    accounts,
  });

  const addrs = created.addresses ?? [];
  const sharedXrp = process.env.EXCHANGE_XRP_SHARED_ADDRESS?.trim();

  return {
    evm: (addrs[0] || "") as `0x${string}`,
    btc: addrs[1] || "",
    sol: addrs[2] || "",
    tron: addrs[3] || "",
    xrp: sharedXrp || addrs[4] || "",
    custodySource: "turnkey-mpc",
    walletId,
  };
}

/**
 * Serializes EVM broadcasts per (networkId, fromAddress) using a Postgres advisory lock
 * and fetches the `pending` nonce inside the lock so concurrent withdrawals/swaps never collide.
 */
async function withEvmNonceLock<T>(
  networkId: string,
  fromAddress: `0x${string}`,
  publicClient: {
    getTransactionCount: (args: { address: `0x${string}`; blockTag: "pending" }) => Promise<number>;
  },
  fn: (nonce: number) => Promise<T>
): Promise<T> {
  const fetchPendingNonce = () =>
    publicClient.getTransactionCount({ address: fromAddress, blockTag: "pending" });

  if (!isDatabaseConfigured()) {
    return fn(await fetchPendingNonce());
  }

  return withTransaction(async (client) => {
    const lockKey = `evm_nonce:${networkId}:${fromAddress.toLowerCase()}`;
    await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [lockKey]);
    const nonce = await fetchPendingNonce();
    return fn(nonce);
  });
}

/**
 * Signs and broadcasts a real EVM transfer from either the Hot MPC Vault or a user's
 * deposit mailbox (sweep), returning on-chain txHash & exact gas paid.
 */
export async function executeTurnkeyEvmTransfer(params: {
  fromAddress: `0x${string}`;
  toAddress: `0x${string}`;
  networkId: string;
  symbol: string;
  amount: number;
  nativePriceUsd?: number;
  sweepMaxNative?: boolean;
}): Promise<{ txHash: string; gasPaidNative: number; gasPaidUsd: number }> {
  const { organizationId, client } = getTurnkeySdk();
  const runtime = getEvmRuntimeConfig(params.networkId);
  const sym = params.symbol.toUpperCase();

  const tkAccount = await createAccount({
    client,
    organizationId,
    signWith: params.fromAddress,
  });

  const publicClient = createPublicClient({
    chain: runtime.chain,
    transport: http(runtime.rpcUrl),
  });

  const walletClient = createWalletClient({
    account: tkAccount,
    chain: runtime.chain,
    transport: http(runtime.rpcUrl),
  });

  let txHash: `0x${string}`;
  if (sym === runtime.nativeSymbol) {
    if (params.sweepMaxNative) {
      const balanceWei = await publicClient.getBalance({ address: params.fromAddress });
      const fees = await publicClient.estimateFeesPerGas().catch(async () => ({
        maxFeePerGas: (await publicClient.getGasPrice()) * 2n,
        maxPriorityFeePerGas: 1_000_000_000n,
      }));
      const maxFee = fees.maxFeePerGas ?? 20_000_000_000n;
      const estimatedGas = await publicClient
        .estimateGas({
          account: params.fromAddress,
          to: params.toAddress,
          value: balanceWei > 1_000_000_000_000_000n ? balanceWei / 2n : balanceWei,
        })
        .catch(() => 250_000n);
      // Add 20% gas headroom because testnets/EIP upgrades can require >21,000 gas for new-account state creation
      const gasLimit = estimatedGas > 21_000n ? (estimatedGas * 12n) / 10n : 25_200n;
      const reserveWei = (gasLimit * maxFee * 15n) / 10n;
      const sendWei = balanceWei > reserveWei ? balanceWei - reserveWei : 0n;
      if (sendWei <= 0n) {
        throw new Error(
          `On-chain ${runtime.nativeSymbol} balance (${formatEther(balanceWei)}) is too small to cover sweep gas.`
        );
      }
      txHash = await withEvmNonceLock(params.networkId, params.fromAddress, publicClient, (nonce) =>
        walletClient.sendTransaction({
          to: params.toAddress,
          value: sendWei,
          gas: gasLimit,
          maxFeePerGas: maxFee,
          maxPriorityFeePerGas: fees.maxPriorityFeePerGas ?? 1_000_000_000n,
          nonce,
        })
      );
    } else {
      txHash = await withEvmNonceLock(params.networkId, params.fromAddress, publicClient, (nonce) =>
        walletClient.sendTransaction({
          to: params.toAddress,
          value: parseEther(params.amount.toFixed(18)),
          nonce,
        })
      );
    }
  } else {
    const tokenCfg =
      runtime.tokenContracts[sym] ?? (await resolveEvmTokenContract(params.networkId, sym));
    if (!tokenCfg) {
      throw new Error(
        `${sym} contract is not mapped on ${runtime.chain.name}. Complete manually or switch BITRATE_CHAIN_MODE.`
      );
    }
    txHash = await withEvmNonceLock(params.networkId, params.fromAddress, publicClient, (nonce) =>
      walletClient.writeContract({
        address: tokenCfg.address,
        abi: ERC20_TRANSFER_ABI,
        functionName: "transfer",
        args: [params.toAddress, parseUnits(params.amount.toFixed(tokenCfg.decimals), tokenCfg.decimals)],
        nonce,
      })
    );
  }

  const receipt = await publicClient.waitForTransactionReceipt({ hash: txHash });
  if (receipt.status !== "success") {
    throw new Error(`On-chain transaction reverted (hash: ${txHash}).`);
  }
  const gasWei = receipt.gasUsed * (receipt.effectiveGasPrice ?? 0n);
  const gasPaidNative = Number(formatEther(gasWei));
  const nativeUsd = params.nativePriceUsd && params.nativePriceUsd > 0 ? params.nativePriceUsd : 0;
  const gasPaidUsd = Number((gasPaidNative * nativeUsd).toFixed(8));

  return {
    txHash,
    gasPaidNative,
    gasPaidUsd,
  };
}

export async function getEvmHotWalletTokenBalance(params: {
  networkId: string;
  symbol: string;
  address?: `0x${string}`;
}): Promise<{ balance: number; decimals: number; isNative: boolean; tokenMapped: boolean }> {
  const targetAddr =
    params.address || (process.env.TURNKEY_HOT_WALLET_ADDRESS?.trim() as `0x${string}` | undefined);
  if (!targetAddr || !targetAddr.startsWith("0x")) {
    return { balance: 0, decimals: 18, isNative: false, tokenMapped: false };
  }

  const runtime = getEvmRuntimeConfig(params.networkId);
  const sym = params.symbol.toUpperCase();
  const publicClient = createPublicClient({
    chain: runtime.chain,
    transport: http(runtime.rpcUrl),
  });

  if (sym === runtime.nativeSymbol) {
    const wei = await publicClient.getBalance({ address: targetAddr });
    return {
      balance: Number(formatEther(wei)),
      decimals: 18,
      isNative: true,
      tokenMapped: true,
    };
  }

  const tokenCfg =
    runtime.tokenContracts[sym] ?? (await resolveEvmTokenContract(params.networkId, sym));
  if (!tokenCfg) {
    return { balance: 0, decimals: 18, isNative: false, tokenMapped: false };
  }

  const raw = await publicClient.readContract({
    address: tokenCfg.address,
    abi: ERC20_TRANSFER_ABI,
    functionName: "balanceOf",
    args: [targetAddr],
  });
  return {
    balance: Number(formatUnits(raw, tokenCfg.decimals)),
    decimals: tokenCfg.decimals,
    isNative: false,
    tokenMapped: true,
  };
}

export async function getEvmHotWalletSnapshot(params: {
  networkId: string;
  address?: `0x${string}`;
}): Promise<Record<string, number>> {
  const targetAddr =
    params.address || (process.env.TURNKEY_HOT_WALLET_ADDRESS?.trim() as `0x${string}` | undefined);
  if (!targetAddr || !targetAddr.startsWith("0x")) return {};

  const runtime = getEvmRuntimeConfig(params.networkId);
  const publicClient = createPublicClient({
    chain: runtime.chain,
    transport: http(runtime.rpcUrl),
  });

  const out: Record<string, number> = {};
  const nativePromise = publicClient
    .getBalance({ address: targetAddr })
    .then((wei) => {
      out[runtime.nativeSymbol] = Number(Number(formatEther(wei)).toFixed(6));
    })
    .catch(() => {});

  const seenAddrs = new Set<string>();
  const tokenEntries = Object.entries(runtime.tokenContracts).filter(([, cfg]) => {
    const k = cfg.address.toLowerCase();
    if (seenAddrs.has(k)) return false;
    seenAddrs.add(k);
    return true;
  });

  await Promise.all([
    nativePromise,
    ...tokenEntries.map(async ([sym, cfg]) => {
      try {
        const raw = await publicClient.readContract({
          address: cfg.address,
          abi: ERC20_TRANSFER_ABI,
          functionName: "balanceOf",
          args: [targetAddr],
        });
        out[sym] = Number(Number(formatUnits(raw, cfg.decimals)).toFixed(6));
      } catch {
        // Skip slow token RPC checks cleanly
      }
    }),
  ]);
  return out;
}

export async function getAllActiveEvmSnapshots(
  address?: `0x${string}`
): Promise<Record<string, Record<string, number>>> {
  const chains = getChainMode() === "mainnet" ? ACTIVE_EVM_NETWORKS : (["erc20", "base"] as const);
  const entries = await Promise.all(
    chains.map(async (networkId) => {
      const snap = await getEvmHotWalletSnapshot({ networkId, address }).catch(() => ({}));
      return [networkId, snap] as const;
    })
  );
  return Object.fromEntries(entries);
}

/**
 * Checks native gas on a deposit mailbox before an ERC-20 sweep; drips exact
 * gas × 1.5 from TURNKEY_HOT_WALLET_ADDRESS if short.
 */
export async function ensureNativeGasForErc20Transfer(params: {
  depositAddress: `0x${string}`;
  networkId: string;
  hotAddress: `0x${string}`;
  nativePriceUsd?: number;
}): Promise<{
  dripped: boolean;
  txHash?: string;
  gasPaidNative: number;
  gasPaidUsd: number;
}> {
  const runtime = getEvmRuntimeConfig(params.networkId);
  const publicClient = createPublicClient({
    chain: runtime.chain,
    transport: http(runtime.rpcUrl),
  });

  const balanceWei = await publicClient.getBalance({ address: params.depositAddress });
  const fees = await publicClient.estimateFeesPerGas().catch(async () => ({
    maxFeePerGas: (await publicClient.getGasPrice()) * 2n,
  }));
  const maxFee = fees.maxFeePerGas ?? 2_000_000_000n;
  // Standard ERC-20 transfer ~65,000 gas; buffer x1.5 = ~97,500 gas worth of native wei
  const estimatedNeededWei = (65_000n * maxFee * 15n) / 10n;

  if (balanceWei >= estimatedNeededWei) {
    return { dripped: false, gasPaidNative: 0, gasPaidUsd: 0 };
  }

  const topUpWei = estimatedNeededWei - balanceWei;
  const topUpAmount = Number(formatEther(topUpWei));
  const out = await executeTurnkeyEvmTransfer({
    fromAddress: params.hotAddress,
    toAddress: params.depositAddress,
    networkId: params.networkId,
    symbol: runtime.nativeSymbol,
    amount: Math.max(0.000001, topUpAmount),
    nativePriceUsd: params.nativePriceUsd,
  });

  return {
    dripped: true,
    txHash: out.txHash,
    gasPaidNative: topUpAmount + out.gasPaidNative,
    gasPaidUsd: Number(((topUpAmount + out.gasPaidNative) * (params.nativePriceUsd ?? 0)).toFixed(8)),
  };
}

/**
 * Shared Turnkey EVM contract execution helper (ERC-20 allowance approval + signed calldata tx).
 */
export async function executeTurnkeyCalldataTx(params: {
  networkId: string;
  signerAddress: `0x${string}`;
  to: `0x${string}`;
  data: `0x${string}`;
  value?: string | bigint;
  approvalTokenAddress?: string;
  approvalSpender?: `0x${string}`;
  approvalAmountBase?: string;
  nativePriceUsd?: number;
}): Promise<{ txHash: string; gasPaidNative: number; gasPaidUsd: number }> {
  const runtime = getEvmRuntimeConfig(params.networkId);
  const { organizationId, client } = getTurnkeySdk();
  const tkAccount = await createAccount({
    client,
    organizationId,
    signWith: params.signerAddress,
  });
  const publicClient = createPublicClient({ chain: runtime.chain, transport: http(runtime.rpcUrl) });
  const walletClient = createWalletClient({
    account: tkAccount,
    chain: runtime.chain,
    transport: http(runtime.rpcUrl),
  });

  if (
    params.approvalTokenAddress &&
    params.approvalTokenAddress !== ZEROX_NATIVE_SENTINEL &&
    params.approvalSpender &&
    params.approvalAmountBase
  ) {
    const spender = params.approvalSpender;
    const needed = BigInt(params.approvalAmountBase);
    const currentAllow = await publicClient.readContract({
      address: params.approvalTokenAddress as `0x${string}`,
      abi: ERC20_TRANSFER_ABI,
      functionName: "allowance",
      args: [params.signerAddress, spender],
    });
    if (currentAllow < needed) {
      const approveHash = await withEvmNonceLock(
        params.networkId,
        params.signerAddress,
        publicClient,
        (nonce) =>
          walletClient.writeContract({
            address: params.approvalTokenAddress as `0x${string}`,
            abi: ERC20_TRANSFER_ABI,
            functionName: "approve",
            args: [spender, needed],
            nonce,
          })
      );
      const approveReceipt = await publicClient.waitForTransactionReceipt({ hash: approveHash });
      if (approveReceipt.status !== "success") {
        throw new Error(`ERC-20 approval reverted (hash: ${approveHash}).`);
      }
    }
  }

  const txHash = await withEvmNonceLock(
    params.networkId,
    params.signerAddress,
    publicClient,
    (nonce) =>
      walletClient.sendTransaction({
        to: params.to,
        data: params.data,
        value: typeof params.value === "bigint" ? params.value : BigInt(params.value || "0"),
        nonce,
      })
  );
  const receipt = await publicClient.waitForTransactionReceipt({ hash: txHash });
  if (receipt.status !== "success") {
    throw new Error(`On-chain transaction reverted (hash: ${txHash}).`);
  }

  const gasWei = receipt.gasUsed * (receipt.effectiveGasPrice ?? 0n);
  const gasPaidNative = Number(formatEther(gasWei));
  const nativeUsd = params.nativePriceUsd && params.nativePriceUsd > 0 ? params.nativePriceUsd : 0;
  const gasPaidUsd = Number((gasPaidNative * nativeUsd).toFixed(8));

  return { txHash, gasPaidNative, gasPaidUsd };
}

/**
 * Automated DEX liquidity rebalancer (Mainnet + ZEROX_API_KEY):
 * When Hot MPC doesn't yet hold enough of `targetSymbol` to fulfill an EVM payout,
 * swaps surplus native/ERC-20 inventory inside the Hot Wallet via 0x Swap v2.
 */
export async function rebalanceHotWalletWithZeroX(params: {
  networkId: string;
  targetSymbol: string;
  neededAmount: number;
  targetPriceUsd: number;
  pricesBySymbol: Record<string, number>;
  hotAddress: `0x${string}`;
}): Promise<{
  rebalanced: boolean;
  reason?: string;
  txHash?: string;
  soldSymbol?: string;
  soldAmount?: number;
  boughtAmount?: number;
  gasPaidNative?: number;
  gasPaidUsd?: number;
}> {
  if (getChainMode() !== "mainnet") {
    return { rebalanced: false, reason: "0x DEX auto-rebalance runs in mainnet mode only." };
  }
  const zeroXKey = process.env.ZEROX_API_KEY?.trim();
  if (!zeroXKey) {
    return { rebalanced: false, reason: "ZEROX_API_KEY not configured for DEX rebalance." };
  }

  const runtime = getEvmRuntimeConfig(params.networkId);
  const targetSym = params.targetSymbol.toUpperCase();
  const isTargetNative = targetSym === runtime.nativeSymbol;
  const targetToken = isTargetNative
    ? null
    : runtime.tokenContracts[targetSym] ?? (await resolveEvmTokenContract(params.networkId, targetSym));
  if (!isTargetNative && !targetToken) {
    return { rebalanced: false, reason: `${targetSym} has no mapped DEX contract on ${runtime.chain.name}.` };
  }

  const targetAddr = isTargetNative ? ZEROX_NATIVE_SENTINEL : targetToken!.address;
  const targetDecimals = isTargetNative ? 18 : targetToken!.decimals;
  const targetUsd = Math.max(0.01, params.targetPriceUsd || params.pricesBySymbol[targetSym] || 0);
  const requiredUsdWithBuffer = params.neededAmount * targetUsd * 1.035;

  const snapshot = await getEvmHotWalletSnapshot({
    networkId: params.networkId,
    address: params.hotAddress,
  });

  // Prefer spending stablecoins first before native gas asset
  const candidates = [...Object.keys(runtime.tokenContracts), runtime.nativeSymbol].filter(
    (s) => s !== targetSym
  );
  let chosenSource: { symbol: string; sellAmount: number; decimals: number; tokenAddress: string } | null =
    null;

  for (const sym of candidates) {
    const avail = snapshot[sym] ?? 0;
    const price = params.pricesBySymbol[sym] ?? (["USDT", "USDC"].includes(sym) ? 1 : 0);
    if (!avail || !price) continue;
    const gasReserve = sym === runtime.nativeSymbol ? Math.min(0.01, avail * 0.25) : 0;
    const spendable = Math.max(0, avail - gasReserve);
    if (spendable * price < requiredUsdWithBuffer) continue;

    const sellAmount = Number((requiredUsdWithBuffer / price).toFixed(6));
    const isNative = sym === runtime.nativeSymbol;
    const cfg = runtime.tokenContracts[sym];
    if (!isNative && !cfg) continue;

    chosenSource = {
      symbol: sym,
      sellAmount,
      decimals: isNative ? 18 : cfg.decimals,
      tokenAddress: isNative ? ZEROX_NATIVE_SENTINEL : cfg.address,
    };
    break;
  }

  if (!chosenSource) {
    return {
      rebalanced: false,
      reason: `Hot MPC lacks surplus liquidity to DEX-swap ~$${requiredUsdWithBuffer.toFixed(2)} into ${targetSym}.`,
    };
  }

  const sellAmountBase = parseUnits(
    chosenSource.sellAmount.toFixed(chosenSource.decimals),
    chosenSource.decimals
  ).toString();
  const qParams = new URLSearchParams({
    chainId: String(runtime.chain.id),
    sellToken: chosenSource.tokenAddress,
    buyToken: targetAddr,
    sellAmount: sellAmountBase,
    taker: params.hotAddress,
  });

  const zxRes = await fetch(`https://api.0x.org/swap/allowance-holder/quote?${qParams.toString()}`, {
    headers: {
      "0x-api-key": zeroXKey,
      "0x-version": "v2",
    },
  });
  if (!zxRes.ok) {
    return { rebalanced: false, reason: `0x quote HTTP ${zxRes.status}.` };
  }

  const zx = (await zxRes.json()) as {
    buyAmount?: string;
    issues?: { allowance?: { spender?: string } | null };
    transaction?: { to: `0x${string}`; data: `0x${string}`; value?: string; gas?: string };
  };
  if (!zx.transaction?.to || !zx.transaction?.data) {
    return { rebalanced: false, reason: "0x returned incomplete swap calldata." };
  }

  const exec = await executeTurnkeyCalldataTx({
    networkId: params.networkId,
    signerAddress: params.hotAddress,
    to: zx.transaction.to,
    data: zx.transaction.data,
    value: zx.transaction.value || "0",
    approvalTokenAddress: chosenSource.tokenAddress,
    approvalSpender: zx.issues?.allowance?.spender as `0x${string}` | undefined,
    approvalAmountBase: sellAmountBase,
    nativePriceUsd: params.pricesBySymbol[runtime.nativeSymbol] ?? 0,
  });

  const boughtAmount = zx.buyAmount
    ? Number(Number(formatUnits(BigInt(zx.buyAmount), targetDecimals)).toFixed(8))
    : params.neededAmount;

  return {
    rebalanced: true,
    txHash: exec.txHash,
    soldSymbol: chosenSource.symbol,
    soldAmount: chosenSource.sellAmount,
    boughtAmount,
    gasPaidNative: exec.gasPaidNative,
    gasPaidUsd: exec.gasPaidUsd,
  };
}
