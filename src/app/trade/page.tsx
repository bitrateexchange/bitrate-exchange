import { Suspense } from "react";
import { TradeTerminal } from "@/components/TradeTerminal";

export default function TradePage() {
  return (
    <Suspense
      fallback={
        <div className="rounded-2xl border border-[#232c3d] bg-[#121722] p-8 text-center text-sm text-slate-400">
          Loading trading terminal...
        </div>
      }
    >
      <TradeTerminal />
    </Suspense>
  );
}
