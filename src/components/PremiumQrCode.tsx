"use client";

import React, { useMemo } from "react";
import QRCode from "qrcode";

function isFinderCell(row: number, col: number, count: number): boolean {
  const inTopLeft = row < 7 && col < 7;
  const inTopRight = row < 7 && col >= count - 7;
  const inBottomLeft = row >= count - 7 && col < 7;
  return inTopLeft || inTopRight || inBottomLeft;
}

export function PremiumQrCode({
  value,
  size = 176,
}: {
  value: string;
  size?: number;
}) {
  const { count, dots, centerHoleHalf } = useMemo(() => {
    const qr = QRCode.create(value || "bitdeck", { errorCorrectionLevel: "H" });
    const n = qr.modules.size;
    const data = qr.modules.data;
    const holeHalf = Math.max(3, Math.floor(n * 0.145));
    const mid = (n - 1) / 2;

    const points: Array<{ r: number; c: number; right: boolean; down: boolean }> = [];
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        if (isFinderCell(r, c, n)) continue;
        // Excavate center square for Bitdeck emblem (safe with Error Correction H = 30%)
        if (Math.abs(r - mid) <= holeHalf && Math.abs(c - mid) <= holeHalf) continue;
        const on = Boolean(data[r * n + c]);
        if (!on) continue;

        const right =
          c + 1 < n &&
          !isFinderCell(r, c + 1, n) &&
          !(Math.abs(r - mid) <= holeHalf && Math.abs(c + 1 - mid) <= holeHalf) &&
          Boolean(data[r * n + (c + 1)]);
        const down =
          r + 1 < n &&
          !isFinderCell(r + 1, c, n) &&
          !(Math.abs(r + 1 - mid) <= holeHalf && Math.abs(c - mid) <= holeHalf) &&
          Boolean(data[(r + 1) * n + c]);

        points.push({ r, c, right, down });
      }
    }

    return { count: n, dots: points, centerHoleHalf: holeHalf };
  }, [value]);

  const pad = 2;
  const viewSize = count + pad * 2;
  const eyePositions: Array<[number, number]> = [
    [pad, pad],
    [pad + count - 7, pad],
    [pad, pad + count - 7],
  ];

  const badgeSize = centerHoleHalf * 1.48;
  const badgeXY = pad + (count - badgeSize) / 2;

  return (
    <div className="inline-flex rounded-2xl bg-white p-3.5 shadow-xl">
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${viewSize} ${viewSize}`}
        className="block select-none"
        role="img"
        aria-label="Crypto Deposit QR Code"
      >
        <rect x="0" y="0" width={viewSize} height={viewSize} fill="#ffffff" />

        {/* Organic rounded-dot QR data modules (Trust Wallet style) */}
        <g fill="#121418">
          {dots.map((d) => {
            const x = pad + d.c;
            const y = pad + d.r;
            return (
              <React.Fragment key={`${d.r}-${d.c}`}>
                <circle cx={x + 0.5} cy={y + 0.5} r={0.44} />
                {d.right && <rect x={x + 0.5} y={y + 0.09} width={1} height={0.82} />}
                {d.down && <rect x={x + 0.09} y={y + 0.5} width={0.82} height={1} />}
              </React.Fragment>
            );
          })}
        </g>

        {/* Smooth Squircle Finder Eyes */}
        {eyePositions.map(([ex, ey], idx) => (
          <g key={idx}>
            <rect
              x={ex + 0.5}
              y={ey + 0.5}
              width={6}
              height={6}
              rx={1.8}
              fill="none"
              stroke="#121418"
              strokeWidth={1}
            />
            <rect x={ex + 2} y={ey + 2} width={3} height={3} rx={0.95} fill="#121418" />
          </g>
        ))}

        {/* Centered Dark Squircle Bitrate Gold Emblem */}
        <g>
          <rect
            x={badgeXY - 0.5}
            y={badgeXY - 0.5}
            width={badgeSize + 1}
            height={badgeSize + 1}
            rx={badgeSize * 0.28}
            fill="#ffffff"
          />
          <rect
            x={badgeXY}
            y={badgeXY}
            width={badgeSize}
            height={badgeSize}
            rx={badgeSize * 0.24}
            fill="#121418"
          />
          {/* Bitrate Gold Diamond Emblem inside center badge */}
          <image
            href="/bitrate-logo.png"
            x={badgeXY + badgeSize * 0.14}
            y={badgeXY + badgeSize * 0.14}
            width={badgeSize * 0.72}
            height={badgeSize * 0.72}
            preserveAspectRatio="xMidYMid meet"
          />
        </g>
      </svg>
    </div>
  );
}
