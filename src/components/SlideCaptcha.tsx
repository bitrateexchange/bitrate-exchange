"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { CheckCircle2, ChevronRight, RefreshCw, ShieldCheck } from "lucide-react";

interface SlideCaptchaProps {
  onVerified: (verified: boolean) => void;
  verified: boolean;
}

const TRACK_WIDTH = 280;
const HANDLE_SIZE = 38;
const MAX_OFFSET = TRACK_WIDTH - HANDLE_SIZE;
const TOLERANCE_PX = 10;

function randomTarget(): number {
  // Place puzzle notch comfortably between 42% and 84% of the track
  const min = Math.round(MAX_OFFSET * 0.42);
  const max = Math.round(MAX_OFFSET * 0.84);
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

export function SlideCaptcha({ onVerified, verified }: SlideCaptchaProps) {
  const [target, setTarget] = useState<number>(170);
  const [offset, setOffset] = useState<number>(0);
  const [dragging, setDragging] = useState(false);
  const [failed, setFailed] = useState(false);
  const startXRef = useRef<number>(0);
  const startOffsetRef = useRef<number>(0);
  const trackRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setTarget(randomTarget());
  }, []);

  const resetPuzzle = useCallback(() => {
    setDragging(false);
    setOffset(0);
    setFailed(false);
    setTarget(randomTarget());
    onVerified(false);
  }, [onVerified]);

  const getScale = () => {
    const w = trackRef.current?.getBoundingClientRect().width;
    return w && w > 0 ? TRACK_WIDTH / w : 1;
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (verified) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
    setFailed(false);
    startXRef.current = e.clientX;
    startOffsetRef.current = offset;
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging || verified) return;
    const dx = (e.clientX - startXRef.current) * getScale();
    const next = Math.max(0, Math.min(MAX_OFFSET, startOffsetRef.current + dx));
    setOffset(next);
  };

  const handlePointerUp = () => {
    if (!dragging || verified) return;
    setDragging(false);
    if (Math.abs(offset - target) <= TOLERANCE_PX) {
      setOffset(target);
      setFailed(false);
      onVerified(true);
    } else {
      setFailed(true);
      setOffset(0);
      setTimeout(() => setFailed(false), 1200);
    }
  };

  const pct = (offset / MAX_OFFSET) * 100;
  const targetPct = (target / TRACK_WIDTH) * 100;
  const piecePct = (offset / TRACK_WIDTH) * 100;

  return (
    <div className="rounded-xl border border-[#2b3139] bg-[#0b0e11] p-3 space-y-2.5 select-none">
      <div className="flex items-center justify-between text-[11px]">
        <span className="flex items-center gap-1.5 font-semibold text-[#eaecef]">
          {verified ? (
            <>
              <CheckCircle2 className="h-3.5 w-3.5 text-[#0ecb81]" />
              <span className="text-[#0ecb81]">Human Verified</span>
            </>
          ) : (
            <>
              <ShieldCheck className="h-3.5 w-3.5 text-[#f0b90b]" />
              <span>Security Verification</span>
            </>
          )}
        </span>
        {!verified && (
          <button
            type="button"
            onClick={resetPuzzle}
            aria-label="Refresh captcha"
            className="inline-flex items-center gap-1 text-[#848e9c] transition hover:text-[#eaecef]"
          >
            <RefreshCw className="h-3 w-3" /> New
          </button>
        )}
      </div>

      {/* Visual Puzzle Slot Row */}
      <div className="relative h-12 w-full overflow-hidden rounded-lg border border-[#2b3139] bg-gradient-to-r from-[#141920] via-[#1c232d] to-[#141920]">
        {/* Subtle grid pattern */}
        <div
          className="absolute inset-0 opacity-20"
          style={{
            backgroundImage:
              "linear-gradient(to right, #2b3139 1px, transparent 1px), linear-gradient(to bottom, #2b3139 1px, transparent 1px)",
            backgroundSize: "16px 16px",
          }}
        />
        {/* Target Notch */}
        <div
          className={`absolute top-1.5 h-9 w-[34px] rounded-md border-2 border-dashed transition-colors ${
            verified
              ? "border-[#0ecb81] bg-[#0ecb81]/20"
              : failed
                ? "border-[#f6465d] bg-[#f6465d]/15"
                : "border-[#f0b90b]/70 bg-[#0b0e11]/80"
          }`}
          style={{ left: `${targetPct}%` }}
        />
        {/* Moving Puzzle Piece */}
        <div
          className={`absolute top-1.5 flex h-9 w-[34px] items-center justify-center rounded-md border font-bold shadow-lg ${
            dragging ? "" : "transition-[left] duration-150"
          } ${
            verified
              ? "border-[#0ecb81] bg-[#0ecb81] text-[#0b0e11]"
              : failed
                ? "border-[#f6465d] bg-[#f6465d]/80 text-white"
                : "border-[#f0b90b] bg-[#f0b90b]/90 text-[#0b0e11]"
          }`}
          style={{ left: `${piecePct}%` }}
        >
          {verified ? <CheckCircle2 className="h-4 w-4" /> : <span className="text-[10px]">BR</span>}
        </div>
      </div>

      {/* Slider Track */}
      <div
        ref={trackRef}
        className={`relative h-10 w-full overflow-hidden rounded-lg border ${
          verified
            ? "border-[#0ecb81]/50 bg-[#0ecb81]/10"
            : failed
              ? "border-[#f6465d]/60 bg-[#f6465d]/10"
              : "border-[#2b3139] bg-[#181a20]"
        }`}
      >
        <div
          className={`absolute inset-y-0 left-0 ${dragging ? "" : "transition-[width] duration-150"} ${
            verified ? "bg-[#0ecb81]/20" : failed ? "bg-[#f6465d]/20" : "bg-[#f0b90b]/15"
          }`}
          style={{ width: `${Math.min(100, pct + (HANDLE_SIZE / TRACK_WIDTH) * 50)}%` }}
        />
        <div className="pointer-events-none flex h-full items-center justify-center text-[11px] font-medium text-[#848e9c]">
          {verified ? (
            <span className="text-[#0ecb81]">Verified — continue with Google below</span>
          ) : failed ? (
            <span className="text-[#f6465d]">Missed the slot — try again</span>
          ) : (
            <span>Slide to match the puzzle slot</span>
          )}
        </div>
        <div
          role="slider"
          aria-label="Slide to verify human"
          aria-valuemin={0}
          aria-valuemax={MAX_OFFSET}
          aria-valuenow={Math.round(offset)}
          tabIndex={0}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className={`absolute top-0 bottom-0 flex w-[38px] touch-none items-center justify-center rounded-md border ${
            dragging ? "cursor-grabbing" : verified ? "cursor-default" : "cursor-grab transition-[left] duration-150"
          } ${
            verified
              ? "border-[#0ecb81] bg-[#0ecb81] text-[#0b0e11]"
              : failed
                ? "border-[#f6465d] bg-[#f6465d] text-white"
                : "border-[#f0b90b] bg-[#f0b90b] text-[#0b0e11] hover:bg-[#fcd535]"
          }`}
          style={{ left: `calc(${pct}% * ${(MAX_OFFSET / TRACK_WIDTH).toFixed(4)})` }}
        >
          {verified ? <CheckCircle2 className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
        </div>
      </div>
    </div>
  );
}
