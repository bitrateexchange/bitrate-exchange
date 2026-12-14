import { NextResponse } from "next/server";
import { getCached, setCached } from "@/lib/cache";

const FALLBACK_RATES: Record<string, number> = {
  USD: 1,
  INR: 84.8,
  EUR: 0.95,
  GBP: 0.79,
  AED: 3.6725,
  JPY: 152.4,
  AUD: 1.56,
  CAD: 1.41,
  SGD: 1.35,
  TRY: 34.9,
  KRW: 1430,
  BRL: 6.05,
};

export async function GET() {
  const cached = await getCached<Record<string, number>>("fx:usd:rates");
  if (cached) {
    return NextResponse.json({ rates: cached, source: "cached" });
  }

  try {
    const res = await fetch("https://open.er-api.com/v6/latest/USD", { cache: "no-store" });
    if (res.ok) {
      const json = (await res.json()) as { rates?: Record<string, number> };
      if (json.rates && json.rates.INR) {
        const merged = { ...FALLBACK_RATES, ...json.rates, USD: 1 };
        await setCached("fx:usd:rates", merged, 3600);
        return NextResponse.json({ rates: merged, source: "live" });
      }
    }
  } catch {
    // Fall back to static rates
  }

  return NextResponse.json({ rates: FALLBACK_RATES, source: "fallback" });
}
