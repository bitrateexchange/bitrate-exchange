"use client";

import React from "react";
import Link from "next/link";
import { ArrowRight, Coins, Gift, Lock, Rocket, ShieldCheck, Sparkles } from "lucide-react";
import { useWallet } from "@/components/WalletContext";
import { BRT_SIGNUP_BONUS } from "@/lib/fees";

export default function BrtTokenPage() {
  const { account, sandboxBalances, openWalletModal } = useWallet();
  const brtBalance = sandboxBalances.BRT ?? 0;

  return (
    <div className="mx-auto max-w-[1100px] space-y-8 py-6 sm:py-10">
      {/* Hero Banner */}
      <section className="relative overflow-hidden rounded-2xl border border-[#f0b90b]/40 bg-[#181a20] p-6 sm:p-10">
        <div className="flex flex-col items-start justify-between gap-8 md:flex-row md:items-center">
          <div className="max-w-2xl space-y-4">
            <div className="inline-flex items-center gap-2 rounded-full border border-[#f0b90b]/40 bg-[#f0b90b]/10 px-3 py-1 text-xs font-semibold text-[#f0b90b]">
              <Sparkles className="h-3.5 w-3.5" /> Official Bitrate Exchange Token (Pre-Launch)
            </div>

            <h1 className="text-3xl font-extrabold tracking-tight text-[#eaecef] sm:text-4xl">
              Bitrate Token (<span className="text-[#f0b90b]">BRT</span>)
            </h1>

            <p className="text-sm leading-relaxed text-[#848e9c] sm:text-base">
              Every trader who creates a Bitrate account receives{" "}
              <strong className="text-[#eaecef]">{BRT_SIGNUP_BONUS.toLocaleString()} BRT tokens</strong>{" "}
              immediately upon signup. BRT is currently in its pre-launch allocation stage with a{" "}
              <strong className="text-[#eaecef]">$0.00</strong> placeholder price ahead of our upcoming
              blockchain launch and exchange listing.
            </p>

            <div className="flex flex-wrap gap-3 pt-1">
              {account ? (
                <Link
                  href="/wallet"
                  className="inline-flex items-center gap-2 rounded-xl bg-[#f0b90b] px-5 py-3 text-sm font-bold text-[#0b0e11] transition hover:bg-[#fcd535]"
                >
                  View My {brtBalance.toLocaleString()} BRT in Wallet <ArrowRight className="h-4 w-4" />
                </Link>
              ) : (
                <button
                  type="button"
                  onClick={openWalletModal}
                  className="inline-flex items-center gap-2 rounded-xl bg-[#f0b90b] px-5 py-3 text-sm font-bold text-[#0b0e11] transition hover:bg-[#fcd535]"
                >
                  Claim {BRT_SIGNUP_BONUS.toLocaleString()} Free BRT Now <ArrowRight className="h-4 w-4" />
                </button>
              )}
              <Link
                href="/about"
                className="inline-flex items-center gap-2 rounded-xl border border-[#2b3139] bg-[#1e2329] px-5 py-3 text-sm font-semibold text-[#eaecef] transition hover:border-[#f0b90b] hover:text-[#f0b90b]"
              >
                About Bitrate
              </Link>
            </div>
          </div>

          {/* Right Token Card */}
          <div className="w-full shrink-0 rounded-2xl border border-[#2b3139] bg-[#0b0e11] p-5 md:w-72">
            <div className="flex items-center gap-3.5">
              <div className="flex h-14 w-14 items-center justify-center rounded-full border border-[#f0b90b]/50 bg-[#181a20]">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/bitrate-logo.png" alt="BRT Logo" className="h-9 w-9 object-contain" />
              </div>
              <div>
                <div className="text-lg font-extrabold text-[#eaecef]">BRT</div>
                <div className="text-xs text-[#848e9c]">Bitrate Token</div>
              </div>
            </div>

            <div className="mt-5 space-y-2.5 border-t border-[#2b3139] pt-4 text-xs">
              <div className="flex justify-between">
                <span className="text-[#848e9c]">Your Balance</span>
                <span className="font-mono font-bold text-[#f0b90b]">
                  {account ? `${brtBalance.toLocaleString()} BRT` : "Sign in to view"}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#848e9c]">Signup Reward</span>
                <span className="font-mono font-semibold text-[#0ecb81]">+2,000 BRT</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#848e9c]">Current Market Value</span>
                <span className="font-mono text-[#eaecef]">$0.00 (Pre-Launch)</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#848e9c]">Launch Network</span>
                <span className="font-semibold text-[#eaecef]">To Be Announced</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#848e9c]">Transfer / Trade</span>
                <span className="text-amber-300">Locked until TGE</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Token Key Highlights */}
      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[
          {
            icon: Gift,
            title: "2,000 BRT Signup Drop",
            desc: "Automatically credited once per Google-verified account as soon as onboarding completes.",
          },
          {
            icon: Lock,
            title: "Pre-Launch Ledger Lock",
            desc: "Currently valued at $0.00 and non-withdrawable until official mainnet token deployment.",
          },
          {
            icon: Rocket,
            title: "Upcoming Chain Launch",
            desc: "Target blockchain network, tokenomics, and official TGE launch window will be announced to holders.",
          },
          {
            icon: ShieldCheck,
            title: "Native Exchange Utility",
            desc: "Planned role across Bitrate Spot fee perks, VIP governance milestones, and ecosystem rewards.",
          },
        ].map((card) => (
          <div
            key={card.title}
            className="rounded-xl border border-[#2b3139] bg-[#181a20] p-5 space-y-2.5"
          >
            <card.icon className="h-5 w-5 text-[#f0b90b]" />
            <h2 className="text-sm font-bold text-[#eaecef]">{card.title}</h2>
            <p className="text-xs leading-relaxed text-[#848e9c]">{card.desc}</p>
          </div>
        ))}
      </section>

      {/* Transparent Pre-Launch Disclosure */}
      <section className="rounded-2xl border border-[#2b3139] bg-[#181a20] p-6">
        <div className="flex items-start gap-3">
          <Coins className="mt-0.5 h-5 w-5 shrink-0 text-[#f0b90b]" />
          <div className="space-y-1.5">
            <h2 className="text-base font-bold text-[#eaecef]">Pre-Launch Transparency Note</h2>
            <p className="text-xs leading-relaxed text-[#848e9c] sm:text-sm">
              Your <strong className="text-[#eaecef]">2,000 BRT</strong> allocation is tracked inside your
              Bitrate Spot ledger under your UID. Because BRT has not launched on-chain yet, it currently
              carries a <strong className="text-[#eaecef]">$0.00</strong> market value and cannot be
              swapped or withdrawn until Bitrate completes its blockchain selection and Token Generation
              Event (TGE).
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
