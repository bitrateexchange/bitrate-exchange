import type { MetadataRoute } from "next";

const TOP_COIN_IDS = [
  "bitcoin",
  "ethereum",
  "tether",
  "binancecoin",
  "solana",
  "ripple",
  "usd-coin",
  "cardano",
  "dogecoin",
  "tron",
  "avalanche-2",
  "chainlink",
  "polkadot",
  "uniswap",
  "aave",
  "arbitrum",
  "pepe",
  "shiba-inu",
  "litecoin",
  "sui",
  "toncoin",
  "hyperliquid",
];

export default function sitemap(): MetadataRoute.Sitemap {
  const base = "https://www.bitratedex.com";
  const now = new Date();

  const coreRoutes: MetadataRoute.Sitemap = [
    { url: `${base}/`, lastModified: now, changeFrequency: "hourly", priority: 1.0 },
    { url: `${base}/markets`, lastModified: now, changeFrequency: "always", priority: 0.95 },
    { url: `${base}/trade`, lastModified: now, changeFrequency: "always", priority: 0.95 },
    { url: `${base}/swap`, lastModified: now, changeFrequency: "daily", priority: 0.9 },
    { url: `${base}/zero-kyc-crypto-exchange`, lastModified: now, changeFrequency: "weekly", priority: 0.9 },
    { url: `${base}/brt`, lastModified: now, changeFrequency: "daily", priority: 0.85 },
    { url: `${base}/wallet`, lastModified: now, changeFrequency: "weekly", priority: 0.8 },
    { url: `${base}/about`, lastModified: now, changeFrequency: "monthly", priority: 0.7 },
    { url: `${base}/privacy`, lastModified: now, changeFrequency: "yearly", priority: 0.4 },
    { url: `${base}/terms`, lastModified: now, changeFrequency: "yearly", priority: 0.4 },
  ];

  const coinRoutes: MetadataRoute.Sitemap = TOP_COIN_IDS.map((id) => ({
    url: `${base}/coin/${id}`,
    lastModified: now,
    changeFrequency: "hourly",
    priority: 0.8,
  }));

  return [...coreRoutes, ...coinRoutes];
}
