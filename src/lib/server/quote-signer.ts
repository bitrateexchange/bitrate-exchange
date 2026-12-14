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

function getQuoteSecret(): string {
  return (
    process.env.SESSION_SECRET?.trim() ||
    process.env.EXCHANGE_MASTER_SECRET?.trim() ||
    "bitrate-dev-quote-secret-rotate"
  );
}

export function signSwapQuote(payload: SignedQuotePayload): string {
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = crypto
    .createHmac("sha256", getQuoteSecret())
    .update(`quote:${encoded}`)
    .digest("base64url");
  return `${encoded}.${sig}`;
}

export function verifySignedSwapQuote(token: string): SignedQuotePayload | null {
  if (!token || !token.includes(".")) return null;
  const [encoded, sig] = token.split(".");
  if (!encoded || !sig) return null;

  const expected = crypto
    .createHmac("sha256", getQuoteSecret())
    .update(`quote:${encoded}`)
    .digest("base64url");

  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as SignedQuotePayload;
    if (!parsed.quoteId || !parsed.expiresAt || parsed.expiresAt < Date.now()) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}
