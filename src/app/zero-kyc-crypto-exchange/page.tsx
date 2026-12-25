import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, CheckCircle2, Globe, ShieldCheck, Zap } from "lucide-react";

export const metadata: Metadata = {
  title: "Zero-KYC Crypto Exchange 2026 — Trade with 0.08% Fees",
  description:
    "Looking for a zero-KYC crypto exchange in 2026? Bitrate Exchange (Bitrate DEX at bitratedex.com) offers instant Google sign-in, 600+ pairs, flat 0.08% fees, and multi-chain deposits & withdrawals.",
  alternates: {
    canonical: "https://www.bitratedex.com/zero-kyc-crypto-exchange",
  },
  openGraph: {
    title: "Zero-KYC Crypto Exchange 2026 — Bitrate Exchange (Bitrate DEX)",
    description:
      "Trade 600+ crypto pairs and any EVM or Solana token without ID uploads. Flat 0.08% fees and $5 minimums on Bitrate (bitratedex.com).",
    url: "https://www.bitratedex.com/zero-kyc-crypto-exchange",
    type: "website",
  },
};

const ZERO_KYC_FAQ_SCHEMA = {
  "@context": "https://schema.org",
  "@type": "FAQPage",
  mainEntity: [
    {
      "@type": "Question",
      name: "What is the best way to trade crypto with zero KYC in 2026?",
      acceptedAnswer: {
        "@type": "Answer",
        text: "Bitrate Exchange (Bitrate DEX at bitratedex.com) lets you sign in with Google in seconds with zero ID uploads, deposit crypto across 9 major networks, and trade 600+ pairs or any EVM/Solana token at a flat 0.08% fee.",
      },
    },
    {
      "@type": "Question",
      name: "What fees does Bitrate Exchange charge?",
      acceptedAnswer: {
        "@type": "Answer",
        text: "Bitrate charges a flat 0.08% trading fee on spot trades, instant swaps, and limit orders. Live blockchain network gas fees are displayed transparently before you confirm any swap or withdrawal.",
      },
    },
    {
      "@type": "Question",
      name: "Which blockchain networks are supported on Bitrate DEX?",
      acceptedAnswer: {
        "@type": "Answer",
        text: "Bitrate supports BNB Smart Chain (BEP20), Ethereum (ERC20), Base, Arbitrum, Polygon, Bitcoin, Solana, TRON (TRC20), and XRP with a $5 minimum deposit, trade, and withdrawal.",
      },
    },
  ],
};

export default function ZeroKycExchangePage() {
  return (
    <div className="mx-auto max-w-[980px] space-y-8 py-6 sm:py-10">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(ZERO_KYC_FAQ_SCHEMA) }}
      />

      {/* Hero */}
      <section className="rounded-2xl border border-[#2b3139] bg-[#181a20] p-6 sm:p-10">
        <div className="inline-flex items-center gap-2 rounded-full border border-[#f0b90b]/40 bg-[#f0b90b]/10 px-3 py-1 text-xs font-semibold text-[#f0b90b]">
          <ShieldCheck className="h-3.5 w-3.5" /> Zero-KYC Crypto Exchange · 2026 Guide
        </div>
        <h1 className="mt-4 text-3xl font-extrabold tracking-tight text-[#eaecef] sm:text-4xl">
          Bitrate Exchange — Zero-KYC Crypto Spot Trading &amp; Instant Swap
        </h1>
        <p className="mt-3 max-w-2xl text-sm leading-relaxed text-[#b7bdc6] sm:text-base">
          <strong>Bitrate Exchange</strong> (also known as <strong>Bitrate DEX</strong> at{" "}
          <span className="text-[#eaecef]">bitratedex.com</span>) is built for traders who want
          centralized-style speed and clean charts without uploading passports or waiting on
          verification queues.
        </p>
        <div className="mt-6 flex flex-wrap gap-3">
          <Link
            href="/swap"
            className="inline-flex items-center gap-2 rounded-xl bg-[#f0b90b] px-5 py-3 text-sm font-bold text-[#0b0e11] transition hover:bg-[#fcd535]"
          >
            Open Instant Swap <ArrowRight className="h-4 w-4" />
          </Link>
          <Link
            href="/markets"
            className="inline-flex items-center gap-2 rounded-xl border border-[#2b3139] bg-[#0b0e11] px-5 py-3 text-sm font-semibold text-[#eaecef] transition hover:border-[#f0b90b]/60"
          >
            Browse 600+ Markets
          </Link>
        </div>
      </section>

      {/* Core Advantages */}
      <section className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-2xl border border-[#2b3139] bg-[#181a20] p-5">
          <ShieldCheck className="h-5 w-5 text-[#0ecb81]" />
          <h2 className="mt-3 text-base font-bold text-[#eaecef]">No ID Uploads</h2>
          <p className="mt-1.5 text-xs leading-relaxed text-[#848e9c]">
            Create a crypto-only spot account in seconds with Google Sign-In. No passports, no
            selfies, and no fiat bank linking.
          </p>
        </div>
        <div className="rounded-2xl border border-[#2b3139] bg-[#181a20] p-5">
          <Zap className="h-5 w-5 text-[#f0b90b]" />
          <h2 className="mt-3 text-base font-bold text-[#eaecef]">Flat 0.08% Fee</h2>
          <p className="mt-1.5 text-xs leading-relaxed text-[#848e9c]">
            Transparent 0.08% fee on spot trading, instant swaps, and limit orders — with live
            network gas shown clearly upfront before you confirm.
          </p>
        </div>
        <div className="rounded-2xl border border-[#2b3139] bg-[#181a20] p-5">
          <Globe className="h-5 w-5 text-[#3b82f6]" />
          <h2 className="mt-3 text-base font-bold text-[#eaecef]">9 Major Networks</h2>
          <p className="mt-1.5 text-xs leading-relaxed text-[#848e9c]">
            Deposit and withdraw across BNB Smart Chain, Ethereum, Base, Arbitrum, Polygon,
            Bitcoin, Solana, TRON, and XRP with $5 minimums.
          </p>
        </div>
      </section>

      {/* Comparison Table */}
      <section className="rounded-2xl border border-[#2b3139] bg-[#181a20] p-6 sm:p-8">
        <h2 className="text-xl font-bold text-[#eaecef]">
          Bitrate vs. Traditional KYC Exchanges
        </h2>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[520px] text-left text-sm">
            <thead>
              <tr className="border-b border-[#2b3139] text-xs uppercase text-[#848e9c]">
                <th className="py-3 pr-4">Feature</th>
                <th className="py-3 pr-4 text-[#f0b90b]">Bitrate Exchange (Bitrate DEX)</th>
                <th className="py-3">Typical KYC Exchange</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#2b3139] text-[#b7bdc6]">
              <tr>
                <td className="py-3 pr-4 font-medium text-[#eaecef]">Account Onboarding</td>
                <td className="py-3 pr-4 text-[#0ecb81]">Google Sign-In (seconds, Zero KYC)</td>
                <td className="py-3">ID + selfie + waiting period</td>
              </tr>
              <tr>
                <td className="py-3 pr-4 font-medium text-[#eaecef]">Spot &amp; Swap Fee</td>
                <td className="py-3 pr-4 text-[#0ecb81]">Flat 0.08%</td>
                <td className="py-3">0.10% – 0.50%+</td>
              </tr>
              <tr>
                <td className="py-3 pr-4 font-medium text-[#eaecef]">Minimum Trade</td>
                <td className="py-3 pr-4 text-[#eaecef]">$5</td>
                <td className="py-3">$10 – $20+</td>
              </tr>
              <tr>
                <td className="py-3 pr-4 font-medium text-[#eaecef]">Long-Tail Tokens</td>
                <td className="py-3 pr-4 text-[#eaecef]">Paste any EVM or Solana contract</td>
                <td className="py-3">Only pre-listed coins</td>
              </tr>
              <tr>
                <td className="py-3 pr-4 font-medium text-[#eaecef]">Early User Reward</td>
                <td className="py-3 pr-4 text-[#f0b90b]">2,000 BRT signup + 1,000 BRT/referral</td>
                <td className="py-3">None</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      {/* Supported Networks & Checklist */}
      <section className="rounded-2xl border border-[#2b3139] bg-[#181a20] p-6 sm:p-8">
        <h2 className="text-xl font-bold text-[#eaecef]">Why Traders Choose Bitrate in 2026</h2>
        <ul className="mt-4 space-y-2.5 text-sm text-[#b7bdc6]">
          {[
            "Live TradingView charts and real-time order execution on 600+ crypto pairs.",
            "Dedicated per-coin deposit addresses with verified network matching before sending or receiving.",
            "Transparent live blockchain gas estimates — Bitrate only takes the flat 0.08% trading fee.",
            "Official public community on Telegram (https://t.me/bitratedex) for updates and support.",
          ].map((item) => (
            <li key={item} className="flex items-start gap-2.5">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#0ecb81]" />
              <span>{item}</span>
            </li>
          ))}
        </ul>
      </section>

      {/* FAQ */}
      <section className="rounded-2xl border border-[#2b3139] bg-[#181a20] p-6 sm:p-8">
        <h2 className="text-xl font-bold text-[#eaecef]">Frequently Asked Questions</h2>
        <div className="mt-4 space-y-4">
          {ZERO_KYC_FAQ_SCHEMA.mainEntity.map((faq) => (
            <div key={faq.name} className="border-b border-[#2b3139] pb-4 last:border-b-0 last:pb-0">
              <h3 className="text-sm font-bold text-[#eaecef]">{faq.name}</h3>
              <p className="mt-1.5 text-sm leading-relaxed text-[#b7bdc6]">
                {faq.acceptedAnswer.text}
              </p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
