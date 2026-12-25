"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Check,
  Coins,
  Copy,
  Gift,
  Link2,
  Lock,
  Rocket,
  Send,
  ShieldCheck,
  Sparkles,
  Users,
} from "lucide-react";
import { useWallet } from "@/components/WalletContext";
import {
  BRT_FIRST_TRADE_BONUS,
  BRT_PER_TRADE_BONUS,
  BRT_REFERRAL_BONUS,
  BRT_SIGNUP_BONUS,
} from "@/lib/fees";

export default function BrtTokenPage() {
  const { account, sandboxBalances, referralStats, openWalletModal } = useWallet();
  const [copiedRef, setCopiedRef] = useState(false);
  const brtBalance = sandboxBalances.BRT ?? 0;
  const referralUrl = account ? `https://www.bitratedex.com/?ref=${account.uid}` : "";

  const handleCopyReferral = async () => {
    if (!referralUrl) return;
    const shareMessage = [
      "Join me on Bitrate Exchange — a fast, Zero-KYC crypto spot exchange with 0.08% trading fees and 680+ pairs.",
      "",
      `Sign up with my invite link to claim ${BRT_SIGNUP_BONUS.toLocaleString()} BRT tokens free, earn ${BRT_REFERRAL_BONUS.toLocaleString()} BRT for every friend you invite, plus ${BRT_FIRST_TRADE_BONUS} BRT on your first trade and ${BRT_PER_TRADE_BONUS} BRT on every trade after:`,
      referralUrl,
    ].join("\n");
    await navigator.clipboard.writeText(shareMessage);
    setCopiedRef(true);
    setTimeout(() => setCopiedRef(false), 2000);
  };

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
                <span className="text-[#848e9c]">First Trade Reward</span>
                <span className="font-mono font-semibold text-[#0ecb81]">+{BRT_FIRST_TRADE_BONUS} BRT</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#848e9c]">Per Trade Reward</span>
                <span className="font-mono font-semibold text-[#0ecb81]">+{BRT_PER_TRADE_BONUS} BRT</span>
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

      {/* Bitrate Link-Based Referral Program */}
      <section className="rounded-2xl border border-[#f0b90b]/40 bg-[#181a20] p-6 sm:p-8">
        <div className="flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
          <div className="max-w-2xl space-y-3">
            <div className="inline-flex items-center gap-2 rounded-full border border-[#0ecb81]/40 bg-[#0ecb81]/10 px-3 py-1 text-xs font-semibold text-[#0ecb81]">
              <Users className="h-3.5 w-3.5" /> Bitrate Referral Program • Link-Based
            </div>
            <h2 className="text-2xl font-extrabold text-[#eaecef]">
              Invite Friends & Earn{" "}
              <span className="text-[#f0b90b]">+{BRT_REFERRAL_BONUS.toLocaleString()} BRT</span> Per
              Signup
            </h2>
            <p className="text-xs leading-relaxed text-[#848e9c] sm:text-sm">
              Share your personal referral link below—no manual referral code typing required. When a
              friend opens your link and creates their Bitrate account with Google, your friend
              receives <strong className="text-[#eaecef]">{BRT_SIGNUP_BONUS.toLocaleString()} BRT</strong>{" "}
              immediately and you earn{" "}
              <strong className="text-[#f0b90b]">+{BRT_REFERRAL_BONUS.toLocaleString()} BRT</strong>{" "}
              automatically.
            </p>
          </div>

          <div className="w-full shrink-0 rounded-xl border border-[#2b3139] bg-[#0b0e11] p-4 lg:w-96">
            {account ? (
              <div className="space-y-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="flex items-center gap-1.5 text-[#848e9c]">
                    <Link2 className="h-3.5 w-3.5 text-[#f0b90b]" /> Your Referral Link
                  </span>
                  <span className="font-mono text-[11px] text-[#0ecb81]">UID {account.uid}</span>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={referralUrl}
                    aria-label="Your Bitrate referral link"
                    className="min-w-0 flex-1 rounded-lg border border-[#2b3139] bg-[#181a20] px-3 py-2 font-mono text-xs text-[#eaecef] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleCopyReferral}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-[#f0b90b] px-3.5 py-2 text-xs font-bold text-[#0b0e11] transition hover:bg-[#fcd535]"
                  >
                    {copiedRef ? (
                      <>
                        <Check className="h-3.5 w-3.5" /> Copied
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" /> Copy
                      </>
                    )}
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-2 pt-1 text-xs">
                  <div className="rounded-lg border border-[#2b3139] bg-[#181a20] px-3 py-2">
                    <div className="text-[11px] text-[#848e9c]">Friends Referred</div>
                    <div className="font-mono text-sm font-bold text-[#eaecef]">
                      {referralStats.referralCount}
                    </div>
                  </div>
                  <div className="rounded-lg border border-[#2b3139] bg-[#181a20] px-3 py-2">
                    <div className="text-[11px] text-[#848e9c]">Referral BRT Earned</div>
                    <div className="font-mono text-sm font-bold text-[#0ecb81]">
                      +{referralStats.totalEarnedBrt.toLocaleString()} BRT
                    </div>
                  </div>
                </div>
                {referralStats.referredUsers && referralStats.referredUsers.length > 0 && (
                  <div className="rounded-lg border border-[#2b3139] bg-[#181a20] p-3 space-y-2">
                    <div className="text-[11px] font-semibold uppercase tracking-wide text-[#848e9c]">
                      Invited Friends ({referralStats.referredUsers.length})
                    </div>
                    <div className="max-h-44 space-y-1.5 overflow-y-auto pr-1">
                      {referralStats.referredUsers.map((u) => (
                        <div
                          key={u.uid}
                          className="flex items-center justify-between gap-2 rounded-md border border-[#2b3139]/70 bg-[#0b0e11] px-2.5 py-1.5 text-xs"
                        >
                          <div className="min-w-0">
                            <div className="truncate font-semibold text-[#eaecef]">{u.name}</div>
                            <div className="text-[10px] text-[#848e9c]">
                              UID •••{u.uid.slice(-4)} ·{" "}
                              {new Date(u.joinedAt).toLocaleDateString()}
                            </div>
                          </div>
                          <span className="shrink-0 font-mono text-[11px] font-bold text-[#0ecb81]">
                            +{u.rewardBrt.toLocaleString()} BRT
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-3 text-center">
                <div className="text-xs text-[#848e9c]">
                  Sign in with Google to generate your instant personal referral link.
                </div>
                <button
                  type="button"
                  onClick={openWalletModal}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#f0b90b] px-4 py-2.5 text-xs font-bold text-[#0b0e11] transition hover:bg-[#fcd535]"
                >
                  Sign In to Get Your Link <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Token Key Highlights */}
      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[
          {
            icon: Gift,
            title: "Earn BRT Every Trade",
            desc: `Get 2,000 BRT on signup, +${BRT_FIRST_TRADE_BONUS} BRT on your first trade ($5+), and +${BRT_PER_TRADE_BONUS} BRT on every trade after.`,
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

      {/* Official Telegram Community */}
      <section className="rounded-2xl border border-[#229ED9]/40 bg-[#181a20] p-6 sm:p-8">
        <div className="flex flex-col items-start justify-between gap-5 sm:flex-row sm:items-center">
          <div className="flex items-start gap-3.5 max-w-2xl">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#229ED9]/15 text-[#229ED9]">
              <Send className="h-5 w-5" />
            </div>
            <div className="space-y-1.5">
              <h2 className="text-base font-bold text-[#eaecef] sm:text-lg">
                Join the Official Bitrate Telegram Community
              </h2>
              <p className="text-xs leading-relaxed text-[#848e9c] sm:text-sm">
                Connect with other early Bitrate traders, get official BRT launch announcements,
                share market insights and feature ideas, or report any issue directly in our Support
                topic.
              </p>
            </div>
          </div>
          <a
            href="https://t.me/+J6mQ4XE3Vi5mNTVl"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex shrink-0 items-center gap-2 rounded-xl bg-[#229ED9] px-5 py-3 text-sm font-bold text-white transition hover:bg-[#1e8ec4]"
          >
            <Send className="h-4 w-4" />
            Join the Community
          </a>
        </div>
      </section>
    </div>
  );
}
