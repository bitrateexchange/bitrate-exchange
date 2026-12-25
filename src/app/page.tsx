import type { Metadata } from "next";
import { HomeLanding } from "@/components/HomeLanding";

export async function generateMetadata({
  searchParams,
}: {
  searchParams: Promise<{ ref?: string | string[] }>;
}): Promise<Metadata> {
  const sp = await searchParams;
  const refValue = Array.isArray(sp.ref) ? sp.ref[0] : sp.ref;
  const isReferral = Boolean(refValue && refValue.trim().length > 0);

  if (isReferral) {
    return {
      title: {
        absolute: "Bitrate Exchange — Get 2,000 BRT on Sign Up + 1,000 BRT per Referral",
      },
      description:
        "You're invited to Bitrate Zero-KYC Crypto Exchange. Sign up with Google to get 2,000 BRT tokens and earn 1,000 BRT per referral. Trade 680+ pairs with 0.08% fees.",
      alternates: {
        canonical: "https://www.bitratedex.com/",
      },
      openGraph: {
        title: "Bitrate Exchange — Get 2,000 BRT on Sign Up + 1,000 BRT per Referral",
        description:
          "You're invited to Bitrate Zero-KYC Crypto Exchange. Sign up to claim 2,000 BRT tokens and earn 1,000 BRT per referral. Trade 680+ pairs with 0.08% fees.",
        url: `https://www.bitratedex.com/?ref=${encodeURIComponent(refValue!.trim())}`,
        siteName: "Bitrate Exchange",
        type: "website",
        images: [{ url: "/icon.png", width: 512, height: 512, alt: "Bitrate Exchange Logo" }],
      },
      twitter: {
        card: "summary_large_image",
        title: "Bitrate Exchange — Get 2,000 BRT on Sign Up + 1,000 BRT per Referral",
        description:
          "You're invited to Bitrate Zero-KYC Crypto Exchange. Sign up to claim 2,000 BRT tokens and earn 1,000 BRT per referral. Trade 680+ pairs with 0.08% fees.",
        images: ["/icon.png"],
      },
    };
  }

  return {
    title: {
      absolute: "Bitrate DEX — Bitrate Exchange | Zero-KYC Crypto Spot Exchange",
    },
    description:
      "Bitrate (Bitrate Exchange / Bitrate DEX at bitratedex.com) is a Zero-KYC crypto spot exchange and instant token swap. Trade 680+ pairs & any EVM/Solana token with flat 0.08% fees.",
    alternates: {
      canonical: "https://www.bitratedex.com/",
    },
    openGraph: {
      title: "Bitrate DEX — Zero-KYC Crypto Spot Exchange & Instant Token Swap",
      description:
        "Trade 680+ crypto pairs or any EVM & Solana token with Zero KYC, flat 0.08% trading fees, live charts, and instant multi-chain deposits & withdrawals.",
      url: "https://www.bitratedex.com/",
      siteName: "Bitrate Exchange",
      type: "website",
      images: [{ url: "/icon.png", width: 512, height: 512, alt: "Bitrate Exchange Logo" }],
    },
    twitter: {
      card: "summary_large_image",
      title: "Bitrate DEX — Zero-KYC Crypto Spot Exchange & Instant Token Swap",
      description:
        "Trade 680+ crypto pairs or any EVM & Solana token with Zero KYC, flat 0.08% trading fees, live charts, and instant multi-chain deposits & withdrawals.",
      images: ["/icon.png"],
    },
  };
}

export default function HomePage() {
  return <HomeLanding />;
}
