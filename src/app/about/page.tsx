"use client";

import React from "react";
import Link from "next/link";
import {
  ArrowRight,
  BarChart3,
  Globe,
  Layers,
  Lock,
  QrCode,
  ShieldCheck,
  Zap,
} from "lucide-react";

export default function AboutPage() {
  return (
    <div className="mx-auto max-w-[1100px] space-y-10 py-6 sm:py-10">
      {/* Hero */}
      <section className="rounded-2xl border border-[#2b3139] bg-[#181a20] p-6 sm:p-10">
        <div className="inline-flex items-center gap-2 rounded-full border border-[#f0b90b]/40 bg-[#f0b90b]/10 px-3 py-1 text-xs font-semibold text-[#f0b90b]">
          Zero-KYC Crypto Spot Exchange
        </div>
        <h1 className="mt-4 text-3xl font-extrabold tracking-tight text-[#eaecef] sm:text-4xl">
          Built for Open, Borderless Crypto Trading
        </h1>
        <p className="mt-4 max-w-3xl text-sm leading-relaxed text-[#848e9c] sm:text-base">
          <strong className="text-[#eaecef]">Bitrate</strong> was created with a clear goal: deliver
          the speed, deep live order books, institutional charting tools, and smooth Spot experience of
          a tier-1 exchange—without forced KYC paperwork, regional bank restrictions, or account
          freezes.
        </p>

        <div className="mt-6 flex flex-wrap gap-3">
          <Link
            href="/trade"
            className="inline-flex items-center gap-2 rounded-lg bg-[#f0b90b] px-5 py-2.5 text-sm font-bold text-[#0b0e11] hover:bg-[#fcd535]"
          >
            Launch Spot Terminal <ArrowRight className="h-4 w-4" />
          </Link>
          <Link
            href="/swap"
            className="inline-flex items-center gap-2 rounded-lg border border-[#2b3139] bg-[#1e2329] px-5 py-2.5 text-sm font-semibold text-[#eaecef] hover:border-[#f0b90b] hover:text-[#f0b90b]"
          >
            Instant Token Swap
          </Link>
        </div>
      </section>

      {/* Why We Created Bitrate */}
      <section className="grid gap-6 md:grid-cols-2">
        <div className="rounded-2xl border border-[#2b3139] bg-[#181a20] p-6 space-y-3">
          <h2 className="text-xl font-bold text-[#eaecef]">Why We Created Bitrate</h2>
          <p className="text-sm leading-relaxed text-[#848e9c]">
            Traders around the world face growing friction on traditional exchanges: lengthy identity
            verification queues, sudden regional lockouts, bank transfer limits, and bloated menus
            packed with unnecessary products.
          </p>
          <p className="text-sm leading-relaxed text-[#848e9c]">
            We stripped away fiat banking rails, intrusive KYC gates, Futures leverage traps, and
            cluttered Earn/Rewards schemes—keeping what serious crypto traders actually need: fast
            Spot execution, real-time depth, instant Swaps, and multi-chain crypto deposits.
          </p>
        </div>

        <div className="rounded-2xl border border-[#2b3139] bg-[#181a20] p-6 space-y-3">
          <h2 className="text-xl font-bold text-[#eaecef]">How It Works Without KYC</h2>
          <p className="text-sm leading-relaxed text-[#848e9c]">
            Because Bitrate is strictly <strong className="text-[#eaecef]">crypto-only</strong> (we
            never touch fiat cash, credit cards, or traditional bank accounts), you sign in with
            Google and immediately receive your dedicated deposit addresses across Bitcoin, EVM
            networks, Solana, TRON, and XRP Ledger.
          </p>
          <p className="text-sm leading-relaxed text-[#848e9c]">
            Internal Spot orders, Limit orders, and Swaps settle instantaneously with zero blockchain
            gas overhead and a transparent <strong className="text-[#eaecef]">0.08%</strong> instant swap / <strong className="text-[#eaecef]">0.05%</strong> limit maker fee.
          </p>
        </div>
      </section>

      {/* Core Capabilities */}
      <section className="space-y-4">
        <h2 className="text-xl font-bold text-[#eaecef]">Core Platform Architecture</h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {[
            {
              icon: Zap,
              title: "Instant Zero-Gas Spot",
              desc: "Sub-second WebSocket market streams, Market & Limit orders, and instant zero-gas internal settlement.",
            },
            {
              icon: QrCode,
              title: "Multi-Chain Deposit QRs",
              desc: "Unique per-user deposit addresses for BTC, ETH/BSC/Base/Arbitrum/POL, Solana, TRON, and XRP with exact-amount QR codes.",
            },
            {
              icon: Globe,
              title: "600+ Pairs & Any Contract",
              desc: "Browse top Spot markets or paste any EVM (0x...) or Solana contract address to pull live liquidity and swap immediately.",
            },
            {
              icon: BarChart3,
              title: "3-Mode Pro Charts & Data",
              desc: "Switch seamlessly between Original candles (MA/EMA/BOLL), TradingView tools, live Order Book Depth, and Money Flow analytics.",
            },
            {
              icon: Lock,
              title: "Privacy-First Onboarding",
              desc: "Sign in with Google—no passports, selfies, address proofs, or invasive KYC barriers required to deposit or trade.",
            },
            {
              icon: Layers,
              title: "Two-Phase Evolution",
              desc: "Phase 1 delivers fast custodial Spot & Swap execution. Phase 2 introduces non-custodial Web3 wallets with user-held 12-word seed phrases.",
            },
          ].map((item) => (
            <div
              key={item.title}
              className="rounded-xl border border-[#2b3139] bg-[#181a20] p-5 space-y-2.5"
            >
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#f0b90b]/15 text-[#f0b90b]">
                <item.icon className="h-4 w-4" />
              </div>
              <h3 className="text-base font-bold text-[#eaecef]">{item.title}</h3>
              <p className="text-sm leading-relaxed text-[#848e9c]">{item.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Transparency Strip */}
      <section className="flex flex-col items-start justify-between gap-4 rounded-2xl border border-[#2b3139] bg-[#181a20] p-6 sm:flex-row sm:items-center">
        <div className="flex items-start gap-3">
          <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-[#0ecb81]" />
          <div>
            <h3 className="text-base font-bold text-[#eaecef]">
              Crypto-Only • Zero KYC • Real-Time Feeds
            </h3>
            <p className="mt-0.5 text-sm text-[#848e9c]">
              Explore live Spot markets, check your Dashboard, or swap tokens in seconds.
            </p>
          </div>
        </div>
        <Link
          href="/markets"
          className="shrink-0 rounded-lg bg-[#f0b90b] px-5 py-2.5 text-sm font-bold text-[#0b0e11] hover:bg-[#fcd535]"
        >
          Explore Markets
        </Link>
      </section>
    </div>
  );
}
