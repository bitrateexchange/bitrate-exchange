import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "BRT Token & Referral Program",
  description:
    "Claim 2,000 BRT on sign up and earn 1,000 BRT per referral on Bitrate Exchange (Bitrate DEX). Join the official Bitrate community.",
  alternates: {
    canonical: "https://www.bitratedex.com/brt",
  },
  openGraph: {
    title: "Bitrate Exchange — Get 2,000 BRT on Sign Up + 1,000 BRT per Referral",
    description:
      "Claim 2,000 BRT tokens on sign up and earn 1,000 BRT per referral on Bitrate Zero-KYC Crypto Exchange. Trade 680+ pairs with 0.08% fees.",
    url: "https://www.bitratedex.com/brt",
    siteName: "Bitrate Exchange",
    type: "website",
    images: [{ url: "/icon.png", width: 512, height: 512, alt: "Bitrate Exchange Logo" }],
  },
  twitter: {
    card: "summary_large_image",
    title: "Bitrate Exchange — Get 2,000 BRT on Sign Up + 1,000 BRT per Referral",
    description:
      "Claim 2,000 BRT tokens on sign up and earn 1,000 BRT per referral on Bitrate Zero-KYC Crypto Exchange. Trade 680+ pairs with 0.08% fees.",
    images: ["/icon.png"],
  },
};

export default function BrtLayout({ children }: { children: React.ReactNode }) {
  return children;
}
