import { NextRequest, NextResponse } from "next/server";
import { getCached, setCached } from "@/lib/cache";

export interface NewsItem {
  id: string;
  title: string;
  summary: string;
  publishedAt: number;
  url: string;
  tags: string[];
}

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const symbol = (searchParams.get("symbol") || "").toUpperCase().replace(/[^A-Z0-9]/g, "");

  const cacheKey = "binance-square-news:v1";
  let allNews = await getCached<NewsItem[]>(cacheKey);

  if (!allNews) {
    try {
      const res = await fetch(
        "https://www.binance.com/bapi/composite/v4/friendly/pgc/feed/news/list?pageIndex=1&pageSize=20",
        {
          headers: { "User-Agent": "Mozilla/5.0", Accept: "application/json" },
          cache: "no-store",
        }
      );
      if (res.ok) {
        const json = (await res.json()) as {
          data?: {
            vos?: Array<{
              id?: string;
              title?: string;
              subTitle?: string;
              date?: number;
              webLink?: string;
              tradingPairsV2?: Array<{ code?: string }>;
            }>;
          };
        };
        const vos = json.data?.vos ?? [];
        allNews = vos
          .filter((v) => v.title)
          .map((v) => ({
            id: String(v.id ?? v.title),
            title: v.title ?? "",
            summary: v.subTitle ?? "",
            publishedAt: Number(v.date || Math.floor(Date.now() / 1000)),
            url: v.webLink || "https://www.binance.com/en/square/news",
            tags: (v.tradingPairsV2 ?? [])
              .map((p) => (p.code || "").toUpperCase())
              .filter(Boolean),
          }));
        if (allNews.length > 0) {
          await setCached(cacheKey, allNews, 120);
        }
      }
    } catch {
      allNews = [];
    }
  }

  const list = allNews ?? [];
  if (symbol) {
    const matched = list.filter(
      (n) =>
        n.tags.some((t) => t.startsWith(symbol)) ||
        n.title.toUpperCase().includes(symbol) ||
        n.summary.toUpperCase().includes(symbol)
    );
    const rest = list.filter((n) => !matched.includes(n));
    return NextResponse.json({ news: [...matched, ...rest].slice(0, 10) });
  }

  return NextResponse.json({ news: list.slice(0, 10) });
}
