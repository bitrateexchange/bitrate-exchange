import crypto from "crypto";
import { hex as scureHex, base58 as scureBase58 } from "@scure/base";
import * as btc from "@scure/btc-signer";
import {
  createAssociatedTokenAccountIdempotentInstruction,
  createTransferCheckedInstruction,
  getAssociatedTokenAddressSync,
  TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
} from "@solana/spl-token";
import {
  Connection,
  LAMPORTS_PER_SOL,
  PublicKey,
  SystemProgram,
  Transaction,
  VersionedTransaction,
} from "@solana/web3.js";
import { Turnkey, defaultBitcoinMainnetP2WPKHAccountAtIndex } from "@turnkey/sdk-server";
import { encode as xrplEncode, encodeForSigning as xrplEncodeForSigning } from "ripple-binary-codec";
import { encodeAbiParameters } from "viem";
import { getChainMode, isTurnkeyConfigured } from "./turnkey";

const SOL_RPC_URL =
  process.env.SOLANA_RPC_URL?.trim() || "https://api.mainnet-beta.solana.com";
const SOL_DEVNET_RPC_URL = "https://api.devnet.solana.com";
const TRONGRID_URL = process.env.TRONGRID_URL?.trim() || "https://api.trongrid.io";
const XRPL_RPC_URL = process.env.XRPL_RPC_URL?.trim() || "https://xrplcluster.com";
const MEMPOOL_API = "https://mempool.space/api";

const TRON_USDT_CONTRACT = "TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t";

export const STATIC_SOLANA_SPL_MINTS: Record<string, { mint: string; decimals: number }> = {
  USDT: { mint: "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB", decimals: 6 },
  USDC: { mint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", decimals: 6 },
  FDUSD: { mint: "9zNQRsGLjNKwCUU5Gq5LR8beUCPzQMVMqKAi3SSZh54u", decimals: 6 },
  BONK: { mint: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263", decimals: 5 },
  WIF: { mint: "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm", decimals: 6 },
  JUP: { mint: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN", decimals: 6 },
  RAY: { mint: "4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R", decimals: 6 },
  TRUMP: { mint: "6p6xgHyF7AeE6TZkSmFsko444wqoP15icUSqi2jfGiPN", decimals: 6 },
  PENGU: { mint: "2zMMhcVQEXDtdE6vsFS7S7D5oUodfJHE8vd1gnBouauv", decimals: 6 },
  ONDO: { mint: "A3eME5CetyZPBoWbRUwY3tSe25S6tb18ba9ZPbWk9eFJ", decimals: 9 },
};

const CANONICAL_SOL_SYMBOL_BY_MINT: Record<string, { symbol: string; decimals: number }> = {};
for (const [sym, info] of Object.entries(STATIC_SOLANA_SPL_MINTS)) {
  CANONICAL_SOL_SYMBOL_BY_MINT[info.mint] = { symbol: sym, decimals: info.decimals };
}

function getTurnkeyClient() {
  const organizationId = process.env.TURNKEY_ORGANIZATION_ID!.trim();
  const tk = new Turnkey({
    apiBaseUrl: "https://api.turnkey.com",
    defaultOrganizationId: organizationId,
    apiPublicKey: process.env.TURNKEY_API_PUBLIC_KEY!.trim(),
    apiPrivateKey: process.env.TURNKEY_API_PRIVATE_KEY!.trim(),
  });
  return { organizationId, client: tk.apiClient() };
}

export interface NonEvmHotVaults {
  sol?: string;
  tron?: string;
  xrp?: string;
  xrpPubKey?: string;
  btc?: string;
}

declare global {
  var __bitrateHotNonEvmCache: NonEvmHotVaults | undefined;
}

export async function getNonEvmHotVaultAddresses(): Promise<NonEvmHotVaults> {
  if (globalThis.__bitrateHotNonEvmCache) return globalThis.__bitrateHotNonEvmCache;
  if (!isTurnkeyConfigured()) return {};

  const { organizationId, client } = getTurnkeyClient();
  const walletId = process.env.TURNKEY_MASTER_WALLET_ID!.trim();
  const isMainnet = getChainMode() === "mainnet";

  const acctsRes = await client.getWalletAccounts({
    organizationId,
    walletId,
    paginationOptions: { limit: "100" },
  });
  const accts = acctsRes.accounts ?? [];

  const solAcct = accts.find(
    (a) => a.addressFormat === "ADDRESS_FORMAT_SOLANA" && a.path === "m/44'/501'/0'/0'"
  );
  const tronAcct = accts.find(
    (a) => a.addressFormat === "ADDRESS_FORMAT_TRON" && a.path === "m/44'/195'/0'"
  );
  const xrpAcct = accts.find(
    (a) => a.addressFormat === "ADDRESS_FORMAT_XRP" && a.path === "m/44'/144'/0'/0'/0'"
  );
  let btcAcct = accts.find(
    (a) =>
      a.addressFormat ===
        (isMainnet
          ? "ADDRESS_FORMAT_BITCOIN_MAINNET_P2WPKH"
          : "ADDRESS_FORMAT_BITCOIN_TESTNET_P2WPKH") &&
      a.path === (isMainnet ? "m/84'/0'/0'/0/0" : "m/84'/1'/0'/0/0")
  );

  if (isMainnet && !btcAcct) {
    try {
      const created = await client.createWalletAccounts({
        organizationId,
        walletId,
        accounts: [defaultBitcoinMainnetP2WPKHAccountAtIndex(0)],
      });
      if (created.addresses?.[0]) {
        btcAcct = { address: created.addresses[0] } as (typeof accts)[number];
      }
    } catch {
      // Fall through cleanly if already exists
    }
  }

  const out: NonEvmHotVaults = {
    sol: process.env.TURNKEY_HOT_SOL_ADDRESS?.trim() || solAcct?.address,
    tron: process.env.TURNKEY_HOT_TRON_ADDRESS?.trim() || tronAcct?.address,
    xrp: process.env.TURNKEY_HOT_XRP_ADDRESS?.trim() || xrpAcct?.address,
    xrpPubKey: xrpAcct?.publicKey,
    btc: process.env.TURNKEY_HOT_BTC_ADDRESS?.trim() || btcAcct?.address,
  };
  globalThis.__bitrateHotNonEvmCache = out;
  return out;
}

/* ============================================================================
 * 1. SOLANA (SOL + SPL TOKENS + JUPITER SWAP + DEPOSIT DISCOVERY)
 * ========================================================================== */

function getSolConnection(): Connection {
  return new Connection(
    getChainMode() === "mainnet" ? SOL_RPC_URL : SOL_DEVNET_RPC_URL,
    "confirmed"
  );
}

export async function resolveSolanaTokenMint(
  symbol: string
): Promise<{ mint: string; decimals: number } | null> {
  const sym = symbol.toUpperCase();
  if (STATIC_SOLANA_SPL_MINTS[sym]) return STATIC_SOLANA_SPL_MINTS[sym];

  try {
    const res = await fetch(
      `https://api.dexscreener.com/latest/dex/search?q=${encodeURIComponent(sym)}`,
      { cache: "no-store", signal: AbortSignal.timeout(5000) }
    );
    if (!res.ok) return null;
    const data = (await res.json()) as {
      pairs?: Array<{
        chainId?: string;
        liquidity?: { usd?: number };
        baseToken?: { address?: string; symbol?: string };
      }>;
    };
    const hit = (data.pairs ?? [])
      .filter(
        (p) =>
          p.chainId === "solana" &&
          (p.liquidity?.usd ?? 0) >= 15_000 &&
          p.baseToken?.symbol?.trim().toUpperCase() === sym &&
          Boolean(p.baseToken?.address)
      )
      .sort((a, b) => (b.liquidity?.usd ?? 0) - (a.liquidity?.usd ?? 0))[0];
    if (!hit?.baseToken?.address) return null;

    const conn = getSolConnection();
    const info = await conn.getParsedAccountInfo(new PublicKey(hit.baseToken.address));
    const parsed = (info.value?.data as { parsed?: { info?: { decimals?: number } } })?.parsed?.info;
    const decimals = Number(parsed?.decimals ?? 6);
    return { mint: hit.baseToken.address, decimals };
  } catch {
    return null;
  }
}

export async function getSolanaTokenBalance(params: {
  address: string;
  symbol: string;
}): Promise<{ balance: number; decimals: number; isNative: boolean; mapped: boolean }> {
  const sym = params.symbol.toUpperCase();
  const conn = getSolConnection();
  const owner = new PublicKey(params.address);

  if (sym === "SOL") {
    const lamports = await conn.getBalance(owner);
    return { balance: lamports / LAMPORTS_PER_SOL, decimals: 9, isNative: true, mapped: true };
  }

  const mintInfo = await resolveSolanaTokenMint(sym);
  if (!mintInfo) {
    return { balance: 0, decimals: 6, isNative: false, mapped: false };
  }
  const accts = await conn.getParsedTokenAccountsByOwner(owner, {
    mint: new PublicKey(mintInfo.mint),
  });
  let total = 0;
  for (const a of accts.value) {
    const amt = a.account.data.parsed?.info?.tokenAmount?.uiAmount ?? 0;
    total += Number(amt);
  }
  return { balance: total, decimals: mintInfo.decimals, isNative: false, mapped: true };
}

export async function executeTurnkeySolanaTransfer(params: {
  fromAddress: string;
  toAddress: string;
  symbol: string;
  amount: number;
  sweepMaxNative?: boolean;
}): Promise<{ txHash: string; gasPaidNative: number }> {
  const { organizationId, client } = getTurnkeyClient();
  const conn = getSolConnection();
  const fromPub = new PublicKey(params.fromAddress);
  const toPub = new PublicKey(params.toAddress);
  const sym = params.symbol.toUpperCase();

  const { blockhash, lastValidBlockHeight } = await conn.getLatestBlockhash("confirmed");
  const tx = new Transaction({ recentBlockhash: blockhash, feePayer: fromPub });

  if (sym === "SOL") {
    let lamports = Math.floor(params.amount * LAMPORTS_PER_SOL);
    if (params.sweepMaxNative) {
      const bal = await conn.getBalance(fromPub);
      // Reserve 5,000 lamports standard fee + zero-rent check
      lamports = bal > 10_000 ? bal - 5_000 : 0;
      if (lamports <= 0) {
        throw new Error("SOL balance too small to cover sweep network fee.");
      }
    }
    tx.add(
      SystemProgram.transfer({
        fromPubkey: fromPub,
        toPubkey: toPub,
        lamports,
      })
    );
  } else {
    const mintInfo = await resolveSolanaTokenMint(sym);
    if (!mintInfo) throw new Error(`SPL mint not mapped for ${sym} on Solana.`);
    const mintPub = new PublicKey(mintInfo.mint);
    const mintAcctInfo = await conn.getAccountInfo(mintPub);
    const tokenProg =
      mintAcctInfo?.owner.equals(TOKEN_2022_PROGRAM_ID)
        ? TOKEN_2022_PROGRAM_ID
        : TOKEN_PROGRAM_ID;

    const srcAta = getAssociatedTokenAddressSync(mintPub, fromPub, false, tokenProg);
    const dstAta = getAssociatedTokenAddressSync(mintPub, toPub, true, tokenProg);
    const rawAmt = BigInt(Math.floor(params.amount * 10 ** mintInfo.decimals));
    if (rawAmt <= 0n) throw new Error("Transfer amount must be positive.");

    tx.add(
      createAssociatedTokenAccountIdempotentInstruction(fromPub, dstAta, toPub, mintPub, tokenProg),
      createTransferCheckedInstruction(
        srcAta,
        mintPub,
        dstAta,
        fromPub,
        rawAmt,
        mintInfo.decimals,
        [],
        tokenProg
      )
    );
  }

  const unsignedHex = Buffer.from(tx.serialize({ requireAllSignatures: false })).toString("hex");
  const signed = await client.signTransaction({
    organizationId,
    signWith: params.fromAddress,
    unsignedTransaction: unsignedHex,
    type: "TRANSACTION_TYPE_SOLANA",
  });
  const rawSigned = Buffer.from(signed.signedTransaction, "hex");
  const sig = await conn.sendRawTransaction(rawSigned, { skipPreflight: false });
  await conn.confirmTransaction({ signature: sig, blockhash, lastValidBlockHeight }, "confirmed");
  return { txHash: sig, gasPaidNative: 0.000005 };
}

export async function rebalanceSolanaWithJupiter(params: {
  targetSymbol: string;
  neededAmount: number;
  targetPriceUsd: number;
  hotAddress: string;
}): Promise<{ rebalanced: boolean; txHash?: string; reason?: string }> {
  if (getChainMode() !== "mainnet") {
    return { rebalanced: false, reason: "Jupiter swap runs in Mainnet mode only." };
  }
  const targetSym = params.targetSymbol.toUpperCase();
  const targetMint =
    targetSym === "SOL"
      ? "So11111111111111111111111111111111111111112"
      : (await resolveSolanaTokenMint(targetSym))?.mint;
  if (!targetMint) return { rebalanced: false, reason: `No SPL mint for ${targetSym}.` };

  const neededUsd = params.neededAmount * Math.max(0.01, params.targetPriceUsd) * 1.03;
  const sources: Array<{ sym: string; mint: string; dec: number }> = [
    { sym: "USDC", mint: STATIC_SOLANA_SPL_MINTS.USDC.mint, dec: 6 },
    { sym: "USDT", mint: STATIC_SOLANA_SPL_MINTS.USDT.mint, dec: 6 },
    { sym: "SOL", mint: "So11111111111111111111111111111111111111112", dec: 9 },
  ];

  for (const src of sources) {
    if (src.sym === targetSym) continue;
    const bal = await getSolanaTokenBalance({ address: params.hotAddress, symbol: src.sym });
    const srcUsdEst = src.sym === "SOL" ? bal.balance * 120 : bal.balance;
    if (srcUsdEst < neededUsd + (src.sym === "SOL" ? 2 : 0)) continue;

    const inAmt =
      src.sym === "SOL"
        ? Math.floor(((neededUsd / 120) * LAMPORTS_PER_SOL))
        : Math.floor(neededUsd * 10 ** src.dec);

    const qRes = await fetch(
      `https://lite-api.jup.ag/swap/v1/quote?inputMint=${src.mint}&outputMint=${targetMint}&amount=${inAmt}&slippageBps=100`,
      { signal: AbortSignal.timeout(6000) }
    );
    if (!qRes.ok) continue;
    const quoteResponse = await qRes.json();

    const sRes = await fetch("https://lite-api.jup.ag/swap/v1/swap", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        quoteResponse,
        userPublicKey: params.hotAddress,
        wrapAndUnwrapSol: true,
      }),
      signal: AbortSignal.timeout(7000),
    });
    if (!sRes.ok) continue;
    const { swapTransaction } = (await sRes.json()) as { swapTransaction?: string };
    if (!swapTransaction) continue;

    const unsignedHex = Buffer.from(
      VersionedTransaction.deserialize(Buffer.from(swapTransaction, "base64")).serialize()
    ).toString("hex");

    const { organizationId, client } = getTurnkeyClient();
    const signed = await client.signTransaction({
      organizationId,
      signWith: params.hotAddress,
      unsignedTransaction: unsignedHex,
      type: "TRANSACTION_TYPE_SOLANA",
    });

    const conn = getSolConnection();
    const sig = await conn.sendRawTransaction(Buffer.from(signed.signedTransaction, "hex"), {
      skipPreflight: false,
    });
    await conn.confirmTransaction(sig, "confirmed");
    return { rebalanced: true, txHash: sig };
  }

  return { rebalanced: false, reason: "Insufficient SOL/USDC/USDT on Solana Hot MPC for Jupiter swap." };
}

export interface DiscoveredInboundDeposit {
  txHash: string;
  symbol: string;
  amount: number;
  fromAddress?: string;
  confirmations: number;
}

export async function discoverSolanaDeposits(solAddress: string): Promise<DiscoveredInboundDeposit[]> {
  const conn = getSolConnection();
  const owner = new PublicKey(solAddress);
  const sigs = await conn.getSignaturesForAddress(owner, { limit: 10 });
  if (sigs.length === 0) return [];

  const parsedTxs = await conn.getParsedTransactions(
    sigs.filter((s) => !s.err).map((s) => s.signature),
    { maxSupportedTransactionVersion: 0 }
  );

  const deposits: DiscoveredInboundDeposit[] = [];
  for (let i = 0; i < parsedTxs.length; i++) {
    const ptx = parsedTxs[i];
    const sigInfo = sigs.filter((s) => !s.err)[i];
    if (!ptx?.meta || !sigInfo) continue;

    const keys = ptx.transaction.message.accountKeys.map((k) => k.pubkey.toBase58());
    const idx = keys.indexOf(solAddress);
    if (idx >= 0) {
      const pre = ptx.meta.preBalances[idx] ?? 0;
      const post = ptx.meta.postBalances[idx] ?? 0;
      const deltaSol = (post - pre) / LAMPORTS_PER_SOL;
      if (deltaSol > 0.0005) {
        deposits.push({
          txHash: sigInfo.signature,
          symbol: "SOL",
          amount: Number(deltaSol.toFixed(8)),
          fromAddress: keys[0] !== solAddress ? keys[0] : undefined,
          confirmations: 10,
        });
      }
    }

    const preMap = new Map<string, number>();
    for (const tb of ptx.meta.preTokenBalances ?? []) {
      if (tb.owner === solAddress && tb.mint) {
        preMap.set(tb.mint, Number(tb.uiTokenAmount?.uiAmount ?? 0));
      }
    }
    for (const tb of ptx.meta.postTokenBalances ?? []) {
      if (tb.owner !== solAddress || !tb.mint) continue;
      const postAmt = Number(tb.uiTokenAmount?.uiAmount ?? 0);
      const preAmt = preMap.get(tb.mint) ?? 0;
      const delta = postAmt - preAmt;
      if (delta <= 0) continue;

      let sym: string | undefined = CANONICAL_SOL_SYMBOL_BY_MINT[tb.mint]?.symbol;
      if (!sym) {
        try {
          const dRes = await fetch(
            `https://api.dexscreener.com/latest/dex/tokens/${tb.mint}`,
            { signal: AbortSignal.timeout(4000) }
          );
          if (dRes.ok) {
            const dj = (await dRes.json()) as {
              pairs?: Array<{ baseToken?: { symbol?: string } }>;
            };
            sym = dj.pairs?.[0]?.baseToken?.symbol?.trim().toUpperCase();
          }
        } catch {
          // Ignore unindexed mint
        }
      }
      if (sym) {
        deposits.push({
          txHash: sigInfo.signature,
          symbol: sym,
          amount: Number(delta.toFixed(8)),
          fromAddress: keys[0] !== solAddress ? keys[0] : undefined,
          confirmations: 10,
        });
      }
    }
  }
  return deposits;
}

/* ============================================================================
 * 2. TRON (TRX + TRC-20 USDT)
 * ========================================================================== */

function tronBase58ToHex41(addr: string): string {
  const bytes = scureBase58.decode(addr);
  return scureHex.encode(bytes.slice(0, 21));
}

function tronBase58ToEvmAddress(addr: string): `0x${string}` {
  const bytes = scureBase58.decode(addr);
  return `0x${scureHex.encode(bytes.slice(1, 21))}` as `0x${string}`;
}

export async function getTronTokenBalance(params: {
  address: string;
  symbol: string;
}): Promise<{ balance: number; isNative: boolean }> {
  const sym = params.symbol.toUpperCase();
  const res = await fetch(`${TRONGRID_URL}/v1/accounts/${params.address}`, {
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) return { balance: 0, isNative: sym === "TRX" };
  const json = (await res.json()) as {
    data?: Array<{
      balance?: number;
      trc20?: Array<Record<string, string>>;
    }>;
  };
  const acct = json.data?.[0];
  if (!acct) return { balance: 0, isNative: sym === "TRX" };
  if (sym === "TRX") {
    return { balance: Number(acct.balance ?? 0) / 1e6, isNative: true };
  }
  if (sym === "USDT") {
    for (const entry of acct.trc20 ?? []) {
      if (entry[TRON_USDT_CONTRACT]) {
        return { balance: Number(entry[TRON_USDT_CONTRACT]) / 1e6, isNative: false };
      }
    }
  }
  return { balance: 0, isNative: false };
}

export async function executeTurnkeyTronTransfer(params: {
  fromAddress: string;
  toAddress: string;
  symbol: string;
  amount: number;
  sweepMaxNative?: boolean;
}): Promise<{ txHash: string; gasPaidNative: number }> {
  const sym = params.symbol.toUpperCase();
  let rawTx: { txID: string; raw_data: unknown; raw_data_hex: string; Error?: string };

  if (sym === "TRX") {
    let sun = Math.floor(params.amount * 1e6);
    if (params.sweepMaxNative) {
      const bal = await getTronTokenBalance({ address: params.fromAddress, symbol: "TRX" });
      sun = Math.floor(Math.max(0, bal.balance - 1.2) * 1e6);
      if (sun <= 0) throw new Error("TRX balance too low to cover sweep bandwidth.");
    }
    const res = await fetch(`${TRONGRID_URL}/wallet/createtransaction`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        owner_address: params.fromAddress,
        to_address: params.toAddress,
        amount: sun,
        visible: true,
      }),
    });
    rawTx = await res.json();
  } else if (sym === "USDT") {
    const amountRaw = BigInt(Math.floor(params.amount * 1e6));
    const parameter = encodeAbiParameters(
      [{ type: "address" }, { type: "uint256" }],
      [tronBase58ToEvmAddress(params.toAddress), amountRaw]
    ).slice(2);
    const res = await fetch(`${TRONGRID_URL}/wallet/triggersmartcontract`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        owner_address: tronBase58ToHex41(params.fromAddress),
        contract_address: tronBase58ToHex41(TRON_USDT_CONTRACT),
        function_selector: "transfer(address,uint256)",
        parameter,
        fee_limit: 50_000_000,
        call_value: 0,
      }),
    });
    const out = (await res.json()) as { transaction?: typeof rawTx; result?: { message?: string } };
    if (!out.transaction?.txID) {
      throw new Error(out.result?.message || "Failed to build TRON TRC-20 transaction.");
    }
    rawTx = out.transaction;
  } else {
    throw new Error(`TRON network currently supports TRX and USDT only (requested ${sym}).`);
  }

  if (!rawTx?.txID || !rawTx.raw_data_hex) {
    throw new Error(rawTx?.Error || "TronGrid failed to construct transaction.");
  }

  const { organizationId, client } = getTurnkeyClient();
  const sig = await client.signRawPayload({
    organizationId,
    signWith: params.fromAddress,
    payload: rawTx.txID,
    encoding: "PAYLOAD_ENCODING_HEXADECIMAL",
    hashFunction: "HASH_FUNCTION_NO_OP",
  });
  const sigHex = `${sig.r.padStart(64, "0")}${sig.s.padStart(64, "0")}${sig.v.padStart(2, "0")}`;

  const bRes = await fetch(`${TRONGRID_URL}/wallet/broadcasttransaction`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...rawTx, signature: [sigHex] }),
  });
  const bJson = (await bRes.json()) as { result?: boolean; txid?: string; message?: string };
  if (!bJson.result) {
    throw new Error(
      bJson.message ? Buffer.from(bJson.message, "hex").toString("utf8") || bJson.message : "TRON broadcast failed."
    );
  }
  return { txHash: bJson.txid || rawTx.txID, gasPaidNative: sym === "USDT" ? 15 : 1.1 };
}

export async function discoverTronDeposits(tronAddress: string): Promise<DiscoveredInboundDeposit[]> {
  const out: DiscoveredInboundDeposit[] = [];

  try {
    const trcRes = await fetch(
      `${TRONGRID_URL}/v1/accounts/${tronAddress}/transactions/trc20?only_confirmed=true&limit=10`,
      { signal: AbortSignal.timeout(5000) }
    );
    if (trcRes.ok) {
      const tj = (await trcRes.json()) as {
        data?: Array<{
          transaction_id: string;
          from: string;
          to: string;
          value: string;
          token_info?: { symbol?: string; decimals?: number; address?: string };
        }>;
      };
      for (const item of tj.data ?? []) {
        if (item.to !== tronAddress) continue;
        const dec = Number(item.token_info?.decimals ?? 6);
        const sym = (item.token_info?.symbol || "").toUpperCase();
        if (!sym) continue;
        const amt = Number(item.value) / 10 ** dec;
        if (amt > 0) {
          out.push({
            txHash: item.transaction_id,
            symbol: sym === "USDT" || item.token_info?.address === TRON_USDT_CONTRACT ? "USDT" : sym,
            amount: Number(amt.toFixed(8)),
            fromAddress: item.from,
            confirmations: 19,
          });
        }
      }
    }
  } catch {
    // Ignore TRC20 poll timeout
  }

  try {
    const trxRes = await fetch(
      `${TRONGRID_URL}/v1/accounts/${tronAddress}/transactions?only_confirmed=true&only_to=true&limit=10`,
      { signal: AbortSignal.timeout(5000) }
    );
    if (trxRes.ok) {
      const tj = (await trxRes.json()) as {
        data?: Array<{
          txID: string;
          raw_data?: {
            contract?: Array<{
              type?: string;
              parameter?: { value?: { amount?: number; owner_address?: string; to_address?: string } };
            }>;
          };
        }>;
      };
      const targetHex = tronBase58ToHex41(tronAddress).toLowerCase();
      for (const item of tj.data ?? []) {
        const c = item.raw_data?.contract?.[0];
        if (c?.type === "TransferContract") {
          const val = c.parameter?.value;
          if (val?.to_address?.toLowerCase() === targetHex && (val.amount ?? 0) > 0) {
            out.push({
              txHash: item.txID,
              symbol: "TRX",
              amount: Number((val.amount! / 1e6).toFixed(6)),
              confirmations: 19,
            });
          }
        }
      }
    }
  } catch {
    // Ignore TRX poll timeout
  }

  return out;
}

/* ============================================================================
 * 3. BITCOIN (P2WPKH bc1q... VIA MEMPOOL + TURNKEY PSBT)
 * ========================================================================== */

export async function getBtcBalance(address: string): Promise<number> {
  const res = await fetch(`${MEMPOOL_API}/address/${address}/utxo`, {
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) return 0;
  const utxos = (await res.json()) as Array<{ value: number }>;
  const sats = utxos.reduce((a, u) => a + Number(u.value || 0), 0);
  return sats / 1e8;
}

export async function executeTurnkeyBtcTransfer(params: {
  fromAddress: string;
  toAddress: string;
  amount: number;
  sweepAll?: boolean;
}): Promise<{ txHash: string; gasPaidNative: number }> {
  if (getChainMode() !== "mainnet") {
    throw new Error("Bitcoin Mainnet payout runs in mainnet mode only.");
  }
  const [utxoRes, feeRes] = await Promise.all([
    fetch(`${MEMPOOL_API}/address/${params.fromAddress}/utxo`, { signal: AbortSignal.timeout(6000) }),
    fetch(`${MEMPOOL_API}/fees/recommended`, { signal: AbortSignal.timeout(5000) }),
  ]);
  if (!utxoRes.ok) throw new Error("Failed to fetch Bitcoin UTXOs.");
  const utxos = (await utxoRes.json()) as Array<{
    txid: string;
    vout: number;
    value: number;
    status?: { confirmed?: boolean };
  }>;
  if (utxos.length === 0) throw new Error("Bitcoin wallet holds 0 UTXOs.");
  const feeJson = feeRes.ok
    ? ((await feeRes.json()) as { halfHourFee?: number })
    : { halfHourFee: 10 };
  const satPerVbyte = BigInt(Math.max(2, Math.min(80, Math.round(feeJson.halfHourFee || 10))));

  const fromScript = btc.OutScript.encode(btc.Address(btc.NETWORK).decode(params.fromAddress));
  const tx = new btc.Transaction();
  const targetSats = BigInt(Math.floor(params.amount * 1e8));
  let totalIn = 0n;
  let inputCount = 0n;

  for (const u of utxos) {
    const rawRes = await fetch(`${MEMPOOL_API}/tx/${u.txid}/hex`, {
      signal: AbortSignal.timeout(5000),
    });
    if (!rawRes.ok) continue;
    const rawHex = (await rawRes.text()).trim();
    tx.addInput({
      txid: u.txid,
      index: u.vout,
      witnessUtxo: { script: fromScript, amount: BigInt(u.value) },
      nonWitnessUtxo: scureHex.decode(rawHex),
    });
    totalIn += BigInt(u.value);
    inputCount++;
    const estFee = (11n + inputCount * 68n + 2n * 31n) * satPerVbyte;
    if (!params.sweepAll && totalIn >= targetSats + estFee + 1000n) break;
  }

  const outputCount = params.sweepAll ? 1n : 2n;
  const estFeeSats = (11n + inputCount * 68n + outputCount * 31n) * satPerVbyte;
  if (params.sweepAll) {
    const sendSats = totalIn - estFeeSats;
    if (sendSats < 546n) throw new Error("Bitcoin deposit too small to cover miner fee.");
    tx.addOutputAddress(params.toAddress, sendSats, btc.NETWORK);
  } else {
    if (totalIn < targetSats + estFeeSats) {
      throw new Error("Insufficient confirmed BTC UTXOs.");
    }
    tx.addOutputAddress(params.toAddress, targetSats, btc.NETWORK);
    const changeSats = totalIn - targetSats - estFeeSats;
    if (changeSats >= 546n) {
      tx.addOutputAddress(params.fromAddress, changeSats, btc.NETWORK);
    }
  }

  const { organizationId, client } = getTurnkeyClient();
  const psbtHex = scureHex.encode(tx.toPSBT(0));
  const signed = await client.signTransaction({
    organizationId,
    signWith: params.fromAddress,
    unsignedTransaction: psbtHex,
    type: "TRANSACTION_TYPE_BITCOIN",
  });
  const finalized = btc.Transaction.fromPSBT(scureHex.decode(signed.signedTransaction));
  finalized.finalize();

  const bRes = await fetch(`${MEMPOOL_API}/tx`, {
    method: "POST",
    headers: { "Content-Type": "text/plain" },
    body: finalized.hex,
  });
  const bText = await bRes.text();
  if (!bRes.ok) throw new Error(`Bitcoin broadcast rejected: ${bText}`);
  return { txHash: bText.trim(), gasPaidNative: Number(estFeeSats) / 1e8 };
}

export async function discoverBtcDeposits(btcAddress: string): Promise<DiscoveredInboundDeposit[]> {
  if (getChainMode() !== "mainnet") return [];
  try {
    const res = await fetch(`${MEMPOOL_API}/address/${btcAddress}/txs`, {
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return [];
    const txs = (await res.json()) as Array<{
      txid: string;
      status?: { confirmed?: boolean };
      vout?: Array<{ scriptpubkey_address?: string; value?: number }>;
    }>;
    const out: DiscoveredInboundDeposit[] = [];
    for (const tx of txs.slice(0, 10)) {
      if (!tx.status?.confirmed) continue;
      let sats = 0;
      for (const v of tx.vout ?? []) {
        if (v.scriptpubkey_address === btcAddress) sats += Number(v.value || 0);
      }
      if (sats > 546) {
        out.push({
          txHash: tx.txid,
          symbol: "BTC",
          amount: Number((sats / 1e8).toFixed(8)),
          confirmations: 2,
        });
      }
    }
    return out;
  } catch {
    return [];
  }
}

/* ============================================================================
 * 4. XRP LEDGER (XRPL RPC + TURNKEY SIGNRAW)
 * ========================================================================== */

function encodeDerEcdsa(rHex: string, sHex: string): string {
  const normalize = (hexStr: string): number[] => {
    const bytes = Array.from(Buffer.from(hexStr.padStart(64, "0"), "hex"));
    let start = 0;
    while (start < bytes.length - 1 && bytes[start] === 0 && (bytes[start + 1] & 0x80) === 0) {
      start++;
    }
    const trimmed = bytes.slice(start);
    return (trimmed[0] & 0x80) !== 0 ? [0x00, ...trimmed] : trimmed;
  };
  const r = normalize(rHex);
  const s = normalize(sHex);
  const seq = [0x02, r.length, ...r, 0x02, s.length, ...s];
  return Buffer.from([0x30, seq.length, ...seq]).toString("hex").toUpperCase();
}

async function xrplRpc<T>(method: string, params: Record<string, unknown>): Promise<T> {
  const res = await fetch(XRPL_RPC_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ method, params: [params] }),
    signal: AbortSignal.timeout(6000),
  });
  const json = (await res.json()) as { result: T & { error_message?: string } };
  return json.result;
}

export async function getXrpSpendableBalance(address: string): Promise<number> {
  try {
    const info = await xrplRpc<{ account_data?: { Balance?: string } }>("account_info", {
      account: address,
      ledger_index: "validated",
    });
    const drops = Number(info.account_data?.Balance ?? 0);
    // Account for 1 XRP base ledger reserve
    return Math.max(0, drops / 1e6 - 1.05);
  } catch {
    return 0;
  }
}

export async function executeTurnkeyXrpTransfer(params: {
  fromAddress: string;
  toAddress: string;
  amount: number;
  destinationTag?: number;
}): Promise<{ txHash: string; gasPaidNative: number }> {
  const vaults = await getNonEvmHotVaultAddresses();
  const signingPubKey = vaults.xrpPubKey;
  if (!signingPubKey) {
    throw new Error("XRP Hot Vault compressed public key unavailable.");
  }

  const [acctInfo, ledgerInfo] = await Promise.all([
    xrplRpc<{ account_data?: { Sequence?: number }; error?: string }>("account_info", {
      account: params.fromAddress,
      ledger_index: "current",
    }),
    xrplRpc<{ ledger_current_index?: number }>("ledger_current", {}),
  ]);
  if (!acctInfo.account_data?.Sequence) {
    throw new Error("XRP Hot Vault is not activated yet (needs >= 1 XRP base reserve).");
  }

  const feeDrops = 15;
  const txJson: Record<string, unknown> = {
    TransactionType: "Payment",
    Account: params.fromAddress,
    Destination: params.toAddress,
    Amount: String(Math.floor(params.amount * 1e6)),
    Fee: String(feeDrops),
    Sequence: acctInfo.account_data.Sequence,
    LastLedgerSequence: (ledgerInfo.ledger_current_index ?? 90_000_000) + 12,
    SigningPubKey: signingPubKey.toUpperCase(),
  };
  if (params.destinationTag !== undefined) {
    txJson.DestinationTag = params.destinationTag;
  }

  const signingHex = xrplEncodeForSigning(txJson);
  const sha512Half = crypto
    .createHash("sha512")
    .update(Buffer.from(signingHex, "hex"))
    .digest()
    .subarray(0, 32)
    .toString("hex");

  const { organizationId, client } = getTurnkeyClient();
  const sig = await client.signRawPayload({
    organizationId,
    signWith: params.fromAddress,
    payload: sha512Half,
    encoding: "PAYLOAD_ENCODING_HEXADECIMAL",
    hashFunction: "HASH_FUNCTION_NO_OP",
  });

  txJson.TxnSignature = encodeDerEcdsa(sig.r, sig.s);
  const txBlob = xrplEncode(txJson);
  const submitted = await xrplRpc<{
    engine_result?: string;
    engine_result_message?: string;
    tx_json?: { hash?: string };
  }>("submit", { tx_blob: txBlob });

  if (!submitted.engine_result?.startsWith("tes") && submitted.engine_result !== "terQUEUED") {
    throw new Error(submitted.engine_result_message || `XRPL submit error: ${submitted.engine_result}`);
  }
  return { txHash: submitted.tx_json?.hash || `xrp_${Date.now()}`, gasPaidNative: feeDrops / 1e6 };
}

export async function discoverXrpDeposits(
  xrpAddress: string,
  expectedTag?: string
): Promise<DiscoveredInboundDeposit[]> {
  try {
    const isSharedOmnibus = Boolean(process.env.EXCHANGE_XRP_SHARED_ADDRESS?.trim());
    const res = await xrplRpc<{
      transactions?: Array<{
        validated?: boolean;
        tx?: {
          hash?: string;
          TransactionType?: string;
          Account?: string;
          Destination?: string;
          DestinationTag?: number;
        };
        meta?: { delivered_amount?: string | unknown; TransactionResult?: string };
      }>;
    }>("account_tx", { account: xrpAddress, limit: 15 });

    const out: DiscoveredInboundDeposit[] = [];
    for (const item of res.transactions ?? []) {
      if (!item.validated || item.meta?.TransactionResult !== "tesSUCCESS") continue;
      const t = item.tx;
      if (!t || t.TransactionType !== "Payment" || t.Destination !== xrpAddress) continue;
      if (isSharedOmnibus && expectedTag && String(t.DestinationTag ?? "") !== expectedTag) {
        continue;
      }
      if (!isSharedOmnibus && expectedTag && t.DestinationTag !== undefined && String(t.DestinationTag) !== expectedTag) {
        continue;
      }
      if (typeof item.meta?.delivered_amount !== "string") continue;
      const amtXrp = Number(item.meta.delivered_amount) / 1e6;
      if (amtXrp > 0 && t.hash) {
        out.push({
          txHash: t.hash,
          symbol: "XRP",
          amount: Number(amtXrp.toFixed(6)),
          fromAddress: t.Account,
          confirmations: 1,
        });
      }
    }
    return out;
  } catch {
    return [];
  }
}
