import { NextRequest, NextResponse } from "next/server";
import { createPublicClient, decodeEventLog, formatEther, formatUnits, http } from "viem";
import { getServerSession } from "@/lib/server/auth";
import { isDatabaseConfigured } from "@/lib/server/db";
import { resolveEvmTokenByAddress } from "@/lib/server/evm-tokens";
import { getUserSnapshotByUid, recordVerifiedDeposit } from "@/lib/server/ledger";
import {
  discoverBtcDeposits,
  discoverSolanaDeposits,
  discoverTronDeposits,
  discoverXrpDeposits,
} from "@/lib/server/non-evm";
import { fetchServerLivePrices } from "@/lib/server/prices";
import { checkRateLimit } from "@/lib/server/rate-limit";
import { getChainMode, getEvmRuntimeConfig } from "@/lib/server/turnkey";

const TRANSFER_TOPIC = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";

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

async function discoverRecentEvmTxHashes(address: string, networkId: string): Promise<string[]> {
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

  if (baseUrl) {
    try {
      const res = await fetch(
        `${baseUrl}/api/v2/addresses/${encodeURIComponent(address)}/transactions`,
        { cache: "no-store", signal: AbortSignal.timeout(6000) }
      );
      if (res.ok) {
        const data = (await res.json()) as {
          items?: Array<{ hash?: string }>;
        };
        const hashes = (data.items ?? [])
          .map((t) => t.hash)
          .filter((h): h is string => Boolean(h && h.startsWith("0x")))
          .slice(0, 8);
        if (hashes.length > 0) return hashes;
      }
    } catch {
      // Fall through to RPC log discovery
    }
  }

  // Fallback for BSC / any EVM chain: scan recent ERC-20 / BEP-20 Transfer logs directly via RPC
  try {
    const rt = getEvmRuntimeConfig(networkId);
    const client = createPublicClient({ chain: rt.chain, transport: http(rt.rpcUrl) });
    const latest = await client.getBlockNumber();
    const logs = await client.getLogs({
      event: TRANSFER_EVENT_ABI[0],
      args: { to: address as `0x${string}` },
      fromBlock: latest > 2500n ? latest - 2500n : 0n,
      toBlock: latest,
    });
    return Array.from(new Set(logs.map((l) => l.transactionHash).filter(Boolean))).slice(0, 8);
  } catch {
    return [];
  }
}

/**
 * Universal Multi-Chain On-Chain Deposit Verifier:
 * Supports ALL 5 EVM chains (native + any ERC-20/BEP-20 token via dynamic log resolution)
 * AND Non-EVM chains (Solana SOL + SPL, TRON TRX + TRC20, Bitcoin SegWit, XRP Ledger).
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

    const rl = await checkRateLimit({
      key: `verifydep:${session.uid}`,
      limit: 12,
      windowSeconds: 60,
    });
    if (!rl.allowed) {
      return NextResponse.json(
        { error: `Too many deposit verification checks. Retry in ${rl.retryAfterSeconds}s.` },
        { status: 429 }
      );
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

    // 1. Handle Non-EVM networks cleanly (Solana, TRON TRC20, Bitcoin, XRP Ledger)
    if (["sol", "trc20", "btc", "xrp"].includes(networkId)) {
      const targetAddr =
        networkId === "sol"
          ? snapshot.user.depositAddresses.sol
          : networkId === "trc20"
            ? snapshot.user.depositAddresses.tron
            : networkId === "btc"
              ? snapshot.user.depositAddresses.btc
              : snapshot.user.depositAddresses.xrp;

      const discovered =
        networkId === "sol"
          ? await discoverSolanaDeposits(targetAddr)
          : networkId === "trc20"
            ? await discoverTronDeposits(targetAddr)
            : networkId === "btc"
              ? await discoverBtcDeposits(targetAddr)
              : await discoverXrpDeposits(targetAddr, snapshot.user.depositAddresses.xrpTag);

      const filterHash = body.txHash?.trim();
      const filtered = filterHash
        ? discovered.filter((d) => d.txHash.toLowerCase() === filterHash.toLowerCase())
        : discovered;

      if (filtered.length === 0) {
        return NextResponse.json({
          creditedCount: 0,
          message: `No confirmed inbound ${networkId.toUpperCase()} deposits found yet.`,
          details: [],
        });
      }

      const livePrices = await fetchServerLivePrices(
        filtered.map((d) => ({ symbol: d.symbol }))
      );

      let creditedCount = 0;
      const details: Array<{
        txHash: string;
        credited: boolean;
        symbol?: string;
        amount?: number;
        reason?: string;
      }> = [];

      for (const dep of filtered) {
        const unitUsd =
          livePrices[dep.symbol] ?? (["USDT", "USDC", "FDUSD"].includes(dep.symbol) ? 1 : 0);
        const usdValue = Number((dep.amount * unitUsd).toFixed(4));
        const res = await recordVerifiedDeposit({
          txHash: dep.txHash,
          networkId,
          depositAddress: targetAddr,
          fromAddress: dep.fromAddress,
          symbol: dep.symbol,
          amount: dep.amount,
          usdValue,
          confirmations: dep.confirmations,
          xrpTag: networkId === "xrp" ? snapshot.user.depositAddresses.xrpTag : undefined,
        });
        if (res.credited) creditedCount++;
        details.push({
          txHash: dep.txHash,
          credited: res.credited,
          symbol: dep.symbol,
          amount: dep.amount,
          reason: res.reason,
        });
      }

      const updated = await getUserSnapshotByUid(session.uid);
      return NextResponse.json({
        creditedCount,
        balances: updated.balances,
        details,
      });
    }

    // 2. Handle all 5 EVM networks (ETH, BNB, Base, Arbitrum, Polygon) + ANY ERC-20 / BEP-20 token
    const userEvm = snapshot.user.depositAddresses.evm.toLowerCase();
    const runtime = getEvmRuntimeConfig(networkId);
    const client = createPublicClient({
      chain: runtime.chain,
      transport: http(runtime.rpcUrl),
    });

    const candidateHashes = body.txHash?.trim()
      ? [body.txHash.trim()]
      : await discoverRecentEvmTxHashes(userEvm, networkId);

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
    const details: Array<{
      txHash: string;
      credited: boolean;
      symbol?: string;
      amount?: number;
      reason?: string;
    }> = [];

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

        // Check Native ETH / BNB / POL transfer to user's deposit address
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

        // Dynamically decode ANY ERC-20 / BEP-20 Transfer log to user's deposit address
        for (const log of receipt.logs) {
          if (log.topics[0]?.toLowerCase() !== TRANSFER_TOPIC) continue;
          try {
            const decoded = decodeEventLog({
              abi: TRANSFER_EVENT_ABI,
              data: log.data,
              topics: log.topics,
            });
            if (decoded.args.to.toLowerCase() !== userEvm || decoded.args.value <= 0n) continue;

            const resolved = await resolveEvmTokenByAddress(networkId, log.address);
            if (!resolved) continue;

            const amount = Number(formatUnits(decoded.args.value, resolved.decimals));
            let unitPrice = livePrices[resolved.symbol];
            if (!unitPrice) {
              const extraPrices = await fetchServerLivePrices([{ symbol: resolved.symbol }]);
              unitPrice =
                extraPrices[resolved.symbol] ??
                (["USDT", "USDC", "DAI", "FDUSD"].includes(resolved.symbol) ? 1 : 0);
            }
            const usdValue = Number((amount * unitPrice).toFixed(4));
            const res = await recordVerifiedDeposit({
              txHash: hash,
              networkId,
              depositAddress: snapshot.user.depositAddresses.evm,
              fromAddress: decoded.args.from,
              symbol: resolved.symbol,
              amount,
              usdValue,
              confirmations,
            });
            if (res.credited) creditedCount++;
            details.push({
              txHash: hash,
              credited: res.credited,
              symbol: resolved.symbol,
              amount,
              reason: res.reason,
            });
          } catch {
            // Not a standard ERC-20 Transfer log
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
