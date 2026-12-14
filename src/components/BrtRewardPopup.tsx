"use client";

import React, { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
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
      className={`pointer-events-none absolute bottom-16 z-20 ${
        isLeft ? "-left-5 sm:-left-10 brt-boomer-left" : "-right-5 sm:-right-10 brt-boomer-right"
      }`}
      aria-hidden="true"
    >
      <svg
        viewBox="0 0 80 80"
        className={`h-16 w-16 drop-shadow-[0_8px_20px_rgba(240,185,11,0.4)] ${
          isLeft ? "" : "-scale-x-100"
        }`}
      >
        <path d="M52 24 L68 12" stroke="#fcd535" strokeWidth="2.5" strokeLinecap="round" />
        <path d="M56 32 L74 28" stroke="#0ecb81" strokeWidth="2.5" strokeLinecap="round" />
        <path d="M44 18 L52 4" stroke="#f6465d" strokeWidth="2.5" strokeLinecap="round" />
        <circle cx="67" cy="19" r="3" fill="#f0b90b" />
        <circle cx="59" cy="9" r="2.5" fill="#3b82f6" />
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
  const cardRef = useRef<HTMLDivElement | null>(null);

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
        // Aim diagonally up & across the front of the pop-up card
        const baseAngle = dirX > 0 ? -Math.PI * 0.28 : -Math.PI * 0.72;
        const angle = baseAngle + (Math.random() - 0.5) * 0.55;
        const speed = 8.5 + Math.random() * 11;
        const shapes: Array<ConfettiPiece["shape"]> = ["rect", "ribbon", "circle"];
        particles.push({
          x: originX,
          y: originY,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - Math.random() * 2.5,
          size: 6 + Math.random() * 6,
          color: CONFETTI_COLORS[Math.floor(Math.random() * CONFETTI_COLORS.length)],
          rotation: Math.random() * Math.PI * 2,
          vRot: (Math.random() - 0.5) * 0.26,
          shape: shapes[i % shapes.length],
          alpha: 1,
        });
      }
      if (particles.length > 320) {
        particles.splice(0, particles.length - 320);
      }
    };

    const fireTwinBoomers = (countPerSide: number) => {
      const rect = cardRef.current?.getBoundingClientRect();
      const w = window.innerWidth;
      const h = window.innerHeight;
      const leftX = rect ? rect.left + 8 : Math.max(24, w / 2 - Math.min(220, w * 0.42));
      const rightX = rect ? rect.right - 8 : Math.min(w - 24, w / 2 + Math.min(220, w * 0.42));
      const originY = rect ? rect.bottom - 94 : Math.min(h - 90, h * 0.62);

      spawnBurst(leftX, originY, 1, countPerSide);
      spawnBurst(rightX, originY, -1, countPerSide);
    };

    fireTwinBoomers(46);
    const secondTimer = window.setTimeout(() => fireTwinBoomers(38), 380);
    const loopTimer = window.setInterval(() => fireTwinBoomers(36), 1600);

    let rafId = 0;
    const tick = () => {
      ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);

      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.vx *= 0.988;
        p.vy = p.vy * 0.988 + 0.24;
        p.x += p.vx;
        p.y += p.vy;
        p.rotation += p.vRot;
        if (p.vy > 2.5) {
          p.alpha = Math.max(0, p.alpha - 0.013);
        }
        if (p.alpha <= 0 || p.y > window.innerHeight + 40) {
          particles.splice(i, 1);
          continue;
        }

        ctx.save();
        ctx.globalAlpha = p.alpha;
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rotation);
        ctx.fillStyle = p.color;
        if (p.shape === "circle") {
          ctx.beginPath();
          ctx.arc(0, 0, p.size * 0.44, 0, Math.PI * 2);
          ctx.fill();
        } else if (p.shape === "ribbon") {
          ctx.fillRect(-p.size * 0.85, -p.size * 0.24, p.size * 1.7, p.size * 0.48);
        } else {
          ctx.fillRect(-p.size * 0.48, -p.size * 0.48, p.size * 0.96, p.size * 0.96);
        }
        ctx.restore();
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);

    return () => {
      window.clearTimeout(secondTimer);
      window.clearInterval(loopTimer);
      cancelAnimationFrame(rafId);
      window.removeEventListener("resize", resize);
    };
  }, [showBrtWelcomeModal]);

  if (!showBrtWelcomeModal) return null;

  return (
    <>
      <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm animate-fadeIn">
        <div
          ref={cardRef}
          className="relative z-[70] w-full max-w-md rounded-xl border border-[#2b3139] bg-[#181a20] p-6 text-center shadow-2xl sm:p-7"
        >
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

          <div className="mx-auto flex items-center justify-center">
            <div className="relative flex h-16 w-16 items-center justify-center rounded-full border border-[#2b3139] bg-[#0b0e11]">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/bitrate-logo.png"
                alt="Bitrate Token (BRT)"
                className="h-10 w-10 object-contain"
              />
            </div>
          </div>

          <div className="mt-4 inline-flex items-center gap-1.5 rounded border border-[#2b3139] bg-[#0b0e11] px-2.5 py-1 text-xs font-semibold text-[#f0b90b]">
            <Sparkles className="h-3.5 w-3.5" /> Welcome Bonus Credited
          </div>

          <h2 className="mt-3 text-2xl font-extrabold tracking-tight text-[#eaecef] sm:text-3xl">
            You Received {BRT_SIGNUP_BONUS.toLocaleString()} BRT Tokens!
          </h2>

          <p className="mt-2.5 text-sm leading-relaxed text-[#848e9c]">
            Your Bitrate Spot wallet has been credited with{" "}
            <strong className="text-[#f0b90b]">2,000 BRT</strong>. Bitrate Token is currently in
            its <strong className="text-[#eaecef]">pre-launch phase ($0.00 value)</strong> ahead of
            our upcoming on-chain token launch.
          </p>

          <div className="mt-5 grid grid-cols-2 gap-3 rounded-xl border border-[#2b3139] bg-[#0b0e11] p-3.5 text-xs">
            <div>
              <div className="text-[#848e9c]">Balance Credited</div>
              <div className="mt-1 font-mono text-base font-bold text-[#f0b90b]">+2,000 BRT</div>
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

      {typeof document !== "undefined"
        ? createPortal(
            <canvas
              ref={canvasRef}
              className="pointer-events-none fixed inset-0 z-[9999] h-full w-full"
              aria-hidden="true"
            />,
            document.body
          )
        : null}
    </>
  );
}
