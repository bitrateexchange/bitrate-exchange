import type { Metadata } from "next";
import { BrtRewardPopup } from "@/components/BrtRewardPopup";
import { LiveFooterTicker } from "@/components/LiveFooterTicker";
import { Navbar } from "@/components/Navbar";
import { PreferencesProvider } from "@/components/PreferencesContext";
import { SiteFooter } from "@/components/SiteFooter";
import { WalletProvider } from "@/components/WalletContext";
import { WalletModal } from "@/components/WalletModal";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL("https://www.bitratedex.com"),
  title: {
    default: "Bitrate DEX — Bitrate Exchange | Zero-KYC Crypto Spot Exchange",
    template: "%s | Bitrate",
  },
  description:
    "Bitrate (Bitrate Exchange / Bitrate DEX at bitratedex.com) is a Zero-KYC crypto spot exchange and instant token swap. Claim 2,000 BRT on sign up + 1,000 BRT per referral, and trade 600+ pairs with 0.08% fees.",
  keywords: [
    "Bitrate",
    "Bitrate exchange",
    "Bitrate DEX",
    "bitratedex",
    "best crypto exchange",
    "exchange cryptocurrencies",
    "zero KYC crypto exchange",
    "no KYC spot exchange",
    "instant crypto swap",
    "low fee crypto exchange",
    "buy Bitcoin without KYC",
    "trade crypto online",
    "BRT token",
  ],
  applicationName: "Bitrate",
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-snippet": -1,
      "max-image-preview": "large",
      "max-video-preview": -1,
    },
  },
  openGraph: {
    title: "Bitrate DEX — Zero-KYC Crypto Spot Exchange & Instant Token Swap",
    description:
      "Trade 680+ crypto pairs or any EVM & Solana token with Zero KYC, flat 0.08% trading fees, live charts, and instant multi-chain deposits & withdrawals.",
    url: "https://www.bitratedex.com",
    siteName: "Bitrate Exchange",
    type: "website",
    images: [
      {
        url: "/icon.png",
        width: 512,
        height: 512,
        alt: "Bitrate Exchange Logo",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "Bitrate DEX — Zero-KYC Crypto Spot Exchange & Instant Token Swap",
    description:
      "Trade 680+ crypto pairs or any EVM & Solana token with Zero KYC, flat 0.08% trading fees, live charts, and instant multi-chain deposits & withdrawals.",
    images: ["/icon.png"],
  },
};

const BITRATE_JSON_LD = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "Organization",
      "@id": "https://www.bitratedex.com/#organization",
      name: "Bitrate",
      alternateName: ["Bitrate Exchange", "Bitrate DEX", "bitratedex"],
      url: "https://www.bitratedex.com",
      logo: "https://www.bitratedex.com/icon.png",
      sameAs: ["https://t.me/bitratedex"],
      description:
        "Zero-KYC cryptocurrency spot exchange and instant token swap supporting 680+ trading pairs, limit orders, and multi-chain MPC custody.",
    },
    {
      "@type": "WebSite",
      "@id": "https://www.bitratedex.com/#website",
      url: "https://www.bitratedex.com",
      name: "Bitrate",
      alternateName: ["Bitrate Exchange", "Bitrate DEX"],
      publisher: { "@id": "https://www.bitratedex.com/#organization" },
      potentialAction: {
        "@type": "SearchAction",
        target: "https://www.bitratedex.com/markets?q={search_term_string}",
        "query-input": "required name=search_term_string",
      },
    },
    {
      "@type": "FinancialService",
      name: "Bitrate Crypto Spot Exchange",
      url: "https://www.bitratedex.com",
      description:
        "Exchange cryptocurrencies instantly with 0.08% spot, limit, and withdrawal margin fees, Zero-KYC Google sign-in, and multi-chain deposits & withdrawals.",
      feesAndCommissionsSpecification: "0.08% Spot, Swap & Limit Fee; Live Gas + 0.08% Withdrawal Margin",
    },
    {
      "@type": "FAQPage",
      mainEntity: [
        {
          "@type": "Question",
          name: "What is Bitrate Exchange?",
          acceptedAnswer: {
            "@type": "Answer",
            text: "Bitrate Exchange (bitratedex.com) is a Zero-KYC cryptocurrency spot exchange and instant token swap where users onboard in seconds with Google and trade 680+ pairs plus any EVM or Solana token.",
          },
        },
        {
          "@type": "Question",
          name: "What are the trading fees on Bitrate?",
          acceptedAnswer: {
            "@type": "Answer",
            text: "Bitrate charges a flat 0.08% fee on spot trades, swaps, limit orders, and withdrawal margin.",
          },
        },
        {
          "@type": "Question",
          name: "Does Bitrate require KYC?",
          acceptedAnswer: {
            "@type": "Answer",
            text: "No. Bitrate is a Zero-KYC crypto exchange with instant Google account creation and multi-chain MPC deposit addresses.",
          },
        },
      ],
    },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="dark">
      <body className="min-h-screen bg-[#0b0e11] pb-9 font-sans text-[#eaecef] antialiased">
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(BITRATE_JSON_LD) }}
        />
        <PreferencesProvider>
          <WalletProvider>
            <Navbar />
            <main className="mx-auto w-full min-w-0 max-w-[1600px] overflow-x-clip px-3 py-3 sm:px-4 sm:py-3.5">{children}</main>
            <SiteFooter />
            <LiveFooterTicker />
            <WalletModal />
            <BrtRewardPopup />
          </WalletProvider>
        </PreferencesProvider>
      </body>
    </html>
  );
}
