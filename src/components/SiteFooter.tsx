"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";

/** Site footer for informational, markets, swap, wallet, and legal pages (hidden on /trade where LiveFooterTicker docks). */
export function SiteFooter() {
  const pathname = usePathname();
  if (pathname?.startsWith("/trade")) {
    return null;
  }

  return (
    <footer className="mt-10 border-t border-[#2b3139] bg-[#181a20]/60 py-6 text-xs text-[#848e9c]">
      <div className="mx-auto flex max-w-[1600px] flex-wrap items-center justify-between gap-4 px-4">
        <div className="flex items-center gap-2">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/bitrate-logo.png" alt="Bitrate" className="h-4 w-4 object-contain" />
          <span className="font-semibold text-[#eaecef]">Bitrate</span>
          <span>• Crypto-Only Spot Exchange • 0.08% Spot Fee • Zero KYC</span>
        </div>

        <nav className="flex flex-wrap items-center gap-5">
          <Link href="/markets" className="transition hover:text-[#f0b90b]">
            Markets
          </Link>
          <Link href="/trade" className="transition hover:text-[#f0b90b]">
            Spot Terminal
          </Link>
          <Link href="/swap" className="transition hover:text-[#f0b90b]">
            Swap
          </Link>
          <Link href="/about" className="transition hover:text-[#f0b90b]">
            About
          </Link>
          <Link href="/brt" className="transition hover:text-[#f0b90b]">
            BRT Token
          </Link>
          <Link href="/privacy" className="transition hover:text-[#f0b90b]">
            Privacy Policy
          </Link>
          <Link href="/terms" className="transition hover:text-[#f0b90b]">
            Terms of Service
          </Link>
        </nav>
      </div>
    </footer>
  );
}
