"use client";

export function Sparkline({ prices, positive }: { prices?: number[]; positive: boolean }) {
  if (!prices || prices.length < 2) {
    return <div className="h-7 w-24 rounded bg-[#19202e]/50" />;
  }

  // Downsample to ~24 points for crisp SVG rendering
  const step = Math.max(1, Math.floor(prices.length / 24));
  const pts = prices.filter((_, idx) => idx % step === 0);
  if (pts.length < 2) return null;

  const min = Math.min(...pts);
  const max = Math.max(...pts);
  const span = max - min || 1;
  const width = 104;
  const height = 28;

  const coords = pts
    .map((val, i) => {
      const x = (i / (pts.length - 1)) * width;
      const y = height - ((val - min) / span) * (height - 4) - 2;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");

  const stroke = positive ? "#00c087" : "#f6465d";

  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} className="overflow-visible">
      <polyline fill="none" stroke={stroke} strokeWidth="1.75" strokeLinecap="round" points={coords} />
    </svg>
  );
}
