import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Spot Trading Terminal — Bitrate Exchange",
  description:
    "Trade crypto spot and limit orders with live TradingView charts and a flat 0.08% fee on Bitrate Exchange (bitratedex.com). Zero KYC required.",
  alternates: {
    canonical: "https://www.bitratedex.com/trade",
  },
};

export default function TradeLayout({ children }: { children: React.ReactNode }) {
  return children;
}
