"use client";

import React, { useEffect, useRef } from "react";
import Link from "next/link";
import { ArrowRight, Sparkles, X } from "lucide-react";
import { BRT_SIGNUP_BONUS } from "@/lib/fees";
import { useWallet } from "./WalletContext";

interface ConfettiPiece {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  rotation: number;
  vRot: number;
  shape: "rect" | "circle" | "ribbon";
  alpha: number;
}

const CONFETTI_COLORS = ["#f0b90b", "#fcd535", "#0ecb81", "#3b82f6", "#f6465d", "#ffffff"];

function PartyBoomer({ side }: { side: "left" | "right" }) {
  const isLeft = side === "left";
  return (
    <div
      className={`pointer-events-none absolute top-14 z-10 hidden sm:block ${
        isLeft ? "-left-10 brt-boomer-left" : "-right-10 brt-boomer-right"
      }`}
      aria-hidden="true"
    >
      <svg
        viewBox="0 0 80 80"
        className={`h-16 w-16 drop-shadow-[0_8px_20px_rgba(240,185,11,0.35)] ${
          isLeft ? "" : "-scale-x-100"
        }`}
      >
        {/* Festive sparkle rays shooting inward (toward top-right in SVG space) */}
        <path d="M52 24 L68 12" stroke="#fcd535" strokeWidth="2.5" strokeLinecap="round" />
        <path d="M56 32 L74 28" stroke="#0ecb81" strokeWidth="2.5" strokeLinecap="round" />
        <path d="M44 18 L52 4" stroke="#f6465d" strokeWidth="2.5" strokeLinecap="round" />
        <circle cx="67" cy="19" r="3" fill="#f0b90b" />
        <circle cx="59" cy="9" r="2.5" fill="#3b82f6" />
        {/* Cone body pointing up-right toward the center token */}
        <path
          d="M14 66 L34 20 L60 46 Z"
          fill="#f0b90b"
          stroke="#fcd535"
          strokeWidth="2.5"
          strokeLinejoin="round"
        />
        <path d="M22 52 L44 30" stroke="#181a20" strokeWidth="4" strokeLinecap="round" />
        <path d="M28 58 L51 37" stroke="#0ecb81" strokeWidth="3.5" strokeLinecap="round" />
        <ellipse
          cx="47"
          cy="33"
          rx="18"
          ry="5.5"
          transform="rotate(45 47 33)"
          fill="#fcd535"
          stroke="#181a20"
          strokeWidth="1.5"
        />
      </svg>
    </div>
  );
}

export function BrtRewardPopup() {
  const { showBrtWelcomeModal, dismissBrtWelcomeModal } = useWallet();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!showBrtWelcomeModal) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const resize = () => {
      canvas.width = Math.floor(window.innerWidth * dpr);
      canvas.height = Math.floor(window.innerHeight * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener("resize", resize);

    const particles: ConfettiPiece[] = [];
    const spawnBurst = (originX: number, originY: number, dirX: number, count: number) => {
      for (let i = 0; i < count; i++) {
        const angle = (dirX > 0 ? -Math.PI * 0.36 : -Math.PI * 0.64) + (Math.random() - 0.5) * 0.72;
        const speed = 7 + Math.random() * 10;
        const shapes: Array<ConfettiPiece["shape"]> = ["rect", "ribbon", "circle"];
        particles.push({
          x: originX,
          y: originY,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - Math.random() * 2,
          size: 5 + Math.random() * 6,
          color: CONFETTI_COLORS[Math.floor(Math.random() * CONFETTI_COLORS.length)],
          rotation: Math.random() * Math.PI * 2,
          vRot: (Math.random() - 0.5) * 0.25,
          shape: shapes[i % shapes.length],
          alpha: 1,
        });
      }
    };

    const w = window.innerWidth;
    const h = window.innerHeight;
    const cardLeft = Math.max(24, w / 2 - Math.min(220, w * 0.42));
    const cardRight = Math.min(w - 24, w / 2 + Math.min(220, w * 0.42));
    const originY = Math.max(120, h * 0.46);

    spawnBurst(cardLeft, originY, 1, 46);
    spawnBurst(cardRight, originY, -1, 46);

    const secondTimer = window.setTimeout(() => {
      spawnBurst(cardLeft, originY - 20, 1, 28);
      spawnBurst(cardRight, originY - 20, -1, 28);
    }, 260);

    let rafId = 0;
    const start = performance.now();

    const tick = (now: number) => {
      const elapsed = now - start;
      ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);

      let alive = false;
      for (const p of particles) {
        p.vx *= 0.985;
        p.vy = p.vy * 0.985 + 0.28; // gravity arc
        p.x += p.vx;
        p.y += p.vy;
        p.rotation += p.vRot;
        if (elapsed > 1900) {
          p.alpha = Math.max(0, p.alpha - 0.025);
        }
        if (p.alpha <= 0 || p.y > window.innerHeight + 40) continue;
        alive = true;

        ctx.save();
        ctx.globalAlpha = p.alpha;
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rotation);
        ctx.fillStyle = p.color;
        if (p.shape === "circle") {
          ctx.beginPath();
          ctx.arc(0, 0, p.size * 0.42, 0, Math.PI * 2);
          ctx.fill();
        } else if (p.shape === "ribbon") {
          ctx.fillRect(-p.size * 0.8, -p.size * 0.22, p.size * 1.6, p.size * 0.44);
        } else {
          ctx.fillRect(-p.size * 0.45, -p.size * 0.45, p.size * 0.9, p.size * 0.9);
        }
        ctx.restore();
      }

      if (alive && elapsed < 3600) {
        rafId = requestAnimationFrame(tick);
      } else {
        ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
      }
    };

    rafId = requestAnimationFrame(tick);

    return () => {
      window.clearTimeout(secondTimer);
      cancelAnimationFrame(rafId);
      window.removeEventListener("resize", resize);
    };
  }, [showBrtWelcomeModal]);

  if (!showBrtWelcomeModal) return null;

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm animate-fadeIn">
      <canvas
        ref={canvasRef}
        className="pointer-events-none fixed inset-0 z-[65] h-full w-full"
        aria-hidden="true"
      />

      <div className="relative z-[70] w-full max-w-md rounded-2xl border border-[#f0b90b]/55 bg-[#181a20] p-6 text-center shadow-[0_0_55px_rgba(240,185,11,0.22)] sm:p-8">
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

        <div className="mx-auto flex items-center justify-center gap-3">
          <span className="brt-boomer-left inline-block text-2xl sm:hidden" aria-hidden="true">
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
          <span
            className="brt-boomer-right inline-block -scale-x-100 text-2xl sm:hidden"
            aria-hidden="true"
          >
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
