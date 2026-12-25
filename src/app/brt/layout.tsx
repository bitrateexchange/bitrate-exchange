import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "BRT Token & Referral Program",
  description:
    "Claim 2,000 BRT on sign up and earn 1,000 BRT per referral on Bitrate Exchange (Bitrate DEX). Join the official Bitrate community.",
  alternates: {
    canonical: "https://www.bitratedex.com/brt",
  },
};

export default function BrtLayout({ children }: { children: React.ReactNode }) {
  return children;
}
