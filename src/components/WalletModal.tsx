"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, ChevronDown, Copy, LogOut, Search, ShieldCheck, X } from "lucide-react";
import {
  buildDepositQrValue,
  COIN_NETWORK_MAP,
  DEPOSIT_COINS,
  DEPOSIT_NETWORKS,
  getAddressForFamily,
  getAddressPlaceholderForNetwork,
  getNetworksForCoin,
  validateAddressForNetwork,
} from "@/lib/deposit-networks";
import {
  computeFixedWithdrawFee,
  MIN_DEPOSIT_USD,
  WITHDRAW_NETWORK_FEES,
} from "@/lib/fees";
import { formatFeeUsd, formatTokenAmount, shortenAddress } from "@/lib/format";
import type { ExperienceLevel } from "@/lib/types";
import { SlideCaptcha } from "./SlideCaptcha";
import { useMarketsList } from "@/lib/useMarketsList";
import { CoinIcon } from "./CoinIcon";
import { PremiumQrCode } from "./PremiumQrCode";
import { useWallet } from "./WalletContext";

type ModalTab = "overview" | "deposit" | "withdraw";

interface GoogleCredentialResponse {
  credential: string;
}

function decodeJwtPayload(token: string): { email?: string; name?: string; picture?: string } {
  try {
    const base64Url = token.split(".")[1];
    const base64 = base64Url.replace(/-/g, "+").replace(/_/g, "/");
    return JSON.parse(atob(base64)) as { email?: string; name?: string; picture?: string };
  } catch {
    return {};
  }
}

export function WalletModal() {
  const router = useRouter();
  const {
    account,
    address,
    persistenceMode,
    sandboxBalances,
    isWalletModalOpen,
    closeWalletModal,
    signInWithGoogle,
    signInWithExistingGoogleCredential,
    signOut,
    refreshAccountSnapshot,
    requestCryptoWithdraw,
  } = useWallet();

  const handleExistingCheckRef = useRef(signInWithExistingGoogleCredential);
  handleExistingCheckRef.current = signInWithExistingGoogleCredential;
  const closeModalRef = useRef(closeWalletModal);
  closeModalRef.current = closeWalletModal;
  const routerRef = useRef(router);
  routerRef.current = router;

  const [tab, setTab] = useState<ModalTab>("deposit");
  const [googleProfile, setGoogleProfile] = useState<{
    credential?: string;
    email: string;
    name: string;
    picture?: string;
  } | null>(null);
  const [profileName, setProfileName] = useState("");
  const [profileAge, setProfileAge] = useState("21");
  const [experienceLevel, setExperienceLevel] = useState<ExperienceLevel>("beginner");

  // Per-Coin & Per-Network Deposit state
  const { coins: marketCoins } = useMarketsList();
  const [depositCoin, setDepositCoin] = useState("USDT");
  const [depositCoinSearch, setDepositCoinSearch] = useState("");
  const [depositCoinMenuOpen, setDepositCoinMenuOpen] = useState(false);
  const [depositDexHits, setDepositDexHits] = useState<
    Array<{ symbol: string; name: string; image?: string; chainId?: string }>
  >([]);
  const [depositSearching, setDepositSearching] = useState(false);
  const [customCoinMeta, setCustomCoinMeta] = useState<{
    symbol: string;
    name: string;
    image?: string;
    chainId?: string;
  } | null>(null);
  const [depositNetworkId, setDepositNetworkId] = useState("trc20");
  const [depositAmount, setDepositAmount] = useState("");
  const [depositVerifyStatus, setDepositVerifyStatus] = useState<string | null>(null);

  const [withdrawSym, setWithdrawSym] = useState("USDT");
  const [withdrawNetworkId, setWithdrawNetworkId] = useState("bep20");
  const [withdrawTo, setWithdrawTo] = useState("");
  const [withdrawAmount, setWithdrawAmount] = useState("");
  const [liveWithdrawQuote, setLiveWithdrawQuote] = useState<{
    symbol: string;
    networkId: string;
    amount: number;
    gasUsd: number;
    routeFeeUsd: number;
    profitBps: number;
    profitUsd: number;
    totalFeeUsd: number;
    feeToken: number;
    totalDebitToken: number;
    recipientReceivesToken: number;
    routeMode: string;
    routeLabel: string;
    quoteToken: string;
  } | null>(null);
  const [withdrawQuoting, setWithdrawQuoting] = useState(false);
  const [withdrawRef, setWithdrawRef] = useState<{
    id: string;
    feeAmount: number;
    feeUsd: number;
    custodyTier: string;
    autoStatus?: string;
    txHash?: string;
    statusNote?: string;
  } | null>(null);

  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [captchaVerified, setCaptchaVerified] = useState(false);
  const [liveNetworksBySymbol, setLiveNetworksBySymbol] = useState<Record<string, string[]>>({});

  useEffect(() => {
    const symsToCheck = [depositCoin, withdrawSym]
      .map((s) => s.toUpperCase())
      .filter((s) => s && !COIN_NETWORK_MAP[s] && !(s in liveNetworksBySymbol));
    if (symsToCheck.length === 0) return;

    let cancelled = false;
    for (const sym of Array.from(new Set(symsToCheck))) {
      const coinId =
        marketCoins.find((c) => c.symbol.toUpperCase() === sym)?.id || "";
      fetch(
        `/api/coin-networks?symbol=${encodeURIComponent(sym)}&coinId=${encodeURIComponent(coinId)}`
      )
        .then((r) => (r.ok ? r.json() : null))
        .then((json: { networks?: string[] } | null) => {
          if (cancelled || !json || !Array.isArray(json.networks)) return;
          setLiveNetworksBySymbol((prev) => ({ ...prev, [sym]: json.networks! }));
        })
        .catch(() => {
          // Keep default fallback silently on network failure
        });
    }
    return () => {
      cancelled = true;
    };
  }, [depositCoin, liveNetworksBySymbol, marketCoins, withdrawSym]);

  const googleBtnRef = useRef<HTMLDivElement | null>(null);
  const googleClientId = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID;

  const availableNetworks = useMemo(() => {
    const sym = depositCoin.toUpperCase();
    const verifiedIds = liveNetworksBySymbol[sym];
    if (verifiedIds && verifiedIds.length > 0) {
      return verifiedIds.map((id) => DEPOSIT_NETWORKS[id]).filter(Boolean);
    }
    const base = getNetworksForCoin(depositCoin);
    if (customCoinMeta?.symbol === depositCoin && customCoinMeta.chainId === "solana") {
      return getNetworksForCoin("SOL");
    }
    return base;
  }, [customCoinMeta, depositCoin, liveNetworksBySymbol]);

  useEffect(() => {
    const q = depositCoinSearch.trim();
    if (!depositCoinMenuOpen || q.length < 2) {
      setDepositDexHits([]);
      setDepositSearching(false);
      return;
    }
    const localFound = marketCoins.some(
      (c) =>
        c.symbol.toLowerCase().includes(q.toLowerCase()) ||
        c.name.toLowerCase().includes(q.toLowerCase())
    );
    if (localFound && !/^0x[a-fA-F0-9]{12,}|^[1-9A-HJ-NP-Za-km-z]{32,}$/.test(q)) {
      setDepositDexHits([]);
      setDepositSearching(false);
      return;
    }

    let cancelled = false;
    setDepositSearching(true);
    const t = setTimeout(async () => {
      try {
        const res = await fetch(`/api/token-lookup?q=${encodeURIComponent(q)}`);
        if (res.ok && !cancelled) {
          const json = (await res.json()) as {
            tokens?: Array<{
              symbol: string;
              name: string;
              image?: string;
              dexChainId?: string;
            }>;
          };
          setDepositDexHits(
            (json.tokens ?? []).map((tok) => ({
              symbol: tok.symbol.toUpperCase(),
              name: tok.name,
              image: tok.image,
              chainId: tok.dexChainId,
            }))
          );
        }
      } finally {
        if (!cancelled) setDepositSearching(false);
      }
    }, 240);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [depositCoinMenuOpen, depositCoinSearch, marketCoins]);

  const depositCoinOptions = useMemo(() => {
    const map = new Map<string, { symbol: string; name: string; image?: string; chainId?: string }>();
    for (const sym of DEPOSIT_COINS) {
      map.set(sym, { symbol: sym, name: sym });
    }
    for (const c of marketCoins) {
      const sym = c.symbol.toUpperCase();
      if (!map.has(sym)) {
        map.set(sym, { symbol: sym, name: c.name, image: c.image });
      } else {
        const existing = map.get(sym)!;
        map.set(sym, { symbol: sym, name: c.name, image: c.image || existing.image });
      }
    }
    const q = depositCoinSearch.trim().toLowerCase();
    const all = Array.from(map.values());
    if (!q) return all.slice(0, 120);
    const matched = all.filter(
      (x) => x.symbol.toLowerCase().includes(q) || x.name.toLowerCase().includes(q)
    );
    if (matched.length > 0) return matched.slice(0, 120);
    return depositDexHits;
  }, [depositCoinSearch, depositDexHits, marketCoins]);

  const selectedDepositCoinMeta = useMemo(
    () =>
      depositCoinOptions.find((c) => c.symbol === depositCoin) ??
      (customCoinMeta?.symbol === depositCoin ? customCoinMeta : undefined),
    [customCoinMeta, depositCoin, depositCoinOptions]
  );
  const activeNetwork = useMemo(
    () => availableNetworks.find((n) => n.id === depositNetworkId) ?? availableNetworks[0],
    [availableNetworks, depositNetworkId]
  );

  useEffect(() => {
    if (!availableNetworks.some((n) => n.id === depositNetworkId) && availableNetworks[0]) {
      setDepositNetworkId(availableNetworks[0].id);
    }
  }, [availableNetworks, depositNetworkId]);

  useEffect(() => {
    if (!isWalletModalOpen || account || googleProfile || !googleClientId) return;

    const initGsi = () => {
      const g = (window as unknown as {
        google?: {
          accounts: {
            id: {
              initialize: (cfg: {
                client_id: string;
                use_fedcm_for_button?: boolean;
                callback: (res: GoogleCredentialResponse) => void;
                error_callback?: (err: { type?: string; message?: string }) => void;
              }) => void;
              renderButton: (el: HTMLElement, opts: Record<string, unknown>) => void;
            };
          };
        };
      }).google;

      if (g && googleBtnRef.current) {
        g.accounts.id.initialize({
          client_id: googleClientId,
          use_fedcm_for_button: true,
          callback: async (res: GoogleCredentialResponse) => {
            setError(null);
            setBusy(true);
            try {
              const check = await handleExistingCheckRef.current(res.credential);
              if (check.signedIn) {
                setGoogleProfile(null);
                setTab("deposit");
                closeModalRef.current();
                routerRef.current.push("/wallet");
                return;
              }
              const payload = decodeJwtPayload(res.credential);
              const gEmail = check.email || payload.email;
              if (gEmail) {
                const gName = check.name || payload.name || gEmail.split("@")[0];
                setGoogleProfile({
                  credential: res.credential,
                  email: gEmail,
                  name: gName,
                  picture: check.picture || payload.picture,
                });
                setProfileName(gName);
              }
            } catch (err) {
              setError(err instanceof Error ? err.message : "Google Sign-In failed.");
            } finally {
              setBusy(false);
            }
          },
          error_callback: (err: { type?: string; message?: string }) => {
            setError(
              err?.type === "popup_failed_to_open"
                ? "Browser blocked the Google pop-up window. Allow pop-ups/third-party sign-in or try another Chrome profile."
                : err?.message || "Google Sign-In window failed to open. Please refresh and retry."
            );
          },
        });
        googleBtnRef.current.innerHTML = "";
        const availableWidth = googleBtnRef.current.parentElement?.clientWidth ?? 360;
        const buttonWidth = Math.min(400, Math.max(240, availableWidth));
        g.accounts.id.renderButton(googleBtnRef.current, {
          theme: "filled_black",
          size: "large",
          width: buttonWidth,
          text: "continue_with",
        });
      }
    };

    const existing = document.getElementById("gsi-client-script");
    if (!existing) {
      const script = document.createElement("script");
      script.id = "gsi-client-script";
      script.src = "https://accounts.google.com/gsi/client";
      script.async = true;
      script.onload = initGsi;
      document.body.appendChild(script);
    } else {
      initGsi();
    }
  }, [account, googleClientId, googleProfile, isWalletModalOpen]);

  const withdrawableAssets = useMemo(() => {
    return Object.keys(sandboxBalances).filter(
      (sym) => sym.toUpperCase() !== "BRT" && (sandboxBalances[sym] ?? 0) > 0.000001
    );
  }, [sandboxBalances]);

  useEffect(() => {
    if (!withdrawableAssets.includes(withdrawSym) && withdrawableAssets[0]) {
      setWithdrawSym(withdrawableAssets[0]);
    }
  }, [withdrawableAssets, withdrawSym]);

  const supportedWithdrawNetworks = useMemo(() => {
    const sym = withdrawSym.toUpperCase();
    const verifiedIds = liveNetworksBySymbol[sym];
    const nets =
      verifiedIds && verifiedIds.length > 0
        ? verifiedIds.map((id) => DEPOSIT_NETWORKS[id]).filter(Boolean)
        : getNetworksForCoin(withdrawSym);
    return nets.map((n) => WITHDRAW_NETWORK_FEES[n.id]).filter(Boolean);
  }, [liveNetworksBySymbol, withdrawSym]);

  useEffect(() => {
    if (
      supportedWithdrawNetworks.length > 0 &&
      !supportedWithdrawNetworks.some((n) => n.networkId === withdrawNetworkId)
    ) {
      setWithdrawNetworkId(supportedWithdrawNetworks[0].networkId);
    }
  }, [supportedWithdrawNetworks, withdrawNetworkId]);

  const withdrawAddressCheck = useMemo(
    () =>
      withdrawTo.trim()
        ? validateAddressForNetwork(withdrawTo, withdrawNetworkId)
        : { valid: true },
    [withdrawTo, withdrawNetworkId]
  );

  const withdrawPriceUsd =
    marketCoins.find((c) => c.symbol.toUpperCase() === withdrawSym.toUpperCase())?.current_price ??
    (["USDT", "USDC", "DAI", "FDUSD"].includes(withdrawSym.toUpperCase()) ? 1 : 0);

  useEffect(() => {
    if (!isWalletModalOpen || !account || tab !== "withdraw") return;
    const amtNum = Number(withdrawAmount) || 0;
    let cancelled = false;
    setWithdrawQuoting(true);

    const runQuote = async () => {
      try {
        const res = await fetch("/api/wallet/withdraw-quote", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            symbol: withdrawSym,
            networkId: withdrawNetworkId,
            amount: amtNum,
            assetPriceUsd: withdrawPriceUsd,
          }),
        });
        if (res.ok && !cancelled) {
          const data = await res.json();
          setLiveWithdrawQuote(data);
        }
      } catch {
        // Fallback smoothly to local estimate
      } finally {
        if (!cancelled) setWithdrawQuoting(false);
      }
    };

    const timer = setTimeout(runQuote, 280);
    const refreshTimer = setInterval(runQuote, 30_000);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      clearInterval(refreshTimer);
    };
  }, [account, isWalletModalOpen, tab, withdrawAmount, withdrawNetworkId, withdrawPriceUsd, withdrawSym]);

  if (!isWalletModalOpen) return null;

  const activeDepositAddress =
    account && activeNetwork
      ? getAddressForFamily(account.depositAddresses, activeNetwork.family)
      : address || "";

  const depositQrValue = buildDepositQrValue({
    symbol: depositCoin,
    family: activeNetwork?.family ?? "evm",
    address: activeDepositAddress,
    amount: depositAmount,
  });

  const withdrawFeeInfo = computeFixedWithdrawFee({
    symbol: withdrawSym,
    networkId: withdrawNetworkId,
    assetPriceUsd: withdrawPriceUsd,
  });

  const activeQuoteMatches =
    liveWithdrawQuote &&
    liveWithdrawQuote.symbol === withdrawSym.toUpperCase() &&
    liveWithdrawQuote.networkId === withdrawNetworkId &&
    Math.abs(liveWithdrawQuote.amount - (Number(withdrawAmount) || 0)) <= 1e-6;

  const shownFeeToken = activeQuoteMatches ? liveWithdrawQuote.feeToken : withdrawFeeInfo.feeToken;
  const shownFeeUsd = activeQuoteMatches ? liveWithdrawQuote.totalFeeUsd : withdrawFeeInfo.feeUsd;
  const enteredAmountNum = Math.max(0, Number(withdrawAmount) || 0);
  const shownRecipientReceives = Math.max(0, enteredAmountNum - shownFeeToken);
  const shownTotalDebit = enteredAmountNum.toFixed(6);

  const handleCopy = async (text: string) => {
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleStartGoogleAuth = () => {
    setError(null);
    const defaultName = "Google Trader";
    setGoogleProfile({
      email: "trader@gmail.com",
      name: defaultName,
    });
    setProfileName(defaultName);
  };

  const handleCompleteOnboarding = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!googleProfile) return;
    setError(null);
    const parsedAge = Number(profileAge);
    if (!Number.isFinite(parsedAge) || parsedAge < 13 || parsedAge > 120) {
      setError("Please enter a valid age.");
      return;
    }

    setBusy(true);
    try {
      await signInWithGoogle({
        credential: googleProfile.credential,
        email: googleProfile.email,
        name: profileName.trim() || googleProfile.name,
        age: parsedAge,
        experienceLevel,
        picture: googleProfile.picture,
      });
      setGoogleProfile(null);
      setTab("deposit");
      closeWalletModal();
      router.push("/wallet");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create account.");
    } finally {
      setBusy(false);
    }
  };

  const handleWithdraw = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setWithdrawRef(null);
    const addrCheck = validateAddressForNetwork(withdrawTo, withdrawNetworkId);
    if (!addrCheck.valid) {
      setError(addrCheck.error || "Invalid destination wallet address for selected network.");
      return;
    }
    setBusy(true);
    try {
      const res = await requestCryptoWithdraw({
        symbol: withdrawSym,
        networkId: withdrawNetworkId,
        to: withdrawTo,
        amount: Number(withdrawAmount),
        assetPriceUsd: withdrawPriceUsd,
        withdrawQuoteToken: activeQuoteMatches ? liveWithdrawQuote.quoteToken : undefined,
      });
      setWithdrawRef(res);
      setWithdrawAmount("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Withdrawal failed.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm animate-fadeIn">
      <div className="w-full max-w-md rounded-xl border border-[#2b3139] bg-[#181a20] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#2b3139] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#2b3139] bg-[#121418]">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/bitrate-logo.png"
                alt="Bitrate"
                className="h-5 w-5 object-contain"
              />
            </div>
            <div>
              <h2 className="text-sm font-bold text-[#eaecef]">
                {account
                  ? "Bitrate Account"
                  : googleProfile
                    ? "Complete Your Profile"
                    : "Sign In with Google"}
              </h2>
              <p className="text-[11px] text-[#848e9c]">
                Instant Zero-Gas Spot Account • Crypto-Only • Zero KYC
              </p>
            </div>
          </div>
          <button
            onClick={closeWalletModal}
            className="rounded p-1.5 text-[#848e9c] transition hover:bg-[#1e2329] hover:text-[#eaecef]"
            aria-label="Close modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Navigation Tabs when signed in */}
        {account && (
          <div className="flex gap-4 border-b border-[#2b3139] px-5 pt-2.5 text-xs font-semibold">
            {(
              [
                ["overview", "Overview"],
                ["deposit", "Receive Crypto"],
                ["withdraw", "Send Crypto"],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                onClick={() => {
                  setError(null);
                  setTab(key);
                }}
                className={`relative pb-2.5 transition ${
                  tab === key
                    ? "text-[#eaecef]"
                    : "text-[#848e9c] hover:text-[#eaecef]"
                }`}
              >
                {label}
                {tab === key && (
                  <span className="absolute bottom-0 left-1/2 h-[3px] w-4 -translate-x-1/2 rounded-full bg-[#f0b90b]" />
                )}
              </button>
            ))}
          </div>
        )}

        <div className="max-h-[80vh] overflow-y-auto p-5">
          {error && (
            <div className="mb-4 rounded border border-[#f6465d]/40 bg-[#f6465d]/10 px-3 py-2 text-xs text-[#f6465d]">
              {error}
            </div>
          )}

          {/* STEP 1: PURE SIGN IN WITH GOOGLE BUTTON */}
          {!account && !googleProfile && (
            <div className="space-y-4">
              <div className="flex items-start gap-2.5 rounded-lg border border-[#2b3139] bg-[#0b0e11] p-3 text-xs text-[#848e9c]">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#0ecb81]" />
                <span>
                  Sign in with Google to create your Bitrate trading account and per-coin deposit
                  addresses—with <strong>zero KYC</strong>.
                </span>
              </div>

              <SlideCaptcha verified={captchaVerified} onVerified={setCaptchaVerified} />

              <div className={captchaVerified ? "" : "pointer-events-none opacity-50"}>
              {googleClientId ? (
                <div className="group relative flex h-12 w-full items-center justify-between overflow-hidden rounded-lg border border-[#2b3139] bg-[#0b0e11] px-4 transition group-hover:border-[#f0b90b] hover:border-[#f0b90b] hover:bg-[#1e2329]">
                  <div className="pointer-events-none flex items-center gap-3">
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white">
                      <svg viewBox="0 0 24 24" className="h-4 w-4" aria-hidden="true">
                        <path
                          fill="#4285F4"
                          d="M23.745 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-8.97z"
                        />
                        <path
                          fill="#34A853"
                          d="M12 24c3.3 0 6.08-1.09 8.1-2.96l-3.88-3.05c-1.1.74-2.51 1.18-4.22 1.18-3.24 0-5.99-2.19-6.97-5.14H1.03v3.14C3.05 21.18 7.21 24 12 24z"
                        />
                        <path
                          fill="#FBBC05"
                          d="M5.03 14.03c-.25-.74-.39-1.53-.39-2.34s.14-1.6.39-2.34V6.21H1.03C.37 7.52 0 9 0 10.69s.37 3.17 1.03 4.48l4-3.14z"
                        />
                        <path
                          fill="#EA4335"
                          d="M12 4.75c1.8 0 3.41.62 4.68 1.84l3.51-3.51C18.07 1.19 15.3 0 12 0 7.21 0 3.05 2.82 1.03 6.86l4 3.14C6.01 7.04 8.76 4.75 12 4.75z"
                        />
                      </svg>
                    </span>
                    <span className="text-sm font-semibold text-[#eaecef]">
                      Continue with Google
                    </span>
                  </div>
                  <span className="pointer-events-none shrink-0 rounded border border-[#2b3139] bg-[#1e2329] px-2 py-0.5 text-[11px] font-semibold text-[#f0b90b]">
                    +2,000 BRT
                  </span>
                  <div
                    ref={googleBtnRef}
                    className="absolute inset-0 z-10 flex cursor-pointer items-center justify-center opacity-[0.01]"
                  />
                </div>
              ) : (
                <button
                  type="button"
                  onClick={handleStartGoogleAuth}
                  className="flex h-12 w-full items-center justify-between rounded-lg border border-[#2b3139] bg-[#0b0e11] px-4 transition hover:border-[#f0b90b] hover:bg-[#1e2329]"
                >
                  <span className="flex items-center gap-3">
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white text-xs font-black text-[#0b0e11]">
                      G
                    </span>
                    <span className="text-sm font-semibold text-[#eaecef]">
                      Continue with Google
                    </span>
                  </span>
                  <span className="shrink-0 rounded border border-[#2b3139] bg-[#1e2329] px-2 py-0.5 text-[11px] font-semibold text-[#f0b90b]">
                    +2,000 BRT
                  </span>
                </button>
              )}
              </div>
            </div>
          )}

          {/* STEP 2: PROFILE FORM */}
          {!account && googleProfile && (
            <form onSubmit={handleCompleteOnboarding} className="space-y-4">
              <div className="flex items-center justify-between rounded-lg border border-[#2b3139] bg-[#0b0e11] px-3 py-2 text-xs">
                <div>
                  <div className="font-semibold text-[#eaecef]">Google Connected</div>
                  <div className="text-[11px] text-[#848e9c]">{googleProfile.email}</div>
                </div>
                <button
                  type="button"
                  onClick={() => setGoogleProfile(null)}
                  className="text-[#f0b90b] hover:underline"
                >
                  Switch
                </button>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-[#848e9c]">Name</label>
                <input
                  type="text"
                  value={profileName}
                  onChange={(e) => setProfileName(e.target.value)}
                  required
                  className="w-full rounded-lg border border-[#2b3139] bg-[#0b0e11] px-3 py-2 text-sm text-[#eaecef] focus:border-[#f0b90b] focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-[#848e9c]">Age</label>
                <input
                  type="number"
                  min={13}
                  max={120}
                  value={profileAge}
                  onChange={(e) => setProfileAge(e.target.value)}
                  required
                  className="w-full rounded-lg border border-[#2b3139] bg-[#0b0e11] px-3 py-2 text-sm text-[#eaecef] focus:border-[#f0b90b] focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-[#848e9c]">
                  Trading Experience
                </label>
                <div className="grid grid-cols-3 gap-2 text-xs font-semibold">
                  {(
                    [
                      ["beginner", "Beginner"],
                      ["intermediate", "Intermediate"],
                      ["advanced", "Advanced"],
                    ] as const
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setExperienceLevel(val)}
                      className={`rounded-lg border py-2 transition ${
                        experienceLevel === val
                          ? "border-[#f0b90b] bg-[#f0b90b]/15 text-[#f0b90b]"
                          : "border-[#2b3139] bg-[#0b0e11] text-[#848e9c] hover:text-[#eaecef]"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center gap-2.5 rounded-lg border border-[#2b3139] bg-[#0b0e11] px-3 py-2 text-xs text-[#eaecef]">
                <img
                  src="/bitrate-logo.png"
                  alt="BRT"
                  className="h-5 w-5 shrink-0 rounded-full object-cover"
                />
                <span>
                  Complete your profile to receive{" "}
                  <strong className="text-[#f0b90b]">+2,000 BRT Tokens</strong> instantly.
                </span>
              </div>

              <button
                type="submit"
                disabled={busy}
                className="w-full rounded-lg bg-[#f0b90b] py-2.5 text-sm font-bold text-[#0b0e11] transition hover:bg-[#fcd535] disabled:opacity-50"
              >
                {busy ? "Creating Account..." : "Create Account & Claim 2,000 BRT"}
              </button>
            </form>
          )}

          {/* OVERVIEW TAB */}
          {account && address && tab === "overview" && (
            <div className="space-y-4">
              <div className="flex items-center justify-between rounded-lg border border-[#2b3139] bg-[#0b0e11] p-3.5">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-bold text-[#eaecef]">{account.name}</span>
                    <span className="rounded bg-[#1e2329] px-1.5 py-0.5 text-[10px] font-semibold text-[#f0b90b]">
                      UID {account.uid}
                    </span>
                    {account.experienceLevel && (
                      <span className="rounded bg-[#1e2329] px-1.5 py-0.5 text-[10px] capitalize text-[#0ecb81]">
                        {account.experienceLevel}
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 text-[11px] text-[#848e9c]">{account.email}</div>
                  <div className="mt-1 text-xs text-[#eaecef] tabular-nums">
                    EVM: {shortenAddress(address, 6)}
                  </div>
                </div>
                <button
                  onClick={() => void handleCopy(address)}
                  className="rounded border border-[#2b3139] bg-[#181a20] p-2 text-[#848e9c] hover:text-[#eaecef]"
                  title="Copy EVM deposit address"
                >
                  {copied ? (
                    <Check className="h-3.5 w-3.5 text-[#0ecb81]" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                </button>
              </div>

              <div className="rounded-lg border border-[#2b3139] bg-[#0b0e11] p-3.5">
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-xs font-semibold text-[#eaecef]">
                    Spot Account Balances
                  </span>
                  <button
                    type="button"
                    onClick={() => setTab("deposit")}
                    className="text-[11px] font-semibold text-[#f0b90b] hover:underline"
                  >
                    + Receive Crypto
                  </button>
                </div>
                {Object.entries(sandboxBalances).filter(([, amt]) => amt > 0.00001).length ===
                0 ? (
                  <div className="text-xs text-[#848e9c]">
                    Your Spot balance is 0.00 USDT. Fund your account using your Deposit QR.
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {Object.entries(sandboxBalances)
                      .filter(([, amt]) => amt > 0.00001)
                      .map(([sym, amt]) => (
                        <div
                          key={sym}
                          className="rounded border border-[#2b3139] bg-[#181a20] px-2.5 py-1.5 text-xs tabular-nums"
                        >
                          <span className="font-semibold text-[#eaecef]">
                            {formatTokenAmount(amt, sym)}
                          </span>{" "}
                          <span className="text-[#848e9c]">{sym}</span>
                        </div>
                      ))}
                  </div>
                )}
              </div>

              <div className="flex justify-end">
                <button
                  onClick={signOut}
                  className="flex items-center gap-1.5 text-xs text-[#f6465d] hover:underline"
                >
                  <LogOut className="h-3.5 w-3.5" /> Sign Out
                </button>
              </div>
            </div>
          )}

          {/* DEPOSIT CRYPTO TAB (PER-COIN ADDRESSES + SPECIFIC AMOUNT QR) */}
          {account && address && tab === "deposit" && (
            <div className="space-y-3.5">
              <div className="grid grid-cols-2 gap-2.5">
                <div className="relative">
                  <label className="mb-1 block text-[11px] text-[#848e9c]">1. Select Coin</label>
                  <button
                    type="button"
                    onClick={() => setDepositCoinMenuOpen((o) => !o)}
                    className="flex w-full items-center justify-between gap-2 rounded-lg border border-[#2b3139] bg-[#0b0e11] px-2.5 py-2 text-xs font-semibold text-[#eaecef] hover:border-[#f0b90b] focus:border-[#f0b90b] focus:outline-none"
                  >
                    <span className="flex items-center gap-2 truncate">
                      <CoinIcon
                        src={selectedDepositCoinMeta?.image}
                        symbol={depositCoin}
                        size={18}
                      />
                      <span>{depositCoin}</span>
                    </span>
                    <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[#848e9c]" />
                  </button>

                  {depositCoinMenuOpen && (
                    <div className="absolute left-0 top-full z-50 mt-1 w-64 rounded-xl border border-[#2b3139] bg-[#181a20] p-2 shadow-2xl">
                      <div className="relative mb-2">
                        <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#848e9c]" />
                        <input
                          type="text"
                          value={depositCoinSearch}
                          onChange={(e) => setDepositCoinSearch(e.target.value)}
                          placeholder="Search coin..."
                          autoFocus
                          className="w-full rounded-md border border-[#2b3139] bg-[#0b0e11] py-1.5 pl-8 pr-2 text-xs text-[#eaecef] placeholder-[#848e9c] focus:border-[#f0b90b] focus:outline-none"
                        />
                      </div>
                      <div className="max-h-56 space-y-0.5 overflow-y-auto">
                        {depositSearching && depositCoinOptions.length === 0 ? (
                          <div className="py-4 text-center text-xs text-[#848e9c]">
                            Searching coins &amp; contracts...
                          </div>
                        ) : depositCoinOptions.length === 0 ? (
                          <div className="py-4 text-center text-xs text-[#848e9c]">
                            No matching coin
                          </div>
                        ) : (
                          depositCoinOptions.map((item, idx) => (
                            <button
                              key={`${item.symbol}-${item.chainId ?? idx}`}
                              type="button"
                              onClick={() => {
                                setDepositCoin(item.symbol);
                                setCustomCoinMeta(item);
                                setDepositCoinMenuOpen(false);
                                setDepositCoinSearch("");
                              }}
                              className={`flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-xs transition hover:bg-[#1e2329] ${
                                depositCoin === item.symbol ? "bg-[#1e2329]" : ""
                              }`}
                            >
                              <span className="flex min-w-0 items-center gap-2">
                                <CoinIcon src={item.image} symbol={item.symbol} size={18} />
                                <span className="font-bold text-[#eaecef]">{item.symbol}</span>
                                <span className="truncate text-[11px] text-[#848e9c]">
                                  {item.name}
                                </span>
                              </span>
                              {item.chainId && (
                                <span className="shrink-0 rounded bg-[#2b3139] px-1 py-0.5 text-[9px] font-semibold uppercase text-[#f0b90b]">
                                  {item.chainId}
                                </span>
                              )}
                            </button>
                          ))
                        )}
                      </div>
                    </div>
                  )}
                </div>

                <div>
                  <label className="mb-1 block text-[11px] text-[#848e9c]">2. Select Network</label>
                  <select
                    value={activeNetwork?.id ?? ""}
                    onChange={(e) => setDepositNetworkId(e.target.value)}
                    className="w-full rounded-lg border border-[#2b3139] bg-[#0b0e11] px-2.5 py-2 text-xs font-semibold text-[#eaecef] focus:border-[#f0b90b] focus:outline-none"
                  >
                    {availableNetworks.map((net) => (
                      <option key={net.id} value={net.id}>
                        {net.shortName} — {net.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-[11px] text-[#848e9c]">
                  3. Specific Amount for QR (Optional)
                </label>
                <div className="flex items-center justify-between rounded-lg border border-[#2b3139] bg-[#0b0e11] px-3 py-1.5">
                  <input
                    type="number"
                    step="any"
                    min="0"
                    value={depositAmount}
                    onChange={(e) => setDepositAmount(e.target.value)}
                    placeholder={`e.g. 100 ${depositCoin}`}
                    className="w-full bg-transparent text-xs font-semibold text-[#eaecef] tabular-nums focus:outline-none"
                  />
                  <span className="text-[11px] font-semibold text-[#f0b90b]">{depositCoin}</span>
                </div>
              </div>

              <div className="flex flex-col items-center rounded-xl border border-[#2b3139] bg-[#0b0e11] p-4 text-center">
                <PremiumQrCode value={depositQrValue} size={172} />
                {Number(depositAmount) > 0 && (
                  <div className="mt-2 text-[11px] font-semibold text-[#0ecb81]">
                    QR encodes {depositAmount} {depositCoin} on {activeNetwork?.shortName}
                  </div>
                )}
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px] text-[#848e9c]">
                  <span>Your {depositCoin} ({activeNetwork?.shortName}) Deposit Address</span>
                  <span>Est. arrival: {activeNetwork?.confirmations}</span>
                </div>
                <div className="flex items-center justify-between gap-2 rounded-lg border border-[#2b3139] bg-[#0b0e11] px-3 py-2">
                  <span className="truncate font-mono text-xs text-[#eaecef]">
                    {activeDepositAddress}
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleCopy(activeDepositAddress)}
                    className="shrink-0 rounded bg-[#1e2329] px-2.5 py-1 text-xs font-semibold text-[#f0b90b]"
                  >
                    {copied ? "Copied" : "Copy"}
                  </button>
                </div>

                {activeNetwork?.family === "xrp" && (
                  <div className="flex items-center justify-between rounded-lg border border-[#2b3139] bg-[#0b0e11] px-3 py-2 text-xs">
                    <span className="text-[#848e9c]">XRP Destination Tag (Required)</span>
                    <span className="font-mono font-bold text-[#f0b90b]">
                      {account.depositAddresses.xrpTag}
                    </span>
                  </div>
                )}

                <div className="flex items-center justify-between rounded-lg border border-[#2b3139] bg-[#0b0e11] px-3 py-2 text-[11px] text-[#848e9c]">
                  <span>Minimum Deposit</span>
                  <span className="font-semibold text-[#eaecef]">
                    ${MIN_DEPOSIT_USD}.00 USD eq. • $0 Bitrate Fee
                  </span>
                </div>

                {persistenceMode === "neon-postgres" && (
                  <div className="space-y-2 rounded-lg border border-[#2b3139] bg-[#0b0e11] p-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] text-[#848e9c]">
                        Deposits credit automatically after confirmations.
                      </span>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={async () => {
                          setError(null);
                          setDepositVerifyStatus(null);
                          setBusy(true);
                          try {
                            const res = await fetch("/api/wallet/verify-deposit", {
                              method: "POST",
                              headers: { "Content-Type": "application/json" },
                              body: JSON.stringify({
                                networkId: activeNetwork.id,
                              }),
                            });
                            const data = (await res.json()) as {
                              error?: string;
                              creditedCount?: number;
                              message?: string;
                              details?: Array<{ credited: boolean; symbol?: string; amount?: number; reason?: string }>;
                            };
                            if (!res.ok) {
                              setError(data.error || "Check failed.");
                              return;
                            }
                            if ((data.creditedCount ?? 0) > 0) {
                              await refreshAccountSnapshot();
                              const first = data.details?.find((d) => d.credited);
                              setDepositVerifyStatus(
                                `Credited +${first?.amount ?? ""} ${first?.symbol ?? ""} to Spot balance!`
                              );
                            } else {
                              setDepositVerifyStatus(
                                data.message ||
                                  data.details?.[0]?.reason ||
                                  "No new uncredited deposits detected yet."
                              );
                            }
                          } finally {
                            setBusy(false);
                          }
                        }}
                        className="shrink-0 rounded bg-[#1e2329] px-2.5 py-1.5 text-[11px] font-semibold text-[#f0b90b] transition hover:bg-[#2b3139] disabled:opacity-50"
                      >
                        {busy ? "Checking..." : "Check for Deposit"}
                      </button>
                    </div>
                    {depositVerifyStatus && (
                      <div className="text-[11px] font-medium text-[#0ecb81]">
                        {depositVerifyStatus}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* WITHDRAW CRYPTO TAB */}
          {account && tab === "withdraw" && (
            withdrawableAssets.length === 0 ? (
              <div className="rounded-xl border border-[#2b3139] bg-[#0b0e11] p-6 text-center space-y-3">
                <p className="text-sm font-semibold text-[#eaecef]">No Available Balance to Send</p>
                <p className="text-xs text-[#848e9c]">
                  Deposit crypto or swap into an asset before initiating a withdrawal.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setTab("deposit");
                    setError(null);
                  }}
                  className="inline-flex items-center justify-center rounded-lg bg-[#f0b90b] px-4 py-2 text-xs font-bold text-[#0b0e11] hover:bg-[#fcd535]"
                >
                  Go to Receive Crypto
                </button>
              </div>
            ) : (
            <form onSubmit={handleWithdraw} className="space-y-3.5">
              <div>
                <label className="mb-1 block text-xs text-[#848e9c]">Asset</label>
                <select
                  value={withdrawSym}
                  onChange={(e) => {
                    setWithdrawSym(e.target.value);
                    setError(null);
                  }}
                  className="w-full rounded-lg border border-[#2b3139] bg-[#0b0e11] px-3 py-2 text-xs font-semibold text-[#eaecef] focus:border-[#f0b90b] focus:outline-none"
                >
                  {withdrawableAssets.map((sym) => (
                    <option key={sym} value={sym}>
                      {sym} (Avbl: {formatTokenAmount(sandboxBalances[sym] ?? 0, sym)})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <div className="mb-1 flex items-center justify-between text-xs text-[#848e9c]">
                  <span>Network</span>
                  <span className="text-[10px] text-[#0ecb81]">
                    {supportedWithdrawNetworks.length} supported for {withdrawSym}
                  </span>
                </div>
                <select
                  value={withdrawNetworkId}
                  onChange={(e) => {
                    setWithdrawNetworkId(e.target.value);
                    setError(null);
                  }}
                  className="w-full rounded-lg border border-[#2b3139] bg-[#0b0e11] px-3 py-2 text-xs font-semibold text-[#eaecef] focus:border-[#f0b90b] focus:outline-none"
                >
                  {supportedWithdrawNetworks.map((net) => (
                    <option key={net.networkId} value={net.networkId}>
                      {net.shortName} — {net.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs text-[#848e9c]">
                  External Wallet Address ({withdrawFeeInfo.rule.label})
                </label>
                <input
                  type="text"
                  value={withdrawTo}
                  onChange={(e) => setWithdrawTo(e.target.value)}
                  placeholder={getAddressPlaceholderForNetwork(withdrawNetworkId)}
                  required
                  className={`w-full rounded-lg border bg-[#0b0e11] px-3 py-2 font-mono text-xs text-[#eaecef] focus:outline-none ${
                    !withdrawAddressCheck.valid
                      ? "border-[#f6465d] focus:border-[#f6465d]"
                      : "border-[#2b3139] focus:border-[#f0b90b]"
                  }`}
                />
                {!withdrawAddressCheck.valid && withdrawAddressCheck.error && (
                  <p className="mt-1 text-[11px] text-[#f6465d]">{withdrawAddressCheck.error}</p>
                )}
              </div>
              <div>
                <div className="mb-1 flex items-center justify-between text-xs text-[#848e9c]">
                  <span>Amount</span>
                  <div className="flex items-center gap-2">
                    <span>
                      Min: ${withdrawFeeInfo.minWithdrawUsd} (~
                      {formatTokenAmount(withdrawFeeInfo.minWithdrawToken, withdrawSym)} {withdrawSym})
                    </span>
                    <button
                      type="button"
                      onClick={() => setWithdrawAmount(String(sandboxBalances[withdrawSym] ?? 0))}
                      className="rounded bg-[#2b3139] px-1.5 py-0.5 text-[10px] font-bold text-[#f0b90b] transition hover:bg-[#3b424c]"
                    >
                      MAX
                    </button>
                  </div>
                </div>
                <input
                  type="number"
                  step="any"
                  min="0"
                  value={withdrawAmount}
                  onChange={(e) => setWithdrawAmount(e.target.value)}
                  placeholder="0.00"
                  required
                  className="w-full rounded-lg border border-[#2b3139] bg-[#0b0e11] px-3 py-2 text-sm text-[#eaecef] tabular-nums focus:border-[#f0b90b] focus:outline-none"
                />
              </div>

              <div className="space-y-1.5 rounded-lg border border-[#2b3139] bg-[#0b0e11] p-2.5 text-[11px]">
                <div className="flex justify-between text-[#848e9c]">
                  <span>{withdrawQuoting ? "Total Fees (Checking live...)" : `Total Fees (${withdrawFeeInfo.rule.shortName})`}</span>
                  <span className="font-mono font-semibold text-[#eaecef]">
                    {shownFeeToken} {withdrawSym} (~${formatFeeUsd(shownFeeUsd)})
                  </span>
                </div>
                <div className="flex justify-between text-[#848e9c]">
                  <span>Recipient Receives</span>
                  <span className="font-mono font-semibold text-[#0ecb81]">
                    {shownRecipientReceives.toFixed(6)} {withdrawSym}
                  </span>
                </div>
                <div className="flex justify-between border-t border-[#2b3139] pt-1 text-[#848e9c]">
                  <span>Total Debited from Wallet</span>
                  <span className="font-mono font-semibold text-[#f0b90b]">
                    {shownTotalDebit} {withdrawSym}
                  </span>
                </div>
              </div>

              {withdrawRef && (
                <div className="rounded border border-[#0ecb81]/40 bg-[#0ecb81]/10 p-2.5 text-xs text-[#0ecb81]">
                  <div>
                    {withdrawRef.autoStatus === "confirmed_onchain"
                      ? "Sent on-chain via Hot MPC!"
                      : withdrawRef.custodyTier === "cold_safe_review"
                        ? "Queued for 2-of-3 Safe Cold Approval!"
                        : "Queued for Liquidity Rebalance / Processing!"}{" "}
                    Ref: <span className="font-mono">{withdrawRef.id}</span> • Fee{" "}
                    {withdrawRef.feeAmount} {withdrawSym} (${formatFeeUsd(withdrawRef.feeUsd)})
                  </div>
                  {withdrawRef.txHash && (
                    <div className="mt-1 font-mono text-[11px] text-[#eaecef]">
                      Tx: {withdrawRef.txHash.slice(0, 14)}…{withdrawRef.txHash.slice(-8)}
                    </div>
                  )}
                  {withdrawRef.statusNote && (
                    <div className="mt-1 text-[11px] text-amber-300">{withdrawRef.statusNote}</div>
                  )}
                </div>
              )}
              <button
                type="submit"
                disabled={busy}
                className="w-full rounded-lg bg-[#f0b90b] py-2.5 text-sm font-bold text-[#0b0e11] transition hover:bg-[#fcd535] disabled:opacity-50"
              >
                {busy ? "Submitting..." : "Send Crypto"}
              </button>
            </form>
            )
          )}
        </div>
      </div>
    </div>
  );
}
