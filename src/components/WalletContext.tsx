"use client";

import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { createPublicClient, formatEther, formatUnits, http } from "viem";
import { ERC20_MIN_ABI, getChainById } from "@/lib/chains";
import type { DepositAddresses } from "@/lib/deposit-networks";
import {
  BRT_SIGNUP_BONUS,
  CHAIN_ID_TO_WITHDRAW_NETWORK,
  computeFixedWithdrawFee,
  HOT_MPC_AUTO_LIMIT_USD,
} from "@/lib/fees";
import type { ExperienceLevel, GoogleUser, LimitOrder, TradeRecord, TransferRecord } from "@/lib/types";

interface OnChainBalances {
  native: string;
  usdt: string;
  usdc: string;
  loading: boolean;
  error?: string;
}

export interface CexAccount extends GoogleUser {
  uid: string;
  depositAddress: `0x${string}`;
  depositAddresses: DepositAddresses;
}

export interface WithdrawResult {
  id: string;
  feeAmount: number;
  feeUsd: number;
  custodyTier: "hot_mpc" | "cold_safe_review";
  autoStatus?: "confirmed_onchain" | "queued_for_rebalance" | "cold_safe_review";
  txHash?: string;
  statusNote?: string;
}

interface WalletContextValue {
  account: CexAccount | null;
  googleUser: GoogleUser | null;
  address: `0x${string}` | null;
  isAuthChecking: boolean;
  selectedChainId: number;
  persistenceMode: "neon-postgres" | "local-fallback";
  onChainBalances: OnChainBalances;
  sandboxBalances: Record<string, number>;
  trades: TradeRecord[];
  limitOrders: LimitOrder[];
  transfers: TransferRecord[];
  referralStats: {
    referralCount: number;
    totalEarnedBrt: number;
    referredUsers?: Array<{ uid: string; name: string; rewardBrt: number; joinedAt: number }>;
  };
  isWalletModalOpen: boolean;
  openWalletModal: () => void;
  closeWalletModal: () => void;
  showBrtWelcomeModal: boolean;
  dismissBrtWelcomeModal: () => void;
  setSelectedChainId: (chainId: number) => void;
  signInWithGoogle: (params: {
    credential?: string;
    email: string;
    name: string;
    age?: number;
    experienceLevel?: ExperienceLevel;
    picture?: string;
  }) => Promise<void>;
  signInWithExistingGoogleCredential: (credential: string) => Promise<{
    signedIn: boolean;
    email?: string;
    name?: string;
    picture?: string;
  }>;
  signOut: () => Promise<void>;
  refreshAccountSnapshot: () => Promise<void>;
  refreshOnChainBalances: () => Promise<void>;
  executeSpotTrade: (params: {
    side: "BUY" | "SELL" | "SWAP";
    sellSymbol: string;
    sellAmount: number;
    buySymbol: string;
    buyAmount: number;
    priceUsd: number;
    feeUsd: number;
    quoteToken?: string;
    coinId?: string;
    sellContractAddress?: string;
    buyContractAddress?: string;
    dexChainId?: string;
  }) => Promise<TradeRecord>;
  placeLimitOrder: (params: {
    coinId: string;
    symbol: string;
    side: "BUY" | "SELL";
    limitPriceUsd: number;
    amountUsdt: number;
    tokenAmount: number;
  }) => Promise<LimitOrder>;
  cancelLimitOrder: (id: string) => Promise<void>;
  matchOpenOrders: (params?: { symbol?: string; marketPrice?: number }) => Promise<number>;
  creditTestDeposit: (symbol: string, amount: number) => void;
  requestCryptoWithdraw: (params: {
    symbol: string;
    to: string;
    amount: number;
    networkId?: string;
    assetPriceUsd?: number;
    withdrawQuoteToken?: string;
  }) => Promise<WithdrawResult>;
  resetBalances: () => void;
}

const DEFAULT_BALANCES: Record<string, number> = {};

const ACCOUNT_STORAGE_KEY = "apexdex_cex_account_v1";
const BALANCES_STORAGE_KEY = "bitdeck_spot_balances_v2";
const TRADES_STORAGE_KEY = "apexdex_trade_history_v1";
const LIMIT_ORDERS_KEY = "apexdex_limit_orders_v1";
const TRANSFERS_STORAGE_KEY = "apexdex_transfers_v1";
const REFERRAL_STATS_STORAGE_KEY = "bitrate_referral_stats_v1";
const REFERRAL_UID_STORAGE_KEY = "bitrate_ref_uid_v1";

const WalletContext = createContext<WalletContextValue | null>(null);

export function WalletProvider({ children }: { children: React.ReactNode }) {
  const [account, setAccount] = useState<CexAccount | null>(null);
  const [isAuthChecking, setIsAuthChecking] = useState(true);
  const [selectedChainId, setSelectedChainId] = useState<number>(56);
  const [persistenceMode, setPersistenceMode] = useState<"neon-postgres" | "local-fallback">(
    "local-fallback"
  );
  const [isWalletModalOpen, setIsWalletModalOpen] = useState(false);

  const [onChainBalances, setOnChainBalances] = useState<OnChainBalances>({
    native: "0.0000",
    usdt: "0.00",
    usdc: "0.00",
    loading: false,
  });

  const [sandboxBalances, setSandboxBalances] = useState<Record<string, number>>(DEFAULT_BALANCES);
  const [trades, setTrades] = useState<TradeRecord[]>([]);
  const [limitOrders, setLimitOrders] = useState<LimitOrder[]>([]);
  const [transfers, setTransfers] = useState<TransferRecord[]>([]);
  const [referralStats, setReferralStats] = useState<{
    referralCount: number;
    totalEarnedBrt: number;
    referredUsers?: Array<{ uid: string; name: string; rewardBrt: number; joinedAt: number }>;
  }>({ referralCount: 0, totalEarnedBrt: 0, referredUsers: [] });
  const [showBrtWelcomeModal, setShowBrtWelcomeModal] = useState(false);

  const persist = <T,>(
    key: string,
    setter: React.Dispatch<React.SetStateAction<T>>,
    value: NoInfer<T>
  ) => {
    setter(value);
    if (typeof window !== "undefined") {
      window.localStorage.setItem(key, JSON.stringify(value));
    }
  };

  const loadLocalFallback = useCallback(() => {
    try {
      const savedAcct = window.localStorage.getItem(ACCOUNT_STORAGE_KEY);
      if (savedAcct) {
        const parsed = JSON.parse(savedAcct) as CexAccount;
        if (!parsed.depositAddresses && parsed.depositAddress) {
          parsed.depositAddresses = {
            evm: parsed.depositAddress,
            btc: `bc1q${parsed.depositAddress.slice(2, 40).toLowerCase()}`,
            sol: `So1${parsed.depositAddress.slice(2, 36)}`,
            tron: `T${parsed.depositAddress.slice(2, 35)}`,
            xrp: `r${parsed.depositAddress.slice(2, 35)}`,
            xrpTag: "102938",
          };
        }
        setAccount(parsed);
      }
      const savedBal = window.localStorage.getItem(BALANCES_STORAGE_KEY);
      if (savedBal) setSandboxBalances(JSON.parse(savedBal) as Record<string, number>);
      const savedTrades = window.localStorage.getItem(TRADES_STORAGE_KEY);
      if (savedTrades) setTrades(JSON.parse(savedTrades) as TradeRecord[]);
      const savedOrders = window.localStorage.getItem(LIMIT_ORDERS_KEY);
      if (savedOrders) setLimitOrders(JSON.parse(savedOrders) as LimitOrder[]);
      const savedTransfers = window.localStorage.getItem(TRANSFERS_STORAGE_KEY);
      if (savedTransfers) setTransfers(JSON.parse(savedTransfers) as TransferRecord[]);
      const savedRefStats = window.localStorage.getItem(REFERRAL_STATS_STORAGE_KEY);
      if (savedRefStats) {
        setReferralStats(
          JSON.parse(savedRefStats) as {
            referralCount: number;
            totalEarnedBrt: number;
            referredUsers?: Array<{ uid: string; name: string; rewardBrt: number; joinedAt: number }>;
          }
        );
      }
    } catch {
      // Ignore malformed local storage
    }
  }, []);

  const cacheNeonSnapshot = useCallback(
    (snap: {
      user: CexAccount;
      balances?: Record<string, number>;
      trades?: TradeRecord[];
      limitOrders?: LimitOrder[];
      transfers?: TransferRecord[];
      referralStats?: {
        referralCount: number;
        totalEarnedBrt: number;
        referredUsers?: Array<{ uid: string; name: string; rewardBrt: number; joinedAt: number }>;
      };
    }) => {
      if (typeof window === "undefined") return;
      try {
        window.localStorage.setItem(ACCOUNT_STORAGE_KEY, JSON.stringify(snap.user));
        window.localStorage.setItem(BALANCES_STORAGE_KEY, JSON.stringify(snap.balances ?? {}));
        window.localStorage.setItem(TRADES_STORAGE_KEY, JSON.stringify(snap.trades ?? []));
        window.localStorage.setItem(LIMIT_ORDERS_KEY, JSON.stringify(snap.limitOrders ?? []));
        window.localStorage.setItem(TRANSFERS_STORAGE_KEY, JSON.stringify(snap.transfers ?? []));
        if (snap.referralStats) {
          window.localStorage.setItem(REFERRAL_STATS_STORAGE_KEY, JSON.stringify(snap.referralStats));
        }
      } catch {
        // Ignore storage quota errors
      }
    },
    []
  );

  const clearCachedSnapshot = useCallback(() => {
    if (typeof window === "undefined") return;
    window.localStorage.removeItem(ACCOUNT_STORAGE_KEY);
    window.localStorage.removeItem(BALANCES_STORAGE_KEY);
    window.localStorage.removeItem(TRADES_STORAGE_KEY);
    window.localStorage.removeItem(LIMIT_ORDERS_KEY);
    window.localStorage.removeItem(TRANSFERS_STORAGE_KEY);
    window.localStorage.removeItem(REFERRAL_STATS_STORAGE_KEY);
  }, []);

  const refreshAccountSnapshot = useCallback(async () => {
    try {
      const res = await fetch("/api/auth/session", { cache: "no-store" });
      if (!res.ok) {
        loadLocalFallback();
        return;
      }
      const data = (await res.json()) as {
        authenticated?: boolean;
        persistence?: "neon-postgres" | "local-fallback";
        user?: CexAccount;
        balances?: Record<string, number>;
        trades?: TradeRecord[];
        limitOrders?: LimitOrder[];
        transfers?: TransferRecord[];
        referralStats?: {
          referralCount: number;
          totalEarnedBrt: number;
          referredUsers?: Array<{ uid: string; name: string; rewardBrt: number; joinedAt: number }>;
        };
      };

      if (data.persistence === "neon-postgres") {
        setPersistenceMode("neon-postgres");
        if (data.authenticated && data.user) {
          setAccount(data.user);
          setSandboxBalances(data.balances ?? {});
          setTrades(data.trades ?? []);
          setLimitOrders(data.limitOrders ?? []);
          setTransfers(data.transfers ?? []);
          setReferralStats(data.referralStats ?? { referralCount: 0, totalEarnedBrt: 0 });
          cacheNeonSnapshot({
            user: data.user,
            balances: data.balances,
            trades: data.trades,
            limitOrders: data.limitOrders,
            transfers: data.transfers,
            referralStats: data.referralStats,
          });
        } else {
          setAccount(null);
          setSandboxBalances({});
          setTrades([]);
          setLimitOrders([]);
          setTransfers([]);
          setReferralStats({ referralCount: 0, totalEarnedBrt: 0 });
          clearCachedSnapshot();
        }
        return;
      }

      setPersistenceMode("local-fallback");
      loadLocalFallback();
    } catch {
      loadLocalFallback();
    } finally {
      setIsAuthChecking(false);
    }
  }, [cacheNeonSnapshot, clearCachedSnapshot, loadLocalFallback]);

  useEffect(() => {
    loadLocalFallback();
    void refreshAccountSnapshot();
  }, [loadLocalFallback, refreshAccountSnapshot]);

  // Capture ?ref=<uid> from any referral link automatically (no manual code entry)
  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const ref = params.get("ref")?.trim();
    if (ref && /^[0-9]{4,16}$/.test(ref)) {
      try {
        window.localStorage.setItem(REFERRAL_UID_STORAGE_KEY, ref);
      } catch {
        // Ignore storage errors
      }
      if (!isAuthChecking && !account) {
        setIsWalletModalOpen(true);
      }
    }
  }, [account, isAuthChecking]);

  const address = account?.depositAddress ?? null;

  const refreshOnChainBalances = useCallback(async () => {
    if (!address) return;
    const chainCfg = getChainById(selectedChainId);
    setOnChainBalances((prev) => ({ ...prev, loading: true, error: undefined }));

    try {
      const client = createPublicClient({
        chain: chainCfg.viemChain,
        transport: http(chainCfg.rpcUrl),
      });

      const nativeWei = await client.getBalance({ address });
      const nativeFormatted = Number(formatEther(nativeWei)).toFixed(4);

      let usdtFormatted = "0.00";
      if (chainCfg.usdtAddress) {
        try {
          const rawUsdt = await client.readContract({
            address: chainCfg.usdtAddress,
            abi: ERC20_MIN_ABI,
            functionName: "balanceOf",
            args: [address],
          });
          usdtFormatted = Number(formatUnits(rawUsdt, selectedChainId === 56 ? 18 : 6)).toFixed(2);
        } catch {
          // Ignore token query error
        }
      }

      let usdcFormatted = "0.00";
      if (chainCfg.usdcAddress) {
        try {
          const rawUsdc = await client.readContract({
            address: chainCfg.usdcAddress,
            abi: ERC20_MIN_ABI,
            functionName: "balanceOf",
            args: [address],
          });
          usdcFormatted = Number(formatUnits(rawUsdc, selectedChainId === 56 ? 18 : 6)).toFixed(2);
        } catch {
          // Ignore token query error
        }
      }

      setOnChainBalances({
        native: nativeFormatted,
        usdt: usdtFormatted,
        usdc: usdcFormatted,
        loading: false,
      });
    } catch {
      setOnChainBalances((prev) => ({
        ...prev,
        loading: false,
        error: "RPC rate-limited or unreachable",
      }));
    }
  }, [address, selectedChainId]);

  useEffect(() => {
    if (address) {
      void refreshOnChainBalances();
    }
  }, [address, selectedChainId, refreshOnChainBalances]);

  const signInWithGoogle = useCallback(
    async (params: {
      credential?: string;
      email: string;
      name: string;
      age?: number;
      experienceLevel?: ExperienceLevel;
      picture?: string;
    }) => {
      let referredByUid: string | undefined;
      if (typeof window !== "undefined") {
        try {
          referredByUid = window.localStorage.getItem(REFERRAL_UID_STORAGE_KEY)?.trim() || undefined;
        } catch {
          // Ignore
        }
      }

      const res = await fetch("/api/auth/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          credential: params.credential,
          email: params.email,
          name: params.name,
          age: params.age,
          experienceLevel: params.experienceLevel,
          picture: params.picture,
          referredByUid,
        }),
      });

      const data = (await res.json()) as {
        error?: string;
        brtBonusAwarded?: boolean;
        persistence?: "neon-postgres" | "local-fallback";
        user?: CexAccount;
        balances?: Record<string, number>;
        trades?: TradeRecord[];
        limitOrders?: LimitOrder[];
        transfers?: TransferRecord[];
        referralStats?: {
          referralCount: number;
          totalEarnedBrt: number;
          referredUsers?: Array<{ uid: string; name: string; rewardBrt: number; joinedAt: number }>;
        };
      };

      if (!res.ok || !data.user) {
        throw new Error(data.error || "Failed to sign in and create exchange account.");
      }

      if (typeof window !== "undefined") {
        try {
          window.localStorage.removeItem(REFERRAL_UID_STORAGE_KEY);
        } catch {
          // Ignore
        }
      }

      if (data.persistence === "neon-postgres") {
        setPersistenceMode("neon-postgres");
        setAccount(data.user);
        setSandboxBalances(data.balances ?? {});
        setTrades(data.trades ?? []);
        setLimitOrders(data.limitOrders ?? []);
        setTransfers(data.transfers ?? []);
        setReferralStats(data.referralStats ?? { referralCount: 0, totalEarnedBrt: 0 });
        setIsAuthChecking(false);
        cacheNeonSnapshot({
          user: data.user,
          balances: data.balances,
          trades: data.trades,
          limitOrders: data.limitOrders,
          transfers: data.transfers,
          referralStats: data.referralStats,
        });
        if (data.brtBonusAwarded) {
          setShowBrtWelcomeModal(true);
        }
        return;
      }

      setPersistenceMode("local-fallback");
      persist<CexAccount | null>(ACCOUNT_STORAGE_KEY, setAccount, data.user);
      setIsAuthChecking(false);
      if (data.brtBonusAwarded) {
        persist(BALANCES_STORAGE_KEY, setSandboxBalances, {
          ...sandboxBalances,
          BRT: Math.max(sandboxBalances.BRT ?? 0, BRT_SIGNUP_BONUS),
        });
        setShowBrtWelcomeModal(true);
      }
    },
    [cacheNeonSnapshot, sandboxBalances]
  );

  const signInWithExistingGoogleCredential = useCallback(async (credential: string) => {
    const res = await fetch("/api/auth/session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ credential, ifExistsOnly: true }),
    });
    const data = (await res.json()) as {
      error?: string;
      authenticated?: boolean;
      brtBonusAwarded?: boolean;
      persistence?: "neon-postgres" | "local-fallback";
      email?: string;
      name?: string;
      picture?: string;
      user?: CexAccount;
      balances?: Record<string, number>;
      trades?: TradeRecord[];
      limitOrders?: LimitOrder[];
      transfers?: TransferRecord[];
      referralStats?: {
        referralCount: number;
        totalEarnedBrt: number;
        referredUsers?: Array<{ uid: string; name: string; rewardBrt: number; joinedAt: number }>;
      };
    };
    if (!res.ok) {
      throw new Error(data.error || "Google authentication failed.");
    }
    if (data.authenticated && data.user) {
      if (data.persistence === "neon-postgres") {
        setPersistenceMode("neon-postgres");
        setAccount(data.user);
        setSandboxBalances(data.balances ?? {});
        setTrades(data.trades ?? []);
        setLimitOrders(data.limitOrders ?? []);
        setTransfers(data.transfers ?? []);
        setIsAuthChecking(false);
        cacheNeonSnapshot({
          user: data.user,
          balances: data.balances,
          trades: data.trades,
          limitOrders: data.limitOrders,
          transfers: data.transfers,
          referralStats: data.referralStats,
        });
        if (data.brtBonusAwarded) {
          setShowBrtWelcomeModal(true);
        }
      } else {
        setPersistenceMode("local-fallback");
        persist<CexAccount | null>(ACCOUNT_STORAGE_KEY, setAccount, data.user);
        setIsAuthChecking(false);
      }
      return { signedIn: true };
    }
    return {
      signedIn: false,
      email: data.email,
      name: data.name,
      picture: data.picture,
    };
  }, [cacheNeonSnapshot]);

  const signOut = useCallback(async () => {
    try {
      await fetch("/api/auth/session", { method: "DELETE" });
    } catch {
      // Ignore network clear errors
    }
    try {
      window.localStorage.removeItem("bitrate_last_activity_at");
    } catch {
      // Ignore storage errors
    }
    clearCachedSnapshot();
    setAccount(null);
    if (persistenceMode === "neon-postgres") {
      setSandboxBalances({});
      setTrades([]);
      setLimitOrders([]);
      setTransfers([]);
    }
  }, [clearCachedSnapshot, persistenceMode]);

  // Security: auto sign out after 4 hours of inactivity
  useEffect(() => {
    if (!account) return;
    const INACTIVITY_TIMEOUT_MS = 4 * 60 * 60 * 1000;
    const ACTIVITY_KEY = "bitrate_last_activity_at";

    const recordActivity = () => {
      try {
        window.localStorage.setItem(ACTIVITY_KEY, String(Date.now()));
      } catch {
        // Ignore storage errors
      }
    };

    const checkInactivity = () => {
      try {
        const raw = window.localStorage.getItem(ACTIVITY_KEY);
        if (!raw) {
          recordActivity();
          return;
        }
        const last = Number(raw);
        if (Number.isFinite(last) && Date.now() - last >= INACTIVITY_TIMEOUT_MS) {
          void signOut();
        }
      } catch {
        // Ignore storage errors
      }
    };

    // Check immediately on mount / sign-in resume
    checkInactivity();

    let lastWrite = Date.now();
    const onUserEvent = () => {
      const now = Date.now();
      if (now - lastWrite >= 30_000) {
        lastWrite = now;
        recordActivity();
      }
    };

    const events = ["pointerdown", "keydown", "click", "scroll"];
    for (const ev of events) {
      window.addEventListener(ev, onUserEvent, { passive: true });
    }
    document.addEventListener("visibilitychange", checkInactivity);
    const interval = window.setInterval(checkInactivity, 30_000);

    return () => {
      for (const ev of events) {
        window.removeEventListener(ev, onUserEvent);
      }
      document.removeEventListener("visibilitychange", checkInactivity);
      window.clearInterval(interval);
    };
  }, [account, signOut]);

  const executeSpotTrade = useCallback(
    async (params: {
      side: "BUY" | "SELL" | "SWAP";
      sellSymbol: string;
      sellAmount: number;
      buySymbol: string;
      buyAmount: number;
      priceUsd: number;
      feeUsd: number;
      quoteToken?: string;
    }): Promise<TradeRecord> => {
      const chainCfg = getChainById(selectedChainId);

      if (persistenceMode === "neon-postgres") {
        const res = await fetch("/api/trade", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ...params,
            chainName: chainCfg.name,
          }),
        });
        const data = (await res.json()) as {
          error?: string;
          record?: TradeRecord;
          balances?: Record<string, number>;
        };
        if (!res.ok || !data.record) {
          throw new Error(data.error || "Trade failed.");
        }
        setSandboxBalances(data.balances ?? {});
        setTrades((prev) => [data.record!, ...prev].slice(0, 50));
        return data.record;
      }

      const sellKey = params.sellSymbol.toUpperCase();
      const buyKey = params.buySymbol.toUpperCase();
      const currentSell = sandboxBalances[sellKey] ?? 0;

      if (params.sellAmount <= 0) {
        throw new Error("Enter a valid positive amount.");
      }
      if (currentSell < params.sellAmount) {
        throw new Error(
          `Insufficient ${sellKey} balance (available: ${currentSell.toFixed(4)} ${sellKey}).`
        );
      }

      const nextBalances = {
        ...sandboxBalances,
        [sellKey]: Number((currentSell - params.sellAmount).toFixed(8)),
        [buyKey]: Number(((sandboxBalances[buyKey] ?? 0) + params.buyAmount).toFixed(8)),
      };
      persist(BALANCES_STORAGE_KEY, setSandboxBalances, nextBalances);

      const record: TradeRecord = {
        id: `tr_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        timestamp: Date.now(),
        side: params.side,
        sellSymbol: sellKey,
        sellAmount: params.sellAmount,
        buySymbol: buyKey,
        buyAmount: params.buyAmount,
        priceUsd: params.priceUsd,
        feeUsd: params.feeUsd,
        mode: "sandbox",
        chainName: chainCfg.name,
        status: "confirmed",
      };

      persist(TRADES_STORAGE_KEY, setTrades, [record, ...trades].slice(0, 50));
      return record;
    },
    [persistenceMode, sandboxBalances, selectedChainId, trades]
  );

  const placeLimitOrder = useCallback(
    async (params: {
      coinId: string;
      symbol: string;
      side: "BUY" | "SELL";
      limitPriceUsd: number;
      amountUsdt: number;
      tokenAmount: number;
    }): Promise<LimitOrder> => {
      if (persistenceMode === "neon-postgres") {
        const res = await fetch("/api/orders", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(params),
        });
        const data = (await res.json()) as {
          error?: string;
          order?: LimitOrder;
          balances?: Record<string, number>;
        };
        if (!res.ok || !data.order) {
          throw new Error(data.error || "Failed to place limit order.");
        }
        setSandboxBalances(data.balances ?? {});
        setLimitOrders((prev) => [data.order!, ...prev]);
        return data.order;
      }

      const sym = params.symbol.toUpperCase();
      if (params.side === "BUY") {
        const availUsdt = sandboxBalances.USDT ?? 0;
        if (availUsdt < params.amountUsdt) {
          throw new Error(`Insufficient USDT (available: $${availUsdt.toFixed(2)}).`);
        }
        persist(BALANCES_STORAGE_KEY, setSandboxBalances, {
          ...sandboxBalances,
          USDT: Number((availUsdt - params.amountUsdt).toFixed(6)),
        });
      } else {
        const availTok = sandboxBalances[sym] ?? 0;
        if (availTok < params.tokenAmount) {
          throw new Error(`Insufficient ${sym} (available: ${availTok.toFixed(4)}).`);
        }
        persist(BALANCES_STORAGE_KEY, setSandboxBalances, {
          ...sandboxBalances,
          [sym]: Number((availTok - params.tokenAmount).toFixed(8)),
        });
      }

      const order: LimitOrder = {
        id: `lim_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        createdAt: Date.now(),
        coinId: params.coinId,
        symbol: sym,
        side: params.side,
        limitPriceUsd: params.limitPriceUsd,
        amountUsdt: params.amountUsdt,
        tokenAmount: params.tokenAmount,
        status: "open",
      };
      persist(LIMIT_ORDERS_KEY, setLimitOrders, [order, ...limitOrders]);
      return order;
    },
    [limitOrders, persistenceMode, sandboxBalances]
  );

  const cancelLimitOrder = useCallback(
    async (id: string) => {
      if (persistenceMode === "neon-postgres") {
        const res = await fetch(`/api/orders?id=${encodeURIComponent(id)}`, {
          method: "DELETE",
        });
        const data = (await res.json()) as { balances?: Record<string, number> };
        if (res.ok) {
          setSandboxBalances(data.balances ?? {});
          setLimitOrders((prev) =>
            prev.map((o) => (o.id === id ? { ...o, status: "cancelled" as const } : o))
          );
        }
        return;
      }

      const target = limitOrders.find((o) => o.id === id && o.status === "open");
      if (!target) return;

      const nextBal = { ...sandboxBalances };
      if (target.side === "BUY") {
        nextBal.USDT = Number(((nextBal.USDT ?? 0) + target.amountUsdt).toFixed(6));
      } else {
        nextBal[target.symbol] = Number(((nextBal[target.symbol] ?? 0) + target.tokenAmount).toFixed(8));
      }
      persist(BALANCES_STORAGE_KEY, setSandboxBalances, nextBal);
      persist(
        LIMIT_ORDERS_KEY,
        setLimitOrders,
        limitOrders.map((o) => (o.id === id ? { ...o, status: "cancelled" as const } : o))
      );
    },
    [limitOrders, persistenceMode, sandboxBalances]
  );

  const matchOpenOrders = useCallback(
    async (params?: { symbol?: string; marketPrice?: number }): Promise<number> => {
      if (persistenceMode === "neon-postgres") {
        const res = await fetch("/api/orders/match", { method: "POST" });
        if (!res.ok) return 0;
        const data = (await res.json()) as {
          filledCount?: number;
          balances?: Record<string, number>;
          trades?: TradeRecord[];
          limitOrders?: LimitOrder[];
        };
        if ((data.filledCount ?? 0) > 0) {
          if (data.balances) setSandboxBalances(data.balances);
          if (data.trades) setTrades(data.trades);
          if (data.limitOrders) setLimitOrders(data.limitOrders);
        }
        return data.filledCount ?? 0;
      }

      if (!params?.symbol || !params.marketPrice || params.marketPrice <= 0) return 0;
      const targetSym = params.symbol.toUpperCase();
      const price = params.marketPrice;
      const toFill = limitOrders.filter(
        (o) =>
          o.status === "open" &&
          o.symbol.toUpperCase() === targetSym &&
          (o.side === "BUY" ? price <= o.limitPriceUsd : price >= o.limitPriceUsd)
      );
      if (toFill.length === 0) return 0;

      const nextBal = { ...sandboxBalances };
      const newTrades: TradeRecord[] = [];
      const filledIds = new Set<string>();

      for (const ord of toFill) {
        filledIds.add(ord.id);
        const execPrice =
          ord.side === "BUY" ? Math.min(ord.limitPriceUsd, price) : Math.max(ord.limitPriceUsd, price);
        if (ord.side === "BUY") {
          const fee = ord.amountUsdt * 0.0001;
          const bought = Number(((ord.amountUsdt - fee) / execPrice).toFixed(6));
          nextBal[targetSym] = Number(((nextBal[targetSym] ?? 0) + bought).toFixed(8));
          newTrades.push({
            id: `tr_lim_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            timestamp: Date.now(),
            side: "BUY",
            sellSymbol: "USDT",
            sellAmount: ord.amountUsdt,
            buySymbol: targetSym,
            buyAmount: bought,
            priceUsd: execPrice,
            feeUsd: fee,
            mode: "sandbox",
            chainName: "Bitrate Limit Engine",
            status: "confirmed",
          });
        } else {
          const gross = ord.tokenAmount * execPrice;
          const fee = gross * 0.0001;
          const net = Number((gross - fee).toFixed(4));
          nextBal.USDT = Number(((nextBal.USDT ?? 0) + net).toFixed(6));
          newTrades.push({
            id: `tr_lim_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            timestamp: Date.now(),
            side: "SELL",
            sellSymbol: targetSym,
            sellAmount: ord.tokenAmount,
            buySymbol: "USDT",
            buyAmount: net,
            priceUsd: execPrice,
            feeUsd: fee,
            mode: "sandbox",
            chainName: "Bitrate Limit Engine",
            status: "confirmed",
          });
        }
      }

      persist(BALANCES_STORAGE_KEY, setSandboxBalances, nextBal);
      persist(
        LIMIT_ORDERS_KEY,
        setLimitOrders,
        limitOrders.map((o) => (filledIds.has(o.id) ? { ...o, status: "filled" as const } : o))
      );
      persist(TRADES_STORAGE_KEY, setTrades, [...newTrades, ...trades].slice(0, 50));
      return toFill.length;
    },
    [limitOrders, persistenceMode, sandboxBalances, trades]
  );

  const creditTestDeposit = useCallback(
    (symbol: string, amount: number) => {
      if (persistenceMode === "neon-postgres") return;
      const sym = symbol.toUpperCase();
      if (!Number.isFinite(amount) || amount <= 0) return;
      persist(BALANCES_STORAGE_KEY, setSandboxBalances, {
        ...sandboxBalances,
        [sym]: Number(((sandboxBalances[sym] ?? 0) + amount).toFixed(8)),
      });
    },
    [persistenceMode, sandboxBalances]
  );

  const requestCryptoWithdraw = useCallback(
    async (params: {
      symbol: string;
      to: string;
      amount: number;
      networkId?: string;
      assetPriceUsd?: number;
      withdrawQuoteToken?: string;
    }): Promise<WithdrawResult> => {
      const resolvedNetId =
        params.networkId ?? CHAIN_ID_TO_WITHDRAW_NETWORK[selectedChainId] ?? "bep20";

      if (persistenceMode === "neon-postgres") {
        const res = await fetch("/api/wallet/withdraw", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            symbol: params.symbol,
            networkId: resolvedNetId,
            toAddress: params.to,
            amount: params.amount,
            assetPriceUsd: params.assetPriceUsd,
            withdrawQuoteToken: params.withdrawQuoteToken,
          }),
        });
        const data = (await res.json()) as {
          error?: string;
          withdrawalId?: string;
          feeAmount?: number;
          feeUsd?: number;
          custodyTier?: "hot_mpc" | "cold_safe_review";
          autoStatus?: "confirmed_onchain" | "queued_for_rebalance" | "cold_safe_review";
          txHash?: string;
          statusNote?: string;
          balances?: Record<string, number>;
        };
        if (!res.ok || !data.withdrawalId) {
          throw new Error(data.error || "Withdrawal failed.");
        }
        setSandboxBalances(data.balances ?? {});
        return {
          id: data.withdrawalId,
          feeAmount: data.feeAmount ?? 0,
          feeUsd: data.feeUsd ?? 0,
          custodyTier: data.custodyTier ?? "hot_mpc",
          autoStatus: data.autoStatus,
          txHash: data.txHash,
          statusNote: data.statusNote,
        };
      }

      const sym = params.symbol.toUpperCase();
      const avail = sandboxBalances[sym] ?? 0;
      const feeInfo = computeFixedWithdrawFee({
        symbol: sym,
        networkId: resolvedNetId,
        assetPriceUsd: params.assetPriceUsd,
      });

      if (params.amount < feeInfo.minWithdrawToken) {
        throw new Error(
          `Minimum withdrawal on ${feeInfo.rule.shortName} is $${feeInfo.minWithdrawUsd} (~${feeInfo.minWithdrawToken.toFixed(6)} ${sym}).`
        );
      }

      const totalDebit = Number((params.amount + feeInfo.feeToken).toFixed(8));
      if (avail < totalDebit) {
        throw new Error(
          `Insufficient ${sym} for amount + ${feeInfo.feeToken} ${sym} network fee (available: ${avail.toFixed(4)}).`
        );
      }
      if (!params.to.trim() || params.to.trim().length < 20) {
        throw new Error("Enter a valid destination blockchain address.");
      }

      persist(BALANCES_STORAGE_KEY, setSandboxBalances, {
        ...sandboxBalances,
        [sym]: Number((avail - totalDebit).toFixed(8)),
      });

      return {
        id: `wd_${Date.now().toString(36)}`,
        feeAmount: feeInfo.feeToken,
        feeUsd: feeInfo.feeUsd,
        custodyTier:
          (params.assetPriceUsd ? params.amount * params.assetPriceUsd : params.amount) >=
          HOT_MPC_AUTO_LIMIT_USD
            ? "cold_safe_review"
            : "hot_mpc",
      };
    },
    [persistenceMode, sandboxBalances, selectedChainId]
  );

  const resetBalances = useCallback(() => {
    if (persistenceMode === "neon-postgres") return;
    persist(BALANCES_STORAGE_KEY, setSandboxBalances, DEFAULT_BALANCES);
  }, [persistenceMode]);

  const value: WalletContextValue = {
    account,
    googleUser: account,
    address,
    isAuthChecking,
    selectedChainId,
    persistenceMode,
    onChainBalances,
    sandboxBalances,
    trades,
    limitOrders,
    transfers,
    referralStats,
    isWalletModalOpen,
    openWalletModal: () => setIsWalletModalOpen(true),
    closeWalletModal: () => setIsWalletModalOpen(false),
    showBrtWelcomeModal,
    dismissBrtWelcomeModal: () => setShowBrtWelcomeModal(false),
    setSelectedChainId,
    signInWithGoogle,
    signInWithExistingGoogleCredential,
    signOut,
    refreshAccountSnapshot,
    refreshOnChainBalances,
    executeSpotTrade,
    placeLimitOrder,
    cancelLimitOrder,
    matchOpenOrders,
    creditTestDeposit,
    requestCryptoWithdraw,
    resetBalances,
  };

  return <WalletContext.Provider value={value}>{children}</WalletContext.Provider>;
}

export function useWallet() {
  const ctx = useContext(WalletContext);
  if (!ctx) throw new Error("useWallet must be used inside WalletProvider");
  return ctx;
}
