"use client";

import React from "react";
import Link from "next/link";
import { ArrowRight, Sparkles, X } from "lucide-react";
import { BRT_SIGNUP_BONUS } from "@/lib/fees";
import { useWallet } from "./WalletContext";

const CONFETTI_LEFT = [
  { x: "-70px", y: "-110px", r: "-40deg", color: "#f0b90b", delay: "0ms" },
  { x: "-115px", y: "-70px", r: "25deg", color: "#0ecb81", delay: "60ms" },
  { x: "-55px", y: "-145px", r: "50deg", color: "#fcd535", delay: "110ms" },
  { x: "-95px", y: "-30px", r: "-20deg", color: "#3b82f6", delay: "150ms" },
  { x: "-35px", y: "-95px", r: "70deg", color: "#f6465d", delay: "90ms" },
];

const CONFETTI_RIGHT = [
  { x: "70px", y: "-110px", r: "40deg", color: "#f0b90b", delay: "0ms" },
  { x: "115px", y: "-70px", r: "-25deg", color: "#0ecb81", delay: "60ms" },
  { x: "55px", y: "-145px", r: "-50deg", color: "#fcd535", delay: "110ms" },
  { x: "95px", y: "-30px", r: "20deg", color: "#3b82f6", delay: "150ms" },
  { x: "35px", y: "-95px", r: "-70deg", color: "#f6465d", delay: "90ms" },
];

function PartyBoomer({ side }: { side: "left" | "right" }) {
  const pieces = side === "left" ? CONFETTI_LEFT : CONFETTI_RIGHT;
  return (
    <div
      className={`pointer-events-none absolute top-10 hidden sm:block ${
        side === "left" ? "-left-4" : "-right-4"
      }`}
      aria-hidden="true"
    >
      <div className="relative flex h-20 w-20 items-center justify-center">
        {/* Confetti Particles */}
        {pieces.map((p, idx) => (
          <span
            key={idx}
            style={
              {
                "--tx": p.x,
                "--ty": p.y,
                "--tr": p.r,
                backgroundColor: p.color,
                animationDelay: p.delay,
              } as React.CSSProperties
            }
            className="brt-confetti absolute h-2.5 w-2.5 rounded-sm"
          />
        ))}
        {/* Party Popper Cone SVG */}
        <svg
          viewBox="0 0 64 64"
          className={`h-14 w-14 drop-shadow-[0_6px_16px_rgba(240,185,11,0.35)] ${
            side === "left" ? "-rotate-12" : "scale-x-[-1] -rotate-12"
          }`}
        >
          <path d="M12 52 L28 16 L48 36 Z" fill="#f0b90b" stroke="#fcd535" strokeWidth="2" />
          <path d="M18 39 L37 25" stroke="#181a20" strokeWidth="3.5" strokeLinecap="round" />
          <path d="M23 46 L42 31" stroke="#0ecb81" strokeWidth="3" strokeLinecap="round" />
          <circle cx="44" cy="14" r="3" fill="#0ecb81" />
          <circle cx="53" cy="24" r="2.5" fill="#f6465d" />
          <circle cx="36" cy="9" r="2.5" fill="#fcd535" />
        </svg>
      </div>
    </div>
  );
}

export function BrtRewardPopup() {
  const { showBrtWelcomeModal, dismissBrtWelcomeModal } = useWallet();

  if (!showBrtWelcomeModal) return null;

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm animate-fadeIn">
      <div className="relative w-full max-w-md rounded-2xl border border-[#f0b90b]/50 bg-[#181a20] p-6 text-center shadow-[0_0_50px_rgba(240,185,11,0.2)] sm:p-8">
        <PartyBoomer side="left" />
        <PartyBoomer side="right" />

        <button
          type="button"
          onClick={dismissBrtWelcomeModal}
          aria-label="Close reward popup"
          className="absolute right-4 top-4 rounded-lg p-1.5 text-[#848e9c] transition hover:bg-[#2b3139] hover:text-[#eaecef]"
        >
          <X className="h-4 w-4" />
        </button>

        {/* Mobile inline side boomers + Bitrate Coin emblem */}
        <div className="mx-auto flex items-center justify-center gap-4">
          <span className="text-2xl sm:hidden" aria-hidden="true">
            🎉
          </span>
          <div className="relative flex h-20 w-20 items-center justify-center rounded-full border-2 border-[#f0b90b]/60 bg-[#0b0e11] shadow-[0_0_28px_rgba(240,185,11,0.28)]">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/bitrate-logo.png"
              alt="Bitrate Token (BRT)"
              className="h-12 w-12 object-contain"
            />
          </div>
          <span className="text-2xl sm:hidden" aria-hidden="true">
            🎉
          </span>
        </div>

        <div className="mt-4 inline-flex items-center gap-1.5 rounded-full border border-[#f0b90b]/40 bg-[#f0b90b]/10 px-3 py-1 text-xs font-semibold text-[#f0b90b]">
          <Sparkles className="h-3.5 w-3.5" /> Welcome Bonus Credited
        </div>

        <h2 className="mt-3 text-2xl font-extrabold tracking-tight text-[#eaecef] sm:text-3xl">
          You Received {BRT_SIGNUP_BONUS.toLocaleString()} BRT Tokens!
        </h2>

        <p className="mt-2.5 text-sm leading-relaxed text-[#848e9c]">
          Your Bitrate Spot wallet has been credited with{" "}
          <strong className="text-[#f0b90b]">2,000 BRT</strong>. Bitrate Token is currently in its{" "}
          <strong className="text-[#eaecef]">pre-launch phase ($0.00 value)</strong> ahead of our
          upcoming on-chain token launch.
        </p>

        <div className="mt-5 grid grid-cols-2 gap-3 rounded-xl border border-[#2b3139] bg-[#0b0e11] p-3.5 text-xs">
          <div>
            <div className="text-[#848e9c]">Balance Credited</div>
            <div className="mt-1 font-mono text-base font-bold text-[#f0b90b]">
              +2,000 BRT
            </div>
          </div>
          <div>
            <div className="text-[#848e9c]">Status</div>
            <div className="mt-1 font-semibold text-[#0ecb81]">Pre-Launch ($0.00)</div>
          </div>
        </div>

        <div className="mt-6 flex flex-col gap-2.5 sm:flex-row">
          <Link
            href="/brt"
            onClick={dismissBrtWelcomeModal}
            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#f0b90b] px-4 py-3 text-sm font-bold text-[#0b0e11] transition hover:bg-[#fcd535]"
          >
            Explore BRT Token <ArrowRight className="h-4 w-4" />
          </Link>
          <Link
            href="/wallet"
            onClick={dismissBrtWelcomeModal}
            className="inline-flex flex-1 items-center justify-center rounded-xl border border-[#2b3139] bg-[#1e2329] px-4 py-3 text-sm font-semibold text-[#eaecef] transition hover:border-[#f0b90b] hover:text-[#f0b90b]"
          >
            Go to Wallet
          </Link>
        </div>
      </div>
    </div>
  );
}
