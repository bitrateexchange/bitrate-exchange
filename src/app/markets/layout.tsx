import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Live Crypto Markets — Bitrate Exchange",
  description:
    "Track live prices, 24h gainers, and trading volume across 600+ crypto pairs on Bitrate Exchange (Bitrate DEX) with Zero KYC.",
  alternates: {
    canonical: "https://www.bitratedex.com/markets",
  },
};

export default function MarketsLayout({ children }: { children: React.ReactNode }) {
  return children;
}
