import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Instant Crypto Swap — Bitrate DEX",
  description:
    "Swap 600+ cryptocurrencies or any EVM/Solana token instantly on Bitrate DEX (bitratedex.com) with Zero KYC and a flat 0.08% trading fee.",
  alternates: {
    canonical: "https://www.bitratedex.com/swap",
  },
};

export default function SwapLayout({ children }: { children: React.ReactNode }) {
  return children;
}
