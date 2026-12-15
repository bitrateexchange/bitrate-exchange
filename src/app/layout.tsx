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
  title: "Bitrate — Crypto Spot Exchange",
  description:
    "Zero-KYC crypto spot exchange with Google instant account creation, real-time markets, Spot Market & Limit Orders, and token address lookup.",
  openGraph: {
    title: "Bitrate — Crypto Spot Exchange",
    description:
      "Trade 680+ pairs with Zero KYC, Google instant onboarding, Spot & Limit Orders, and multi-chain custody.",
    url: "https://www.bitratedex.com",
    siteName: "Bitrate",
    type: "website",
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="dark">
      <body className="min-h-screen bg-[#0b0e11] pb-9 font-sans text-[#eaecef] antialiased">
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
