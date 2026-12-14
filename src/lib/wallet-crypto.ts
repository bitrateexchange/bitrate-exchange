"use client";

import { generateMnemonic, validateMnemonic } from "@scure/bip39";
import { wordlist } from "@scure/bip39/wordlists/english";
import { toHex } from "viem";
import { mnemonicToAccount } from "viem/accounts";

export interface EncryptedVault {
  version: 2;
  ownerEmail: string;
  address: `0x${string}`;
  saltB64: string;
  ivB64: string;
  ciphertextB64: string;
  createdAt: number;
}

const VAULT_STORAGE_KEY = "apexdex_google_vault_v2";

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function fromBase64(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function deriveAesKey(password: string, salt: Uint8Array): Promise<CryptoKey> {
  const enc = new TextEncoder();
  const baseKey = await window.crypto.subtle.importKey(
    "raw",
    enc.encode(password),
    "PBKDF2",
    false,
    ["deriveKey"]
  );

  return window.crypto.subtle.deriveKey(
    {
      name: "PBKDF2",
      salt: salt as BufferSource,
      iterations: 210_000,
      hash: "SHA-256",
    },
    baseKey,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
}

/**
 * Generates a fresh 12-word BIP-39 mnemonic using 128 bits of Web Crypto CSPRNG entropy.
 */
export function createFreshMnemonic(strength: 128 | 256 = 128): string {
  return generateMnemonic(wordlist, strength);
}

export function isValidBip39Mnemonic(mnemonic: string): boolean {
  return validateMnemonic(mnemonic.trim().toLowerCase().replace(/\s+/g, " "), wordlist);
}

export function deriveViemAccountFromMnemonic(mnemonic: string) {
  const normalized = mnemonic.trim().toLowerCase().replace(/\s+/g, " ");
  return mnemonicToAccount(normalized);
}

export function deriveWalletSecretsFromMnemonic(mnemonic: string): {
  address: `0x${string}`;
  privateKeyHex: `0x${string}`;
} {
  const account = deriveViemAccountFromMnemonic(mnemonic);
  const pkBytes = account.getHdKey().privateKey;
  if (!pkBytes) {
    throw new Error("Unable to derive private key from mnemonic.");
  }
  return {
    address: account.address,
    privateKeyHex: toHex(pkBytes),
  };
}

/**
 * Encrypts the mnemonic strictly in the browser using PBKDF2 (210k) + AES-256-GCM.
 */
export async function saveEncryptedVault(
  ownerEmail: string,
  mnemonic: string,
  password: string
): Promise<EncryptedVault> {
  const normalized = mnemonic.trim().toLowerCase().replace(/\s+/g, " ");
  if (!isValidBip39Mnemonic(normalized)) {
    throw new Error("Invalid BIP-39 recovery phrase.");
  }
  if (password.length < 6) {
    throw new Error("Vault PIN/password must be at least 6 characters.");
  }

  const { address } = deriveWalletSecretsFromMnemonic(normalized);
  const salt = window.crypto.getRandomValues(new Uint8Array(16));
  const iv = window.crypto.getRandomValues(new Uint8Array(12));
  const aesKey = await deriveAesKey(password, salt);

  const encoded = new TextEncoder().encode(normalized);
  const encrypted = await window.crypto.subtle.encrypt(
    { name: "AES-GCM", iv: iv as BufferSource },
    aesKey,
    encoded as BufferSource
  );

  const vault: EncryptedVault = {
    version: 2,
    ownerEmail: ownerEmail.trim().toLowerCase(),
    address,
    saltB64: toBase64(salt),
    ivB64: toBase64(iv),
    ciphertextB64: toBase64(new Uint8Array(encrypted)),
    createdAt: Date.now(),
  };

  window.localStorage.setItem(VAULT_STORAGE_KEY, JSON.stringify(vault));
  return vault;
}

export function loadEncryptedVault(): EncryptedVault | null {
  if (typeof window === "undefined") return null;
  const raw = window.localStorage.getItem(VAULT_STORAGE_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as EncryptedVault;
    if (parsed?.version === 2 && parsed.address && parsed.ciphertextB64) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

export async function unlockEncryptedVault(password: string): Promise<string> {
  const vault = loadEncryptedVault();
  if (!vault) {
    throw new Error("No local wallet vault found.");
  }

  const salt = fromBase64(vault.saltB64);
  const iv = fromBase64(vault.ivB64);
  const ciphertext = fromBase64(vault.ciphertextB64);
  const aesKey = await deriveAesKey(password, salt);

  try {
    const decrypted = await window.crypto.subtle.decrypt(
      { name: "AES-GCM", iv: iv as BufferSource },
      aesKey,
      ciphertext as BufferSource
    );
    return new TextDecoder().decode(decrypted);
  } catch {
    throw new Error("Incorrect vault password.");
  }
}

export function clearEncryptedVault(): void {
  if (typeof window === "undefined") return;
  window.localStorage.removeItem(VAULT_STORAGE_KEY);
}
