import React from "react";
import Link from "next/link";
import { ShieldCheck } from "lucide-react";

export const metadata = {
  title: "Terms of Service",
  description: "Terms of Service, 0.08% Spot fee schedule, custody model, and risk disclosures for Bitrate Exchange (bitratedex.com).",
  alternates: {
    canonical: "https://www.bitratedex.com/terms",
  },
};

export default function TermsOfServicePage() {
  return (
    <div className="mx-auto max-w-[920px] space-y-6 py-6 sm:py-10">
      <div className="rounded-2xl border border-[#2b3139] bg-[#181a20] p-6 sm:p-8">
        <div className="inline-flex items-center gap-2 rounded-full border border-[#f0b90b]/40 bg-[#f0b90b]/10 px-3 py-1 text-xs font-semibold text-[#f0b90b]">
          <ShieldCheck className="h-3.5 w-3.5" /> Bitrate Spot Exchange Rules
        </div>
        <h1 className="mt-4 text-2xl font-extrabold text-[#eaecef] sm:text-3xl">
          Bitrate Terms of Service
        </h1>
        <p className="mt-2 text-xs text-[#848e9c]">Last updated: December 2026</p>

        <div className="mt-6 space-y-5 text-sm leading-relaxed text-[#b7bdc6]">
          <section className="space-y-2">
            <h2 className="text-base font-bold text-[#eaecef]">1. Crypto-Only Spot Platform</h2>
            <p>
              Bitrate provides crypto-to-crypto Spot trading, Limit order execution, and instant
              token conversion. Bitrate does not provide fiat deposits, credit-card purchases, bank
              withdrawals, leverage, or derivatives trading, and does not provide financial,
              investment, tax, or legal advice.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-bold text-[#eaecef]">2. Transparent Fee Schedule</h2>
            <ul className="list-disc space-y-1.5 pl-5">
              <li>
                <strong>Spot &amp; Instant Swap Fee:</strong> Flat <strong>0.01%</strong> per filled
                Buy, Sell, or Swap transaction, with zero gas charged on internal ledger trades.
              </li>
              <li>
                <strong>Receive Crypto (Deposit Fee):</strong> <strong>$0</strong> Bitrate platform fee
                (senders pay only standard blockchain network gas; a minimum deposit threshold applies to
                prevent network dust).
              </li>
              <li>
                <strong>Send Crypto (Withdrawal Fee):</strong> Flat per-network withdrawal fee displayed
                before confirmation to cover on-chain gas and vault processing.
              </li>
            </ul>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-bold text-[#eaecef]">3. Deposits, Networks &amp; Risk</h2>
            <p>
              Always verify the selected coin and blockchain network before sending funds to your
              Bitrate Receive address. Sending unsupported tokens or using the wrong network (for
              example, sending TRC-20 funds to an ERC-20 address or omitting required XRP Destination
              Tags) may result in permanent, unrecoverable loss of assets on the blockchain.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-bold text-[#eaecef]">4. Market Risk &amp; Security</h2>
            <p>
              Digital asset prices are volatile and transactions confirmed on public blockchains are
              irreversible. Large withdrawals may undergo multi-signature Cold Safe review prior to
              broadcast for security protection. You are responsible for maintaining the security of
              your Google account (2-Step Verification strongly recommended) and verifying external
              destination addresses before confirming any Send Crypto request.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-bold text-[#eaecef]">5. Eligibility &amp; Contact</h2>
            <p>
              By creating a Bitrate account, you confirm that you meet the minimum age requirement
              and are permitted to use non-fiat digital asset software in your jurisdiction. Questions?
              Contact{" "}
              <a
                href="mailto:bitrate.exchange@gmail.com"
                className="font-semibold text-[#f0b90b] hover:underline"
              >
                bitrate.exchange@gmail.com
              </a>
              .
            </p>
          </section>
        </div>

        <div className="mt-8 flex flex-wrap items-center gap-4 border-t border-[#2b3139] pt-5 text-xs">
          <Link href="/privacy" className="font-semibold text-[#f0b90b] hover:underline">
            Read Privacy Policy
          </Link>
          <Link href="/about" className="text-[#848e9c] hover:text-[#eaecef]">
            About Bitrate
          </Link>
          <Link href="/" className="text-[#848e9c] hover:text-[#eaecef]">
            Back to Home
          </Link>
        </div>
      </div>
    </div>
  );
}
