import type { Metadata } from "next";

function formatCoinSlug(slug: string): string {
  return slug
    .split("-")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const safeId = encodeURIComponent(id.toLowerCase());
  const name = formatCoinSlug(id);
  return {
    title: `${name} Price, Chart & Live Spot Trading`,
    description: `Check live ${name} price, chart, and market stats and trade with Zero KYC and 0.08% fees on Bitrate Exchange (Bitrate DEX).`,
    alternates: {
      canonical: `https://www.bitratedex.com/coin/${safeId}`,
    },
  };
}

export default function CoinLayout({ children }: { children: React.ReactNode }) {
  return children;
}
