"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";

export function CoinIcon({
  src,
  symbol,
  size = 24,
}: {
  src?: string;
  symbol: string;
  size?: number;
}) {
  const candidates = useMemo(() => {
    const cleanSym = (symbol || "").replace(/[^a-zA-Z0-9]/g, "");
    const upper = cleanSym.toUpperCase();
    const list: string[] = [];

    const isCustomNonCg = Boolean(src && !src.includes("coingecko.com"));

    if (upper === "BRT") {
      list.push("/bitrate-logo.png");
    }
    if (isCustomNonCg && src) {
      list.push(src);
    }
    if (!isCustomNonCg && src && !src.includes("assets.coingecko.com/coins/images/2/")) {
      list.push(src);
    }
    if (upper) {
      list.push(`https://bin.bnbstatic.com/static/assets/logos/${upper}.png`);
    }
    return Array.from(new Set(list));
  }, [src, symbol]);

  const candidatesKey = candidates.join("|");
  const [attemptIdx, setAttemptIdx] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const imgRef = useRef<HTMLImageElement | null>(null);

  useEffect(() => {
    setAttemptIdx(0);
    setLoaded(false);
  }, [candidatesKey]);

  const activeSrc = candidates[attemptIdx];

  useEffect(() => {
    const el = imgRef.current;
    if (el && el.complete && el.naturalWidth > 0) {
      setLoaded(true);
    }
  }, [activeSrc]);

  const label = (symbol || "?").slice(0, 2).toUpperCase();

  return (
    <span
      style={{ width: size, height: size, fontSize: Math.max(9, Math.floor(size * 0.4)) }}
      className="relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-[#2b3139] font-bold text-[#f0b90b]"
    >
      {(!activeSrc || !loaded) && <span>{label}</span>}
      {activeSrc && (
        /* eslint-disable-next-line @next/next/no-img-element */
        <img
          key={activeSrc}
          ref={imgRef}
          src={activeSrc}
          alt={symbol}
          width={size}
          height={size}
          loading="eager"
          decoding="async"
          referrerPolicy="no-referrer"
          onLoad={() => setLoaded(true)}
          onError={() => {
            setLoaded(false);
            setAttemptIdx((i) => i + 1);
          }}
          style={{ width: size, height: size }}
          className={`absolute inset-0 h-full w-full rounded-full object-cover transition-opacity duration-150 ${
            loaded ? "opacity-100" : "opacity-0"
          }`}
        />
      )}
    </span>
  );
}
