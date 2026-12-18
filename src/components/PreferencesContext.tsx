"use client";

import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import type { MarketCoin } from "@/lib/types";

export type ThemeMode = "dark" | "light";

export interface CurrencyOption {
  code: string;
  symbol: string;
  label: string;
}

export interface LanguageOption {
  code: string;
  nativeName: string;
  englishName: string;
}

export const CURRENCIES: CurrencyOption[] = [
  { code: "USD", symbol: "$", label: "USD-$" },
  { code: "INR", symbol: "₹", label: "INR-₹" },
  { code: "EUR", symbol: "€", label: "EUR-€" },
  { code: "GBP", symbol: "£", label: "GBP-£" },
  { code: "AED", symbol: "د.إ", label: "AED-د.إ" },
  { code: "JPY", symbol: "¥", label: "JPY-¥" },
  { code: "AUD", symbol: "A$", label: "AUD-A$" },
  { code: "CAD", symbol: "C$", label: "CAD-C$" },
  { code: "SGD", symbol: "S$", label: "SGD-S$" },
  { code: "TRY", symbol: "₺", label: "TRY-₺" },
  { code: "KRW", symbol: "₩", label: "KRW-₩" },
  { code: "BRL", symbol: "R$", label: "BRL-R$" },
];

export const LANGUAGES: LanguageOption[] = [
  { code: "en", nativeName: "English", englishName: "English" },
  { code: "hi", nativeName: "हिन्दी", englishName: "Hindi" },
  { code: "ar", nativeName: "العربية", englishName: "Arabic" },
  { code: "es", nativeName: "Español", englishName: "Spanish" },
  { code: "fr", nativeName: "Français", englishName: "French" },
  { code: "de", nativeName: "Deutsch", englishName: "German" },
  { code: "pt", nativeName: "Português", englishName: "Portuguese" },
  { code: "ja", nativeName: "日本語", englishName: "Japanese" },
  { code: "ko", nativeName: "한국어", englishName: "Korean" },
  { code: "tr", nativeName: "Türkçe", englishName: "Turkish" },
  { code: "zh", nativeName: "简体中文", englishName: "Chinese (Simplified)" },
];

const TRANSLATIONS: Record<string, Record<string, string>> = {
  en: { markets: "Markets", spot: "Spot", swap: "Swap", assets: "Assets", about: "About", brtToken: "BRT Token", overview: "Markets Overview", signIn: "Sign In with Google", deposit: "Receive" },
  hi: { markets: "बाज़ार", spot: "स्पॉट", swap: "स्वैप", assets: "एसेट्स", about: "हमारे बारे में", brtToken: "BRT टोकन", overview: "बाज़ार अवलोकन", signIn: "Google से साइन इन करें", deposit: "डिपॉज़िट" },
  ar: { markets: "الأسواق", spot: "تداول فوري", swap: "تبديل", assets: "الأصول", about: "من نحن", overview: "نظرة عامة على الأسواق", signIn: "تسجيل الدخول عبر Google", deposit: "إيداع" },
  es: { markets: "Mercados", spot: "Spot", swap: "Intercambiar", assets: "Activos", about: "Acerca de", overview: "Resumen de Mercados", signIn: "Iniciar con Google", deposit: "Depositar" },
  fr: { markets: "Marchés", spot: "Spot", swap: "Échanger", assets: "Actifs", about: "À propos", overview: "Aperçu des Marchés", signIn: "Connexion Google", deposit: "Dépôt" },
  de: { markets: "Märkte", spot: "Spot", swap: "Tauschen", assets: "Vermögen", about: "Über uns", overview: "Marktübersicht", signIn: "Mit Google anmelden", deposit: "Einzahlen" },
  pt: { markets: "Mercados", spot: "Spot", swap: "Converter", assets: "Ativos", about: "Sobre", overview: "Visão dos Mercados", signIn: "Entrar com Google", deposit: "Depositar" },
  ja: { markets: "マーケット", spot: "現物", swap: "スワップ", assets: "資産", about: "概要", overview: "マーケット概要", signIn: "Googleでログイン", deposit: "入金" },
  ko: { markets: "마켓", spot: "현물", swap: "스왑", assets: "자산", about: "소개", overview: "마켓 개요", signIn: "Google 로그인", deposit: "입금" },
  tr: { markets: "Piyasalar", spot: "Spot", swap: "Takas", assets: "Varlıklar", about: "Hakkımızda", overview: "Piyasa Özeti", signIn: "Google ile Giriş", deposit: "Yatır" },
  zh: { markets: "行情", spot: "现货", swap: "闪兑", assets: "资产", about: "关于我们", overview: "市场概览", signIn: "Google 登录", deposit: "充值" },
};

interface PreferencesContextValue {
  theme: ThemeMode;
  toggleTheme: () => void;
  language: string;
  setLanguage: (code: string) => void;
  currency: CurrencyOption;
  setCurrencyCode: (code: string) => void;
  fxRate: number;
  favorites: string[];
  favoriteCoins: Record<string, MarketCoin>;
  toggleFavorite: (coinOrId: string | MarketCoin) => void;
  isFavorite: (coinId: string) => boolean;
  formatMoney: (usdValue: number | null | undefined) => string;
  formatCompactMoney: (usdValue: number | null | undefined) => string;
  t: (key: string) => string;
}

const PreferencesContext = createContext<PreferencesContextValue | null>(null);

export function PreferencesProvider({ children }: { children: React.ReactNode }) {
  const [theme, setTheme] = useState<ThemeMode>("dark");
  const [language, setLanguageState] = useState<string>("en");
  const [currencyCode, setCurrencyCodeState] = useState<string>("USD");
  const [rates, setRates] = useState<Record<string, number>>({ USD: 1 });
  const [favorites, setFavorites] = useState<string[]>([]);
  const [favoriteCoins, setFavoriteCoins] = useState<Record<string, MarketCoin>>({});

  useEffect(() => {
    try {
      const savedTheme = window.localStorage.getItem("apexdex_theme") as ThemeMode | null;
      const savedLang = window.localStorage.getItem("apexdex_lang");
      const savedCur = window.localStorage.getItem("apexdex_currency");
      const savedFavs = window.localStorage.getItem("bitdeck_favorites_v1");
      const savedFavCoins = window.localStorage.getItem("bitdeck_favorite_coins_v1");
      let favIds: string[] = [];
      let favCoinMap: Record<string, MarketCoin> = {};
      if (savedTheme === "light" || savedTheme === "dark") setTheme(savedTheme);
      if (savedLang) setLanguageState(savedLang);
      if (savedCur) setCurrencyCodeState(savedCur);
      if (savedFavs) {
        const parsed = JSON.parse(savedFavs);
        if (Array.isArray(parsed)) {
          favIds = parsed.filter((x): x is string => typeof x === "string");
          setFavorites(favIds);
        }
      }
      if (savedFavCoins) {
        const parsedMap = JSON.parse(savedFavCoins) as Record<string, MarketCoin>;
        if (parsedMap && typeof parsedMap === "object") {
          favCoinMap = parsedMap;
          setFavoriteCoins(parsedMap);
        }
      }

      // Hydrate any legacy favorited dex-* IDs that didn't have cached metadata yet
      const missingDexIds = favIds.filter((id) => id.startsWith("dex-") && !favCoinMap[id]);
      if (missingDexIds.length > 0) {
        void (async () => {
          const resolved: Record<string, MarketCoin> = {};
          for (const dexId of missingDexIds.slice(0, 12)) {
            const parts = dexId.split("-");
            const addr = parts.slice(2).join("-");
            if (!addr) continue;
            try {
              const res = await fetch(`/api/token-lookup?q=${encodeURIComponent(addr)}`);
              if (res.ok) {
                const json = (await res.json()) as { tokens?: MarketCoin[] };
                const hit =
                  json.tokens?.find((tok) => tok.id === dexId) ?? json.tokens?.[0];
                if (hit) resolved[dexId] = { ...hit, id: dexId };
              }
            } catch {
              // Ignore lookup failure
            }
          }
          if (Object.keys(resolved).length > 0) {
            setFavoriteCoins((prev) => {
              const merged = { ...prev, ...resolved };
              try {
                window.localStorage.setItem("bitdeck_favorite_coins_v1", JSON.stringify(merged));
              } catch {
                // Ignore
              }
              return merged;
            });
          }
        })();
      }
    } catch {
      // Ignore storage errors
    }

    const loadFx = async () => {
      try {
        const res = await fetch("/api/fx");
        if (res.ok) {
          const json = (await res.json()) as { rates?: Record<string, number> };
          if (json.rates) setRates(json.rates);
        }
      } catch {
        // Keep USD=1 fallback
      }
    };
    void loadFx();
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === "light") {
      root.classList.remove("dark");
      root.classList.add("light");
    } else {
      root.classList.remove("light");
      root.classList.add("dark");
    }
    try {
      window.localStorage.setItem("apexdex_theme", theme);
    } catch {
      // Ignore
    }
  }, [theme]);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === "dark" ? "light" : "dark"));
  }, []);

  const setLanguage = useCallback((code: string) => {
    setLanguageState(code);
    try {
      window.localStorage.setItem("apexdex_lang", code);
    } catch {
      // Ignore
    }
  }, []);

  const setCurrencyCode = useCallback((code: string) => {
    setCurrencyCodeState(code);
    try {
      window.localStorage.setItem("apexdex_currency", code);
    } catch {
      // Ignore
    }
  }, []);

  const toggleFavorite = useCallback((coinOrId: string | MarketCoin) => {
    const coinId = typeof coinOrId === "string" ? coinOrId : coinOrId.id;
    const coinObj = typeof coinOrId === "string" ? null : coinOrId;

    setFavorites((prev) => {
      const exists = prev.includes(coinId);
      const next = exists ? prev.filter((id) => id !== coinId) : [coinId, ...prev];
      try {
        window.localStorage.setItem("bitdeck_favorites_v1", JSON.stringify(next));
      } catch {
        // Ignore
      }
      setFavoriteCoins((prevMap) => {
        const updatedMap = { ...prevMap };
        if (exists) {
          delete updatedMap[coinId];
        } else if (coinObj) {
          updatedMap[coinId] = coinObj;
        }
        try {
          window.localStorage.setItem("bitdeck_favorite_coins_v1", JSON.stringify(updatedMap));
        } catch {
          // Ignore
        }
        return updatedMap;
      });
      return next;
    });
  }, []);

  const isFavorite = useCallback((coinId: string) => favorites.includes(coinId), [favorites]);

  const currency = CURRENCIES.find((c) => c.code === currencyCode) ?? CURRENCIES[0];
  const fxRate = rates[currency.code] ?? 1;

  const formatMoney = useCallback(
    (usdValue: number | null | undefined) => {
      if (usdValue === null || usdValue === undefined || Number.isNaN(usdValue)) {
        return `${currency.symbol}0.00`;
      }
      const converted = usdValue * fxRate;
      const abs = Math.abs(converted);
      if (abs === 0) return `${currency.symbol}0.00`;
      if (abs < 0.0001) return `${currency.symbol}${converted.toFixed(8)}`;
      if (abs < 0.01) return `${currency.symbol}${converted.toFixed(6)}`;
      if (abs < 1) return `${currency.symbol}${converted.toFixed(4)}`;
      return `${currency.symbol}${converted.toLocaleString("en-US", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })}`;
    },
    [currency.symbol, fxRate]
  );

  const formatCompactMoney = useCallback(
    (usdValue: number | null | undefined) => {
      if (usdValue === null || usdValue === undefined || Number.isNaN(usdValue)) {
        return `${currency.symbol}0`;
      }
      const converted = usdValue * fxRate;
      return `${currency.symbol}${new Intl.NumberFormat("en-US", {
        notation: "compact",
        maximumFractionDigits: 2,
      }).format(converted)}`;
    },
    [currency.symbol, fxRate]
  );

  const t = useCallback(
    (key: string) => TRANSLATIONS[language]?.[key] ?? TRANSLATIONS.en[key] ?? key,
    [language]
  );

  return (
    <PreferencesContext.Provider
      value={{
        theme,
        toggleTheme,
        language,
        setLanguage,
        currency,
        setCurrencyCode,
        fxRate,
        favorites,
        favoriteCoins,
        toggleFavorite,
        isFavorite,
        formatMoney,
        formatCompactMoney,
        t,
      }}
    >
      {children}
    </PreferencesContext.Provider>
  );
}

export function usePreferences() {
  const ctx = useContext(PreferencesContext);
  if (!ctx) throw new Error("usePreferences must be used inside PreferencesProvider");
  return ctx;
}
