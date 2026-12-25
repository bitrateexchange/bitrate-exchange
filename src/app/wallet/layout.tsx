import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Spot Wallet & Assets — Bitrate Exchange",
  description:
    "View balances, multi-chain deposit addresses, and withdrawal history on your Bitrate Exchange (bitratedex.com) Zero-KYC account.",
  alternates: {
    canonical: "https://www.bitratedex.com/wallet",
  },
};

export default function WalletLayout({ children }: { children: React.ReactNode }) {
  return children;
}
