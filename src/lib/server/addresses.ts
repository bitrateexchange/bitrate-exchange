import crypto from "crypto";
import type { DepositAddresses } from "@/lib/deposit-networks";

const BASE58_ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const BECH32_CHARSET = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";

function toBase58(bytes: Uint8Array): string {
  let num = BigInt("0x" + Buffer.from(bytes).toString("hex"));
  let out = "";
  while (num > 0n) {
    out = BASE58_ALPHABET[Number(num % 58n)] + out;
    num /= 58n;
  }
  for (const b of bytes) {
    if (b === 0) out = "1" + out;
    else break;
  }
  return out;
}

function base58Check(versionByte: number, payload: Buffer): string {
  const body = Buffer.concat([Buffer.from([versionByte]), payload]);
  const h1 = crypto.createHash("sha256").update(body).digest();
  const h2 = crypto.createHash("sha256").update(h1).digest();
  return toBase58(Buffer.concat([body, h2.subarray(0, 4)]));
}

function bech32Polymod(values: number[]): number {
  const GEN = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];
  let chk = 1;
  for (const v of values) {
    const b = chk >> 25;
    chk = ((chk & 0x1ffffff) << 5) ^ v;
    for (let i = 0; i < 5; i++) {
      if ((b >> i) & 1) chk ^= GEN[i];
    }
  }
  return chk;
}

function encodeSegwitBtcAddress(witnessProg: Buffer): string {
  const words: number[] = [0];
  let acc = 0;
  let bits = 0;
  for (const b of witnessProg) {
    acc = (acc << 8) | b;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      words.push((acc >> bits) & 31);
    }
  }
  if (bits > 0) words.push((acc << (5 - bits)) & 31);

  const hrpExpand = [3, 3, 0, 2, 3];
  const polymod = bech32Polymod([...hrpExpand, ...words, 0, 0, 0, 0, 0, 0]) ^ 1;
  const checksum = Array.from({ length: 6 }, (_, i) => (polymod >> (5 * (5 - i))) & 31);
  return "bc1" + [...words, ...checksum].map((w) => BECH32_CHARSET[w]).join("");
}

/**
 * Generates deterministic per-user deposit mailboxes (and shared-vault XRP + Destination Tag).
 * In production, pair derivation paths with Turnkey MPC / HD sub-wallets and sweep to 2-of-3 Safe Cold Storage.
 */
export function deriveDepositIdentity(emailRaw: string): {
  uid: string;
  depositAddresses: DepositAddresses;
} {
  const email = emailRaw.trim().toLowerCase();
  const secret = process.env.EXCHANGE_MASTER_SECRET || "bitrate-cex-dev-master-secret";
  const h = (tag: string) =>
    crypto.createHmac("sha256", secret).update(`${tag}:v1:${email}`).digest();

  const evmBuf = h("evm");
  const btcBuf = h("btc").subarray(0, 20);
  const solBuf = h("sol").subarray(0, 32);
  const tronBuf = h("tron").subarray(0, 20);
  const xrpBuf = h("xrp").subarray(0, 20);
  const uidBuf = h("uid");

  const evm = `0x${evmBuf.subarray(0, 20).toString("hex")}` as `0x${string}`;
  const btc = encodeSegwitBtcAddress(btcBuf);
  const sol = toBase58(solBuf);
  const tron = base58Check(0x41, tronBuf);

  // Binance-style shared XRP vault address + unique Destination Tag when configured
  const sharedXrp = process.env.EXCHANGE_XRP_SHARED_ADDRESS?.trim();
  const xrp = sharedXrp || "r" + base58Check(0x00, xrpBuf).slice(1, 34);

  const uid = String((uidBuf.readUInt32BE(0) % 900_000_000) + 100_000_000);
  const xrpTag = String((uidBuf.readUInt32BE(4) % 900_000) + 100_000);

  return {
    uid,
    depositAddresses: {
      evm,
      btc,
      sol,
      tron,
      xrp,
      xrpTag,
    },
  };
}
