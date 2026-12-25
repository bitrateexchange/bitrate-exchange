import type { Metadata } from "next";
import { HomeLanding } from "@/components/HomeLanding";

export const metadata: Metadata = {
  title: {
    absolute: "Bitrate DEX — Bitrate Exchange | Zero-KYC Crypto Spot Exchange",
  },
  alternates: {
    canonical: "https://www.bitratedex.com/",
  },
};

export default function HomePage() {
  return <HomeLanding />;
}
