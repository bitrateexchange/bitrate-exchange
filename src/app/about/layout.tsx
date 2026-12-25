import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "About Bitrate Exchange (Bitrate DEX)",
  description:
    "Learn how Bitrate Exchange (Bitrate DEX at bitratedex.com) delivers Zero-KYC crypto spot trading, instant swaps, flat 0.08% fees, and multi-chain custody.",
  alternates: {
    canonical: "https://www.bitratedex.com/about",
  },
};

export default function AboutLayout({ children }: { children: React.ReactNode }) {
  return children;
}
