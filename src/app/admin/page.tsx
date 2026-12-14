"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Activity,
  ArrowUpRight,
  CheckCircle2,
  Database,
  Lock,
  LogOut,
  RefreshCw,
  ShieldCheck,
  Users,
  Zap,
} from "lucide-react";
import { formatUsd, shortenAddress } from "@/lib/format";

interface TreasurySummary {
  coldSafeTarget: string | null;
  ownerProfitWallet: string | null;
  hotOnChainBalances?: Record<string, number>;
  exposures?: Array<{
    symbol: string;
    userOwed: number;
    hotHeld: number;
    coldHeld: number;
    totalCustody: number;
    unhedgedDelta: number;
    unhedgedDeltaUsd: number;
    priceUsd: number;
  }>;
  watermarks?: {
    lowUsd: number;
    targetUsd: number;
    highUsd: number;
    directColdUsd: number;
    autoWithdrawMaxUsd: number;
  };
  recentHedgeExecutions?: Array<{
    id: string;
    assetSymbol: string;
    networkId: string;
    direction: string;
    notionalUsd: number;
    soldSymbol: string;
    soldAmount: number;
    boughtSymbol: string;
    boughtAmount: number;
    txHash: string | null;
    gasPaidUsd: number;
    createdAt: number;
  }>;
  custodyStatus: {
    chainMode: "mainnet" | "testnet";
    turnkeyConfigured: boolean;
    turnkeyHotSignerReady: boolean;
    hotWalletAddress: string | null;
    alchemyWebhookConfigured: boolean;
    alchemyAutoWatchConfigured: boolean;
    coldSafeConfigured: boolean;
    ownerProfitConfigured?: boolean;
    zeroxConfigured?: boolean;
  };
  treasuryBalances: Record<string, number>;
  userLiabilities: Record<string, number>;
  metrics: {
    totalUsers: number;
    totalTrades: number;
    openLimitOrders: number;
    filledLimitOrders: number;
    pendingDepositsSweepCount: number;
    pendingWithdrawalsCount: number;
    cumulativeSpotFeesUsd: number;
    cumulativeWithdrawFeesUsd: number;
    totalGasPaidUsd: number;
    netGasMarginUsd: number;
  };
  recentDeposits: Array<{
    id: number;
    uid: string;
    txHash: string;
    networkId: string;
    symbol: string;
    amount: number;
    usdValue: number;
    sweepStatus: string;
    sweepTxHash: string | null;
    sweepGasPaidUsd: number;
    createdAt: number;
  }>;
  recentWithdrawals: Array<{
    id: string;
    uid: string;
    symbol: string;
    networkId: string;
    toAddress: string;
    amount: number;
    feeAmount: number;
    feeUsd: number;
    gasPaidUsd: number;
    custodyTier: string;
    txHash: string | null;
    status: string;
    createdAt: number;
  }>;
  recentTrades: Array<{
    id: string;
    uid: string;
    side: string;
    sellSymbol: string;
    sellAmount: number;
    buySymbol: string;
    buyAmount: number;
    priceUsd: number;
    feeUsd: number;
    chainName: string;
    createdAt: number;
  }>;
  recentGasLogs: Array<{
    id: number;
    actionType: string;
    networkId: string;
    txHash: string | null;
    gasPaidNative: number;
    gasPaidUsd: number;
    referenceId: string;
    createdAt: number;
  }>;
}

export default function AdminTreasuryPage() {
  const [summary, setSummary] = useState<TreasurySummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [secretInput, setSecretInput] = useState("");
  const [authError, setAuthError] = useState<string | null>(null);
  const [actionBanner, setActionBanner] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const loadSummary = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/treasury", { cache: "no-store" });
      if (res.status === 401) {
        setSummary(null);
        return;
      }
      if (!res.ok) {
        const j = (await res.json()) as { error?: string };
        setAuthError(j.error || "Unable to load treasury data.");
        return;
      }
      setSummary((await res.json()) as TreasurySummary);
      setAuthError(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSummary();
  }, [loadSummary]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setBusy(true);
    try {
      const res = await fetch("/api/admin/treasury", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "login", secret: secretInput }),
      });
      const j = (await res.json()) as TreasurySummary & { error?: string };
      if (!res.ok) {
        setAuthError(j.error || "Invalid ADMIN_API_SECRET.");
        return;
      }
      setSecretInput("");
      setSummary(j);
    } finally {
      setBusy(false);
    }
  };

  const handleLogout = async () => {
    await fetch("/api/admin/treasury", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "logout" }),
    });
    setSummary(null);
  };

  const runAction = async (payload: Record<string, unknown>, okMessage: string) => {
    setBusy(true);
    setActionBanner(null);
    setAuthError(null);
    try {
      const res = await fetch("/api/admin/treasury", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const j = (await res.json()) as {
        error?: string;
        filledCount?: number;
        sweptCount?: number;
        syncedCount?: number;
        skippedReason?: string;
        swept?: { amount: number; symbol: string; destination: string; txHash: string };
        summary?: TreasurySummary;
      };
      if (!res.ok) {
        setAuthError(j.error || "Action failed.");
        return;
      }
      if (j.summary) setSummary(j.summary);
      if (payload.action === "match_all_orders") {
        setActionBanner(`Limit Order Matcher ran: ${j.filledCount ?? 0} order(s) filled.`);
      } else if (payload.action === "auto_sweep_deposits") {
        setActionBanner(
          j.skippedReason
            ? j.skippedReason
            : `Turnkey Auto-Sweeper ran: ${j.sweptCount ?? 0} deposit(s) swept on-chain.`
        );
      } else if (payload.action === "sync_alchemy_addresses") {
        setActionBanner(
          j.skippedReason
            ? j.skippedReason
            : `Synced ${j.syncedCount ?? 0} user EVM address(es) to Alchemy Address Activity Webhook.`
        );
      } else if (payload.action === "sweep_treasury_profit" && j.swept) {
        setActionBanner(
          `Swept ${j.swept.amount} ${j.swept.symbol} profit to ${shortenAddress(j.swept.destination, 5)} (Tx ${shortenAddress(j.swept.txHash, 6)}).`
        );
      } else {
        setActionBanner(okMessage);
      }
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="mx-auto max-w-md py-16">
        <div className="rounded-xl border border-[#2b3139] bg-[#181a20] p-6 text-center text-sm text-[#848e9c]">
          Checking Founder Treasury session...
        </div>
      </div>
    );
  }

  if (!summary) {
    return (
      <div className="mx-auto max-w-md py-12">
        <form
          onSubmit={handleLogin}
          className="space-y-4 rounded-2xl border border-[#2b3139] bg-[#181a20] p-6 shadow-xl"
        >
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-[#2b3139] bg-[#121418]">
              <Lock className="h-5 w-5 text-[#f0b90b]" />
            </div>
            <div>
              <h1 className="text-base font-bold text-[#eaecef]">Bitrate Founder Treasury</h1>
              <p className="text-xs text-[#848e9c]">
                Enter ADMIN_API_SECRET from your .env.local / Vercel secrets
              </p>
            </div>
          </div>

          {authError && (
            <div className="rounded border border-[#f6465d]/40 bg-[#f6465d]/10 px-3 py-2 text-xs text-[#f6465d]">
              {authError}
            </div>
          )}

          <div>
            <label className="mb-1.5 block text-xs font-medium text-[#848e9c]">
              Admin Treasury Secret
            </label>
            <input
              type="password"
              value={secretInput}
              onChange={(e) => setSecretInput(e.target.value)}
              placeholder="Paste ADMIN_API_SECRET..."
              required
              className="w-full rounded-lg border border-[#2b3139] bg-[#0b0e11] px-3 py-2.5 font-mono text-xs text-[#eaecef] focus:border-[#f0b90b] focus:outline-none"
            />
          </div>

          <button
            type="submit"
            disabled={busy}
            className="w-full rounded-lg bg-[#f0b90b] py-2.5 text-sm font-bold text-[#0b0e11] transition hover:bg-[#fcd535] disabled:opacity-50"
          >
            {busy ? "Verifying..." : "Unlock Treasury Dashboard"}
          </button>
        </form>
      </div>
    );
  }

  const allCoins = Array.from(
    new Set([...Object.keys(summary.treasuryBalances), ...Object.keys(summary.userLiabilities)])
  ).sort();
  const safeConfigured =
    Boolean(summary.coldSafeTarget) &&
    summary.coldSafeTarget !== "0x0000000000000000000000000000000000000000";

  return (
    <div className="mx-auto max-w-[1400px] space-y-5 py-2">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#2b3139] bg-[#181a20] p-5">
        <div>
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-[#f0b90b]" />
            <h1 className="text-lg font-bold text-[#eaecef]">
              Bitrate Founder Treasury &amp; Risk Engine
            </h1>
            <span className="rounded bg-[#0ecb81]/15 px-2 py-0.5 text-[11px] font-semibold text-[#0ecb81]">
              Neon Postgres Live
            </span>
          </div>
          <p className="mt-1 text-xs text-[#848e9c]">
            Proof-of-Reserve Monitor, 0.08% Spot Fee Revenue, Delta-Neutral Hedger &amp; Cross-Chain Rebalancer
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => void runAction({ action: "match_all_orders" }, "Matcher finished.")}
            className="flex items-center gap-1.5 rounded-lg bg-[#f0b90b] px-3.5 py-2 text-xs font-bold text-[#0b0e11] transition hover:bg-[#fcd535] disabled:opacity-50"
          >
            <Zap className="h-3.5 w-3.5" /> Match Limits ({summary.metrics.openLimitOrders})
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              void runAction({ action: "auto_sweep_deposits" }, "Auto-sweep complete.")
            }
            className="flex items-center gap-1.5 rounded-lg border border-[#f0b90b]/40 bg-[#f0b90b]/10 px-3 py-2 text-xs font-bold text-[#f0b90b] transition hover:bg-[#f0b90b]/20 disabled:opacity-50"
          >
            Auto-Sweep ({summary.metrics.pendingDepositsSweepCount})
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              void runAction({ action: "run_auto_hedger" }, "Delta-neutral auto-hedger finished.")
            }
            className="flex items-center gap-1.5 rounded-lg border border-[#0ecb81]/40 bg-[#0ecb81]/10 px-3 py-2 text-xs font-bold text-[#0ecb81] transition hover:bg-[#0ecb81]/20 disabled:opacity-50"
          >
            Run Auto-Hedger
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              void runAction({ action: "rebalance_hot_chains" }, "Cross-chain L2 rebalance complete.")
            }
            className="flex items-center gap-1.5 rounded-lg border border-[#2b3139] bg-[#1e2329] px-3 py-2 text-xs font-semibold text-[#eaecef] hover:border-[#f0b90b] disabled:opacity-50"
          >
            Bridge L2s
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              void runAction({ action: "rebalance_hot_to_cold" }, "Overflow rebalance check complete.")
            }
            className="flex items-center gap-1.5 rounded-lg border border-[#2b3139] bg-[#1e2329] px-3 py-2 text-xs font-semibold text-[#eaecef] hover:border-[#f0b90b] disabled:opacity-50"
          >
            Overflow → Cold
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              void runAction({ action: "sync_alchemy_addresses" }, "Synced addresses to Alchemy.")
            }
            className="flex items-center gap-1.5 rounded-lg border border-[#2b3139] bg-[#1e2329] px-3 py-2 text-xs font-semibold text-[#eaecef] hover:border-[#f0b90b] disabled:opacity-50"
          >
            Sync Alchemy Addresses
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void loadSummary()}
            className="flex items-center gap-1.5 rounded-lg border border-[#2b3139] bg-[#1e2329] px-3 py-2 text-xs font-semibold text-[#eaecef] hover:border-[#f0b90b]"
          >
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </button>
          <button
            type="button"
            onClick={() => void handleLogout()}
            className="flex items-center gap-1.5 rounded-lg border border-[#2b3139] bg-[#1e2329] px-3 py-2 text-xs font-semibold text-[#f6465d] hover:border-[#f6465d]"
          >
            <LogOut className="h-3.5 w-3.5" /> Lock
          </button>
        </div>
      </div>

      {actionBanner && (
        <div className="flex items-center gap-2 rounded-lg border border-[#0ecb81]/40 bg-[#0ecb81]/10 px-4 py-2.5 text-xs font-medium text-[#0ecb81]">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          {actionBanner}
        </div>
      )}

      {authError && (
        <div className="rounded-lg border border-[#f6465d]/40 bg-[#f6465d]/10 px-4 py-2.5 text-xs text-[#f6465d]">
          {authError}
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-[#2b3139] bg-[#181a20] p-4">
          <div className="flex items-center justify-between text-xs text-[#848e9c]">
            <span>Registered Users</span>
            <Users className="h-4 w-4 text-[#f0b90b]" />
          </div>
          <div className="mt-2 text-2xl font-bold text-[#eaecef] tabular-nums">
            {summary.metrics.totalUsers}
          </div>
          <div className="mt-1 text-[11px] text-[#848e9c]">Google OAuth + Dedicated UIDs</div>
        </div>

        <div className="rounded-xl border border-[#2b3139] bg-[#181a20] p-4">
          <div className="flex items-center justify-between text-xs text-[#848e9c]">
            <span>Cumulative 0.08% Spot Fees</span>
            <ArrowUpRight className="h-4 w-4 text-[#0ecb81]" />
          </div>
          <div className="mt-2 text-2xl font-bold text-[#0ecb81] tabular-nums">
            {formatUsd(summary.metrics.cumulativeSpotFeesUsd)}
          </div>
          <div className="mt-1 text-[11px] text-[#848e9c]">
            {summary.metrics.totalTrades} total Spot &amp; Swap executions
          </div>
        </div>

        <div className="rounded-xl border border-[#2b3139] bg-[#181a20] p-4">
          <div className="flex items-center justify-between text-xs text-[#848e9c]">
            <span>Limit Order Engine</span>
            <Activity className="h-4 w-4 text-[#f0b90b]" />
          </div>
          <div className="mt-2 text-2xl font-bold text-[#eaecef] tabular-nums">
            {summary.metrics.openLimitOrders}{" "}
            <span className="text-sm font-normal text-[#848e9c]">open</span> /{" "}
            <span className="text-[#0ecb81]">{summary.metrics.filledLimitOrders}</span>{" "}
            <span className="text-sm font-normal text-[#848e9c]">filled</span>
          </div>
          <div className="mt-1 text-[11px] text-[#848e9c]">Server-verified live price fills</div>
        </div>

        <div className="rounded-xl border border-[#2b3139] bg-[#181a20] p-4">
          <div className="flex items-center justify-between text-xs text-[#848e9c]">
            <span>Gas &amp; Sweep Margin</span>
            <Database className="h-4 w-4 text-[#f0b90b]" />
          </div>
          <div className="mt-2 text-2xl font-bold text-[#0ecb81] tabular-nums">
            {formatUsd(summary.metrics.netGasMarginUsd)}
          </div>
          <div className="mt-1 text-[11px] text-[#848e9c]">
            Collected {formatUsd(summary.metrics.cumulativeWithdrawFeesUsd)} • Chain Gas Paid{" "}
            {formatUsd(summary.metrics.totalGasPaidUsd)}
          </div>
        </div>
      </div>

      {/* Step-5 Custody Readiness Matrix */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[
          {
            label: "Chain Environment",
            ok: true,
            val: summary.custodyStatus.chainMode === "mainnet" ? "MAINNET LIVE" : "TESTNET MODE",
          },
          {
            label: `Cold Safe ($${(summary.watermarks?.directColdUsd ?? 25000).toLocaleString()}+ / Overflow)`,
            ok: safeConfigured,
            val: safeConfigured ? shortenAddress(summary.coldSafeTarget!, 5) : "Missing Safe",
          },
          {
            label: "Owner Profit Wallet (#3)",
            ok: Boolean(summary.custodyStatus.ownerProfitConfigured),
            val: summary.ownerProfitWallet
              ? shortenAddress(summary.ownerProfitWallet, 5)
              : "Add OWNER_PROFIT_WALLET_ADDRESS",
          },
          {
            label: "Turnkey HD Wallets",
            ok: summary.custodyStatus.turnkeyConfigured,
            val: summary.custodyStatus.turnkeyConfigured ? "Active (Multi-Chain)" : "Needs API Keys",
          },
          {
            label: "Hot MPC Auto-Payout",
            ok: summary.custodyStatus.turnkeyHotSignerReady,
            val: summary.custodyStatus.hotWalletAddress
              ? shortenAddress(summary.custodyStatus.hotWalletAddress, 5)
              : "Needs Hot Address",
          },
          {
            label: "0x DEX Auto-Rebalance",
            ok: Boolean(summary.custodyStatus.zeroxConfigured),
            val: summary.custodyStatus.zeroxConfigured
              ? summary.custodyStatus.chainMode === "mainnet"
                ? "Active on Mainnet"
                : "Ready (Mainnet Only)"
              : "Needs ZEROX_API_KEY",
          },
          {
            label: "Alchemy Deposit Webhook",
            ok: summary.custodyStatus.alchemyWebhookConfigured,
            val: summary.custodyStatus.alchemyWebhookConfigured
              ? summary.custodyStatus.alchemyAutoWatchConfigured
                ? "Auto-Watch Active"
                : "Signed (Add Auth Token)"
              : "Needs Signing Key",
          },
        ].map((item) => (
          <div
            key={item.label}
            className="rounded-xl border border-[#2b3139] bg-[#181a20] px-3.5 py-2.5 text-xs"
          >
            <div className="text-[11px] text-[#848e9c]">{item.label}</div>
            <div className={`mt-1 font-bold ${item.ok ? "text-[#0ecb81]" : "text-amber-400"}`}>
              {item.val}
            </div>
          </div>
        ))}
      </div>

      {/* Proof-of-Reserve & Treasury Fee Table */}
      <div className="rounded-xl border border-[#2b3139] bg-[#181a20] p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-[#eaecef]">
              BITRATE_TREASURY Revenue vs. User Spot Liabilities
            </h2>
            <p className="mt-0.5 text-xs text-[#848e9c]">
              Every Spot Buy/Sell/Swap fee (0.01%) and fixed Send Crypto fee reserve is credited to
              BITRATE_TREASURY. Sweep pure profit straight into your personal Owner Profit Wallet (#3).
            </p>
          </div>
          {!summary.custodyStatus.ownerProfitConfigured && (
            <span className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-1 text-[11px] text-amber-300">
              Add OWNER_PROFIT_WALLET_ADDRESS in .env.local to enable 1-click Profit Sweep
            </span>
          )}
        </div>

        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[#2b3139] text-[#848e9c]">
                <th className="py-2">Asset</th>
                <th className="py-2 text-right">Bitrate Treasury Revenue</th>
                <th className="py-2 text-right">Total User Balances Owed</th>
                <th className="py-2 text-right">Hot MPC On-Chain (ERC20)</th>
                <th className="py-2 text-right">Minimum Vault Backing Needed</th>
                <th className="py-2 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#2b3139]/60">
              {allCoins.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-6 text-center text-[#848e9c]">
                    No Spot ledger balances recorded yet.
                  </td>
                </tr>
              ) : (
                allCoins.map((sym) => {
                  const rev = summary.treasuryBalances[sym] ?? 0;
                  const liab = summary.userLiabilities[sym] ?? 0;
                  const hotLive = summary.hotOnChainBalances?.[sym];
                  const canSweepProfit =
                    rev > 0 && Boolean(summary.custodyStatus.ownerProfitConfigured);
                  return (
                    <tr key={sym}>
                      <td className="py-2.5 font-bold text-[#eaecef]">{sym}</td>
                      <td className="py-2.5 text-right font-mono font-semibold text-[#0ecb81]">
                        {rev.toFixed(6)}
                      </td>
                      <td className="py-2.5 text-right font-mono text-[#eaecef]">
                        {liab.toFixed(6)}
                      </td>
                      <td className="py-2.5 text-right font-mono text-[#848e9c]">
                        {typeof hotLive === "number" ? (
                          <span className={hotLive < liab ? "text-amber-400" : "text-[#0ecb81]"}>
                            {hotLive.toFixed(6)}
                          </span>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td className="py-2.5 text-right font-mono text-[#f0b90b]">
                        {(rev + liab).toFixed(6)}
                      </td>
                      <td className="py-2.5 text-right">
                        {canSweepProfit ? (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              void runAction(
                                {
                                  action: "sweep_treasury_profit",
                                  symbol: sym,
                                  networkId: "erc20",
                                },
                                `Swept ${sym} profit to Owner Profit Wallet.`
                              )
                            }
                            className="rounded bg-[#f0b90b]/20 px-2.5 py-1 text-[11px] font-semibold text-[#f0b90b] hover:bg-[#f0b90b]/30 disabled:opacity-50"
                          >
                            Sweep Profit
                          </button>
                        ) : (
                          <span className="text-[11px] text-[#848e9c]">
                            {rev > 0 ? "Set Profit Wallet" : "—"}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Delta-Neutral Exposure & Auto-Hedger */}
      {(summary.exposures?.length || summary.recentHedgeExecutions?.length) ? (
        <div className="grid gap-5 lg:grid-cols-2">
          <div className="rounded-xl border border-[#2b3139] bg-[#181a20] p-5">
            <div className="mb-3 flex items-center justify-between">
              <div>
                <h2 className="text-sm font-bold text-[#eaecef]">
                  Delta-Neutral Exposure (Assets vs. Liabilities)
                </h2>
                <p className="text-[11px] text-[#848e9c]">
                  Auto-hedger fires when net unhedged exposure hits $100+
                </p>
              </div>
              <span className="rounded border border-[#2b3139] bg-[#0b0e11] px-2 py-0.5 text-[10px] font-semibold text-[#f0b90b]">
                Float Target ${summary.watermarks?.targetUsd?.toLocaleString() ?? "2,000"}
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#2b3139] text-[#848e9c]">
                  <tr>
                    <th className="pb-2">Asset</th>
                    <th className="pb-2 text-right">User Owed</th>
                    <th className="pb-2 text-right">Hot + Cold</th>
                    <th className="pb-2 text-right">Unhedged Delta</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#2b3139]/60 font-mono">
                  {(summary.exposures ?? []).map((ex) => (
                    <tr key={ex.symbol}>
                      <td className="py-2 font-sans font-bold text-[#eaecef]">{ex.symbol}</td>
                      <td className="py-2 text-right text-[#eaecef]">{ex.userOwed.toFixed(4)}</td>
                      <td className="py-2 text-right text-[#0ecb81]">
                        {ex.totalCustody.toFixed(4)}
                      </td>
                      <td
                        className={`py-2 text-right font-semibold ${
                          Math.abs(ex.unhedgedDeltaUsd) >= 100
                            ? "text-[#f0b90b]"
                            : "text-[#848e9c]"
                        }`}
                      >
                        {ex.unhedgedDelta >= 0 ? "+" : ""}
                        {ex.unhedgedDelta.toFixed(4)} ({formatUsd(ex.unhedgedDeltaUsd)})
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="rounded-xl border border-[#2b3139] bg-[#181a20] p-5">
            <h2 className="text-sm font-bold text-[#eaecef]">Recent Auto-Hedge Swaps (0x L2)</h2>
            <div className="mt-3 space-y-2">
              {!summary.recentHedgeExecutions || summary.recentHedgeExecutions.length === 0 ? (
                <div className="py-6 text-center text-xs text-[#848e9c]">
                  No on-chain delta hedges executed yet (fires when exposure &ge; $100).
                </div>
              ) : (
                summary.recentHedgeExecutions.map((h) => (
                  <div
                    key={h.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#2b3139] bg-[#0b0e11] p-3 text-xs"
                  >
                    <div>
                      <div className="font-semibold text-[#eaecef]">
                        {h.direction === "BUY_HEDGE" ? "Buy Hedge" : "Unwind Hedge"}:{" "}
                        {h.soldAmount.toFixed(4)} {h.soldSymbol} &rarr; {h.boughtAmount.toFixed(4)}{" "}
                        {h.boughtSymbol}
                      </div>
                      <div className="font-mono text-[11px] text-[#848e9c]">
                        {h.networkId.toUpperCase()} • ${h.notionalUsd.toFixed(2)} • Gas $
                        {h.gasPaidUsd.toFixed(4)}
                      </div>
                    </div>
                    <span className="rounded bg-[#0ecb81]/15 px-2 py-0.5 text-[11px] font-semibold text-[#0ecb81]">
                      Confirmed
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      ) : null}

      {/* Withdrawals & Deposit Sweeps */}
      <div className="grid gap-5 lg:grid-cols-2">
        <div className="rounded-xl border border-[#2b3139] bg-[#181a20] p-5">
          <h2 className="text-sm font-bold text-[#eaecef]">Withdrawal Queue</h2>
          <div className="mt-3 space-y-2">
            {summary.recentWithdrawals.length === 0 ? (
              <div className="py-6 text-center text-xs text-[#848e9c]">No withdrawals yet.</div>
            ) : (
              summary.recentWithdrawals.map((w) => (
                <div
                  key={w.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#2b3139] bg-[#0b0e11] p-3 text-xs"
                >
                  <div>
                    <div className="font-semibold text-[#eaecef]">
                      {w.amount} {w.symbol}{" "}
                      <span className="text-[#848e9c]">({w.networkId.toUpperCase()})</span>
                      <span className="ml-2 rounded bg-[#1e2329] px-1.5 py-0.5 text-[10px] text-[#f0b90b]">
                        {w.custodyTier}
                      </span>
                    </div>
                    <div className="mt-0.5 font-mono text-[11px] text-[#848e9c]">
                      To: {shortenAddress(w.toAddress, 6)} • Fee: {w.feeAmount} {w.symbol} ($
                      {w.feeUsd.toFixed(2)})
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`rounded px-2 py-0.5 text-[11px] font-semibold ${
                        w.status === "confirmed"
                          ? "bg-[#0ecb81]/15 text-[#0ecb81]"
                          : w.status === "failed"
                            ? "bg-[#f6465d]/15 text-[#f6465d]"
                            : "bg-amber-500/15 text-amber-300"
                      }`}
                    >
                      {w.status}
                    </span>
                    {w.status === "pending_mpc" && (
                      <>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            void runAction(
                              {
                                action: "update_withdrawal",
                                withdrawalId: w.id,
                                status: "confirmed",
                              },
                              `Marked ${w.id} confirmed.`
                            )
                          }
                          className="rounded bg-[#0ecb81]/20 px-2 py-1 text-[11px] font-semibold text-[#0ecb81] hover:bg-[#0ecb81]/30"
                        >
                          Confirm
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            void runAction(
                              {
                                action: "update_withdrawal",
                                withdrawalId: w.id,
                                status: "failed",
                              },
                              `Refunded ${w.id} cleanly.`
                            )
                          }
                          className="rounded bg-[#f6465d]/20 px-2 py-1 text-[11px] font-semibold text-[#f6465d] hover:bg-[#f6465d]/30"
                        >
                          Refund
                        </button>
                      </>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="rounded-xl border border-[#2b3139] bg-[#181a20] p-5">
          <h2 className="text-sm font-bold text-[#eaecef]">Deposit &amp; Vault Sweep Queue</h2>
          <div className="mt-3 space-y-2">
            {summary.recentDeposits.length === 0 ? (
              <div className="py-6 text-center text-xs text-[#848e9c]">
                No verified webhook deposits yet.
              </div>
            ) : (
              summary.recentDeposits.map((d) => (
                <div
                  key={d.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#2b3139] bg-[#0b0e11] p-3 text-xs"
                >
                  <div>
                    <div className="font-semibold text-[#eaecef]">
                      +{d.amount} {d.symbol} ({formatUsd(d.usdValue)}) •{" "}
                      <span className="text-[#848e9c]">{d.networkId.toUpperCase()}</span>
                    </div>
                    <div className="mt-0.5 font-mono text-[11px] text-[#848e9c]">
                      UID {d.uid} • Tx {shortenAddress(d.txHash, 6)}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="rounded bg-[#1e2329] px-2 py-0.5 text-[11px] text-[#f0b90b]">
                      {d.sweepStatus}
                    </span>
                    {d.sweepStatus.startsWith("pending_") && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void runAction(
                            {
                              action: "mark_deposit_swept",
                              depositId: d.id,
                              sweepStatus: "swept_to_cold_safe",
                            },
                            `Deposit #${d.id} marked swept to Safe Cold Vault.`
                          )
                        }
                        className="rounded bg-[#f0b90b]/20 px-2 py-1 text-[11px] font-semibold text-[#f0b90b] hover:bg-[#f0b90b]/30"
                      >
                        Swept to Safe
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Blockchain Gas Audit Log */}
      <div className="rounded-xl border border-[#2b3139] bg-[#181a20] p-5">
        <h2 className="text-sm font-bold text-[#eaecef]">On-Chain Gas &amp; Broadcast Audit Log</h2>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[#2b3139] text-[#848e9c]">
                <th className="py-2">Time</th>
                <th className="py-2">Action</th>
                <th className="py-2">Network</th>
                <th className="py-2">Ref / Tx Hash</th>
                <th className="py-2 text-right">Gas Paid (Native)</th>
                <th className="py-2 text-right">Gas Cost (USD)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#2b3139]/60">
              {summary.recentGasLogs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-5 text-center text-[#848e9c]">
                    No on-chain MPC broadcasts yet (Connect Turnkey + Alchemy to auto-track real gas).
                  </td>
                </tr>
              ) : (
                summary.recentGasLogs.map((g) => (
                  <tr key={g.id}>
                    <td className="py-2 text-[#848e9c]">
                      {new Date(g.createdAt).toLocaleString()}
                    </td>
                    <td className="py-2 font-semibold text-[#f0b90b]">{g.actionType}</td>
                    <td className="py-2 uppercase text-[#eaecef]">{g.networkId}</td>
                    <td className="py-2 font-mono text-[#848e9c]">
                      {g.txHash ? shortenAddress(g.txHash, 7) : g.referenceId}
                    </td>
                    <td className="py-2 text-right font-mono text-[#eaecef]">
                      {g.gasPaidNative.toFixed(6)}
                    </td>
                    <td className="py-2 text-right font-mono text-[#f6465d]">
                      ${g.gasPaidUsd.toFixed(4)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Latest Platform Trades */}
      <div className="rounded-xl border border-[#2b3139] bg-[#181a20] p-5">
        <h2 className="text-sm font-bold text-[#eaecef]">Latest Exchange Trades</h2>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[#2b3139] text-[#848e9c]">
                <th className="py-2">Time</th>
                <th className="py-2">UID</th>
                <th className="py-2">Side</th>
                <th className="py-2">Pair Flow</th>
                <th className="py-2 text-right">Exec Price</th>
                <th className="py-2 text-right">Fee (0.01%)</th>
                <th className="py-2 text-right">Engine</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#2b3139]/60">
              {summary.recentTrades.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-5 text-center text-[#848e9c]">
                    No trades executed yet.
                  </td>
                </tr>
              ) : (
                summary.recentTrades.map((t) => (
                  <tr key={t.id}>
                    <td className="py-2 text-[#848e9c]">
                      {new Date(t.createdAt).toLocaleString()}
                    </td>
                    <td className="py-2 font-mono text-[#eaecef]">{t.uid}</td>
                    <td
                      className={`py-2 font-bold ${
                        t.side === "BUY"
                          ? "text-[#0ecb81]"
                          : t.side === "SELL"
                            ? "text-[#f6465d]"
                            : "text-[#f0b90b]"
                      }`}
                    >
                      {t.side}
                    </td>
                    <td className="py-2 font-mono text-[#eaecef]">
                      {t.sellAmount} {t.sellSymbol} → {t.buyAmount} {t.buySymbol}
                    </td>
                    <td className="py-2 text-right font-mono text-[#eaecef]">
                      {formatUsd(t.priceUsd)}
                    </td>
                    <td className="py-2 text-right font-mono text-[#0ecb81]">
                      ${t.feeUsd.toFixed(4)}
                    </td>
                    <td className="py-2 text-right text-[#848e9c]">{t.chainName}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
