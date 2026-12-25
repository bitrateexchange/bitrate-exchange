import React from "react";
import Link from "next/link";
import { Lock, ShieldCheck } from "lucide-react";

export const metadata = {
  title: "Privacy Policy",
  description: "How Bitrate Exchange (bitratedex.com) handles Google Sign-In metadata, deposit addresses, and zero-KYC trading privacy.",
  alternates: {
    canonical: "https://www.bitratedex.com/privacy",
  },
};

export default function PrivacyPolicyPage() {
  return (
    <div className="mx-auto max-w-[920px] space-y-6 py-6 sm:py-10">
      <div className="rounded-2xl border border-[#2b3139] bg-[#181a20] p-6 sm:p-8">
        <div className="inline-flex items-center gap-2 rounded-full border border-[#0ecb81]/40 bg-[#0ecb81]/10 px-3 py-1 text-xs font-semibold text-[#0ecb81]">
          <ShieldCheck className="h-3.5 w-3.5" /> Zero-KYC Privacy Policy
        </div>
        <h1 className="mt-4 text-2xl font-extrabold text-[#eaecef] sm:text-3xl">
          Bitrate Privacy Policy
        </h1>
        <p className="mt-2 text-xs text-[#848e9c]">Last updated: December 2026</p>

        <div className="mt-6 space-y-5 text-sm leading-relaxed text-[#b7bdc6]">
          <section className="space-y-2">
            <h2 className="text-base font-bold text-[#eaecef]">1. Information We Collect</h2>
            <p>
              Bitrate operates as a crypto-only Spot exchange with zero fiat banking and zero identity
              document (KYC) collection. When you choose <strong>Continue with Google</strong>, we
              receive only your verified Google email address, display name, and profile avatar URL,
              alongside the age confirmation and trading experience level you submit during signup.
            </p>
            <p>
              We never ask for or store government IDs, passports, selfies, residential utility bills,
              credit cards, or bank account numbers.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-bold text-[#eaecef]">2. How Your Data Is Used</h2>
            <ul className="list-disc space-y-1.5 pl-5">
              <li>
                <strong>Account &amp; UID Provisioning:</strong> Linking your verified Google email to
                your Bitrate 9-digit UID and dedicated multi-chain deposit addresses in Neon PostgreSQL.
              </li>
              <li>
                <strong>Deposit &amp; Order Settlement:</strong> Monitoring incoming blockchain
                transfers to your Bitrate deposit addresses and settling Spot trades, Limit orders, and
                withdrawals.
              </li>
              <li>
                <strong>Session Security:</strong> Issuing an encrypted, HTTP-only{" "}
                <code className="rounded bg-[#0b0e11] px-1.5 py-0.5 text-xs text-[#f0b90b]">
                  bitrate_session
                </code>{" "}
                cookie strictly for keeping you authenticated across page visits.
              </li>
            </ul>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-bold text-[#eaecef]">3. Third-Party Infrastructure</h2>
            <p>
              Bitrate uses Google Identity Services for sign-in verification, Turnkey for hardware-enclave
              MPC key management, Alchemy / public blockchain nodes for reading on-chain transfers, and
              Vercel / Neon for hosting and encrypted database storage. We never sell or rent user
              emails or trading activity to advertisers or data brokers.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-bold text-[#eaecef]">4. Public Blockchain Notice</h2>
            <p>
              External crypto deposits and withdrawals occur on public blockchains (such as Ethereum,
              Base, BNB Smart Chain, Arbitrum, Polygon, Bitcoin, Solana, TRON, and XRP Ledger).
              Transaction hashes and public wallet addresses recorded on-chain are inherently public
              by blockchain design.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-bold text-[#eaecef]">5. Contact</h2>
            <p>
              For privacy questions or account data inquiries, contact the Bitrate team at{" "}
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
          <Link
            href="/terms"
            className="inline-flex items-center gap-1.5 font-semibold text-[#f0b90b] hover:underline"
          >
            <Lock className="h-3.5 w-3.5" /> Read Terms of Service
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
