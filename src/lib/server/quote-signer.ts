import crypto from "crypto";

export interface SignedQuotePayload {
  quoteId: string;
  sellSymbol: string;
  buySymbol: string;
  sellAmount: number;
  netBuyAmount: number;
  priceUsd: number;
  bitrateFeeUsd: number;
  dexCostUsd: number;
  chainId: number;
  expiresAt: number;
}

export interface SignedWithdrawQuotePayload {
  quoteId: string;
  symbol: string;
  networkId: string;
  amount: number;
  priceUsd: number;
  gasUsd: number;
  routeFeeUsd: number;
  profitUsd: number;
  totalFeeUsd: number;
  feeToken: number;
  expiresAt: number;
}

function getQuoteSecret(): string {
  const secret = process.env.SESSION_SECRET?.trim() || process.env.EXCHANGE_MASTER_SECRET?.trim();
  if (secret) return secret;
  if (process.env.NODE_ENV === "production") {
    throw new Error("SESSION_SECRET must be configured in production.");
  }
  return "bitrate-dev-quote-secret-rotate";
}

function signHmacPayload(prefix: string, payload: unknown): string {
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = crypto
    .createHmac("sha256", getQuoteSecret())
    .update(`${prefix}:${encoded}`)
    .digest("base64url");
  return `${encoded}.${sig}`;
}

function verifyHmacPayload<T extends { quoteId?: string; expiresAt?: number }>(
  prefix: string,
  token: string
): T | null {
  if (!token || !token.includes(".")) return null;
  const [encoded, sig] = token.split(".");
  if (!encoded || !sig) return null;

  const expected = crypto
    .createHmac("sha256", getQuoteSecret())
    .update(`${prefix}:${encoded}`)
    .digest("base64url");

  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as T;
    if (!parsed.quoteId || !parsed.expiresAt || parsed.expiresAt < Date.now()) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function signSwapQuote(payload: SignedQuotePayload): string {
  return signHmacPayload("quote", payload);
}

export function verifySignedSwapQuote(token: string): SignedQuotePayload | null {
  return verifyHmacPayload<SignedQuotePayload>("quote", token);
}

export function signWithdrawQuote(payload: SignedWithdrawQuotePayload): string {
  return signHmacPayload("wdquote", payload);
}

export function verifySignedWithdrawQuote(token: string): SignedWithdrawQuotePayload | null {
  return verifyHmacPayload<SignedWithdrawQuotePayload>("wdquote", token);
}
