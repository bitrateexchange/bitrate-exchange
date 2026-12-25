import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "BRT Token & Referral Program",
  description:
    "Claim 2,000 BRT on sign up, earn 1,000 BRT per referral, +50 BRT on your first trade, and +1 BRT on every trade after on Bitrate Exchange (Bitrate DEX).",
  alternates: {
    canonical: "https://www.bitratedex.com/brt",
  },
  openGraph: {
    title: "Bitrate Exchange — Get 2,000 BRT on Sign Up + 1,000 BRT per Referral",
    description:
      "Claim 2,000 BRT on sign up, 1,000 BRT per referral, +50 BRT on your first trade, and +1 BRT per trade on Bitrate Zero-KYC Crypto Exchange. Flat 0.08% fees.",
    url: "https://www.bitratedex.com/brt",
    siteName: "Bitrate Exchange",
    type: "website",
    images: [{ url: "/icon.png", width: 512, height: 512, alt: "Bitrate Exchange Logo" }],
  },
  twitter: {
    card: "summary_large_image",
    title: "Bitrate Exchange — Get 2,000 BRT on Sign Up + 1,000 BRT per Referral",
    description:
      "Claim 2,000 BRT on sign up, 1,000 BRT per referral, +50 BRT on your first trade, and +1 BRT per trade on Bitrate Zero-KYC Crypto Exchange. Flat 0.08% fees.",
    images: ["/icon.png"],
  },
};

export default function BrtLayout({ children }: { children: React.ReactNode }) {
  return children;
}
