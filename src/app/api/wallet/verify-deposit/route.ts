import { NextRequest, NextResponse } from "next/server";
import { createPublicClient, decodeEventLog, formatEther, formatUnits, http } from "viem";
import { getServerSession } from "@/lib/server/auth";
import { isDatabaseConfigured } from "@/lib/server/db";
import { getUserSnapshotByUid, recordVerifiedDeposit } from "@/lib/server/ledger";
import { fetchServerLivePrices } from "@/lib/server/prices";
import { getChainMode, getEvmRuntimeConfig } from "@/lib/server/turnkey";

const TRANSFER_EVENT_ABI = [
  {
    type: "event",
    name: "Transfer",
    inputs: [
      { indexed: true, name: "from", type: "address" },
      { indexed: true, name: "to", type: "address" },
      { indexed: false, name: "value", type: "uint256" },
    ],
  },
] as const;

async function discoverRecentTxHashes(address: string, networkId: string): Promise<string[]> {
  const isMainnet = getChainMode() === "mainnet";
  let baseUrl = "";
  if (networkId === "erc20") {
    baseUrl = isMainnet ? "https://eth.blockscout.com" : "https://eth-sepolia.blockscout.com";
  } else if (networkId === "base") {
    baseUrl = isMainnet ? "https://base.blockscout.com" : "https://base-sepolia.blockscout.com";
  } else if (networkId === "arbitrum") {
    baseUrl = isMainnet ? "https://arbitrum.blockscout.com" : "";
  } else if (networkId === "polygon") {
    baseUrl = isMainnet ? "https://polygon.blockscout.com" : "";
  }
  if (!baseUrl) return [];

  try {
    const res = await fetch(
      `${baseUrl}/api/v2/addresses/${encodeURIComponent(address)}/transactions`,
      { cache: "no-store", signal: AbortSignal.timeout(6000) }
    );
    if (!res.ok) return [];
    const data = (await res.json()) as {
      items?: Array<{ hash?: string; to?: { hash?: string } }>;
    };
    return (data.items ?? [])
      .map((t) => t.hash)
      .filter((h): h is string => Boolean(h && h.startsWith("0x")))
      .slice(0, 8);
  } catch {
    return [];
  }
}

/**
 * Self-Healing On-Chain Deposit Verifier:
 * Queries the authoritative EVM RPC directly with viem to verify tx finality,
 * recipient address ownership, and native/ERC-20 transfer amounts before crediting Neon.
 */
export async function POST(req: NextRequest) {
  try {
    if (!isDatabaseConfigured()) {
      return NextResponse.json({ error: "DATABASE_URL is not configured." }, { status: 503 });
    }

    const session = await getServerSession();
    if (!session) {
      return NextResponse.json({ error: "Sign in with Google required." }, { status: 401 });
    }

    const body = (await req.json()) as {
      networkId?: string;
      txHash?: string;
    };

    const networkId = (body.networkId || "erc20").toLowerCase();
    const snapshot = await getUserSnapshotByUid(session.uid);
    if (!snapshot.user) {
      return NextResponse.json({ error: "Account not found." }, { status: 404 });
    }

    const userEvm = snapshot.user.depositAddresses.evm.toLowerCase();
    const runtime = getEvmRuntimeConfig(networkId);
    const client = createPublicClient({
      chain: runtime.chain,
      transport: http(runtime.rpcUrl),
    });

    const candidateHashes = body.txHash?.trim()
      ? [body.txHash.trim()]
      : await discoverRecentTxHashes(userEvm, networkId);

    if (candidateHashes.length === 0) {
      return NextResponse.json({
        creditedCount: 0,
        message: "No inbound transactions found yet. Paste a specific Tx Hash (0x...) to verify directly.",
      });
    }

    const currentBlock = await client.getBlockNumber();
    const livePrices = await fetchServerLivePrices([
      { symbol: runtime.nativeSymbol },
      ...Object.keys(runtime.tokenContracts).map((s) => ({ symbol: s })),
    ]);

    let creditedCount = 0;
    const details: Array<{ txHash: string; credited: boolean; symbol?: string; amount?: number; reason?: string }> = [];

    for (const rawHash of candidateHashes) {
      if (!/^0x[a-fA-F0-9]{64}$/.test(rawHash)) continue;
      const hash = rawHash as `0x${string}`;

      try {
        const [tx, receipt] = await Promise.all([
          client.getTransaction({ hash }),
          client.getTransactionReceipt({ hash }),
        ]);

        if (receipt.status !== "success") {
          details.push({ txHash: hash, credited: false, reason: "Transaction reverted on-chain." });
          continue;
        }

        const confirmations = Number(currentBlock - receipt.blockNumber) + 1;
        if (confirmations < 1) {
          details.push({ txHash: hash, credited: false, reason: "Waiting for block confirmation." });
          continue;
        }

        // 1. Check Native ETH / BNB / POL transfer to user's deposit address
        if (tx.to && tx.to.toLowerCase() === userEvm && tx.value > 0n) {
          const amount = Number(formatEther(tx.value));
          const unitPrice = livePrices[runtime.nativeSymbol] ?? 0;
          const usdValue = Number((amount * unitPrice).toFixed(4));
          const res = await recordVerifiedDeposit({
            txHash: hash,
            networkId,
            depositAddress: snapshot.user.depositAddresses.evm,
            fromAddress: tx.from,
            symbol: runtime.nativeSymbol,
            amount,
            usdValue,
            confirmations,
          });
          if (res.credited) creditedCount++;
          details.push({
            txHash: hash,
            credited: res.credited,
            symbol: runtime.nativeSymbol,
            amount,
            reason: res.reason,
          });
          continue;
        }

        // 2. Check ERC-20 / BEP-20 Transfer logs to user's deposit address
        for (const [sym, cfg] of Object.entries(runtime.tokenContracts)) {
          const matchingLogs = receipt.logs.filter(
            (l) => l.address.toLowerCase() === cfg.address.toLowerCase()
          );
          for (const log of matchingLogs) {
            try {
              const decoded = decodeEventLog({
                abi: TRANSFER_EVENT_ABI,
                data: log.data,
                topics: log.topics,
              });
              if (decoded.args.to.toLowerCase() === userEvm && decoded.args.value > 0n) {
                const amount = Number(formatUnits(decoded.args.value, cfg.decimals));
                const unitPrice = livePrices[sym] ?? (sym === "USDT" || sym === "USDC" ? 1 : 0);
                const usdValue = Number((amount * unitPrice).toFixed(4));
                const res = await recordVerifiedDeposit({
                  txHash: hash,
                  networkId,
                  depositAddress: snapshot.user.depositAddresses.evm,
                  fromAddress: decoded.args.from,
                  symbol: sym,
                  amount,
                  usdValue,
                  confirmations,
                });
                if (res.credited) creditedCount++;
                details.push({
                  txHash: hash,
                  credited: res.credited,
                  symbol: sym,
                  amount,
                  reason: res.reason,
                });
              }
            } catch {
              // Not a standard Transfer log
            }
          }
        }
      } catch {
        details.push({ txHash: hash, credited: false, reason: "Transaction not indexed on RPC yet." });
      }
    }

    const updated = await getUserSnapshotByUid(session.uid);
    return NextResponse.json({
      creditedCount,
      balances: updated.balances,
      details,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to verify deposit." },
      { status: 500 }
    );
  }
}
