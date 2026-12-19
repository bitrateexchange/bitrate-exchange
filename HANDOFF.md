# Bitrate Exchange — Agent Handoff & Context Guide

> **Purpose:** Read this file first if you are a fresh AI agent picking up **Bitrate Exchange** (`https://www.bitratedex.com`). It contains the full production architecture, business rules, external services, and launch checklist — **with zero secrets**.

---

## 1. Product Overview
- **Name:** Bitrate Exchange (`bitratedex.com`)
- **Primary URL:** `https://www.bitratedex.com`
- **Stack:** Next.js 15 App Router, React 19, Tailwind CSS, TypeScript, Neon Postgres (`@neondatabase/serverless`), Turnkey MPC, viem, Alchemy Webhooks, 0x v2 Swap API, Vercel.
- **Onboarding:** Zero-KYC, Google OAuth instant sign-in (`bitrate-exchange` Google Cloud project). Every new user gets multi-chain deposit addresses provisioned via Turnkey MPC and a **`2,000 BRT`** signup reward (`+1,000 BRT` per link-based referral via `?ref=<uid>`).

---

## 2. Production Configuration & Chain Mode
- **Vercel Env Var:** `BITRATE_CHAIN_MODE` = **`mainnet`** (set in Production, Preview, Development).
  - Switching `BITRATE_CHAIN_MODE` changes which blockchains/RPCs Bitrate talks to (`mainnet` vs `testnet`); it does **not** wipe Neon Postgres `spot_balances`.
- **Supported Networks (5 EVM + 4 Non-EVM):**
  - **EVM (Alchemy webhooks + 0x swaps + Across/Relay/LI.FI bridges):** `erc20` (Ethereum), `bep20` (BNB Smart Chain), `base` (Base), `arbitrum` (Arbitrum), `polygon` (Polygon).
  - **Non-EVM (Turnkey MPC custody + `Check for Deposit` + `< $10k` auto-payout when Hot Vault is funded):** `btc` (Bitcoin), `sol` (Solana), `trc20` (TRON), `xrp` (XRP Ledger).
- **Important Network Rule (`src/lib/deposit-networks.ts`):**
  - `BTC` Deposit/Withdraw dropdown is intentionally restricted to `["btc", "bep20"]` (matching Binance). Wrapped-BTC contracts (`WBTC`/`cbBTC`) exist in `src/lib/server/evm-tokens.ts` for backend reference only.
  - Long-tail / DexScreener EVM altcoins (e.g. `ANET`) are resolved **server-side** in `src/lib/server/prices.ts` (Binance → CoinGecko → DexScreener) and `src/lib/server/evm-tokens.ts` (`resolveEvmTokenContract()`).

---

## 3. Unified Fee & Revenue Model (`src/lib/fees.ts`)
All fees credit atomically to `FEE_TREASURY_UID` (`BITRATE_TREASURY`) and can be swept to the Owner Profit Wallet from `/admin` → **`Sweep Profit`**:
- **Spot Buy / Sell & Instant Swap:** **`0.08%`** (`BITDECK_SPOT_FEE_BPS = 8`). Server-side `/api/quote` issues HMAC-signed 25s `quoteToken`.
- **Limit Orders:** **`0.08%`** (`BITRATE_LIMIT_MAKER_FEE_BPS = 8`, also set via Vercel `NEXT_PUBLIC_LIMIT_MAKER_FEE_BPS=8`).
- **Withdrawals (Send Crypto):** **Live Network Gas + DEX/Bridge Route Cost + `0.08%` Margin** (`BITRATE_WITHDRAW_PROFIT_BPS = 8`), displayed as a single **`Total Fees`** line and deducted from the user's entered withdrawal amount.

---

## 4. Custody, Auto-Hedger & Safety Rules
| Rule / Constant | Value | Behavior |
| :--- | :--- | :--- |
| `HOT_MPC_AUTO_LIMIT_USD` | `$10,000` | Withdrawals `< $10,000` auto-send via Turnkey Hot MPC; `>= $10,000` hold in `/admin` (`cold_safe_review`). |
| `DIRECT_COLD_SWEEP_THRESHOLD_USD` | `$25,000` | Single deposits `>= $25,000` skip Hot MPC and queue for Cold Safe sweep (`pending_cold_safe_sweep`). |
| `HOT_LOW_WATERMARK_USD` | `$1,000` | Low watermark for Hot MPC float monitoring. |
| `HOT_TARGET_FLOAT_USD` | `$2,000` | Target float left on-chain after overflow sweep. |
| `HOT_HIGH_WATERMARK_USD` | `$5,000` | Above `$5,000`, `rebalanceHotToColdSafe()` sweeps excess stablecoins down to `$2,000` into Cold Safe. |
| `HOT_CHAIN_FLOOR_USD` | `$300` | `Bridge L2s` refills Base/Arbitrum/BSC when any L2 drops below `$300` while another has surplus. |
| `HEDGE_BATCH_THRESHOLD_USD` | `$10` | `runAutoHedger()` batches trades `< $10` and runs 0x EVM swaps once net unhedged exposure hits `>= $10`. |
| `MIN_DEPOSIT_USD` / `MIN_WITHDRAW_USD` | `$5` | Anti-dust minimum across deposits, trades, and withdrawals. |

### Public Wallet Roles (Non-Secret)
- **Hot MPC Vault (Turnkey):** `0xb9121A51D7F2a8e9F1BbfA05fA26b3C925e11684` (viewable as Watch-Only in Trust Wallet or DeBank — private key lives inside Turnkey MPC enclaves).
- **Cold Safe (`COLD_VAULT_SAFE_ADDRESS`):** `0x73bC4...72576` (configured encrypted in Vercel).
- **Owner Profit Wallet (`OWNER_PROFIT_WALLET_ADDRESS`):** `0xcE67C...195F3`.

### Key Technical Safeguards Already Implemented
- **EVM Nonce Serialization (`src/lib/server/turnkey.ts`):** `withEvmNonceLock()` wraps all Hot MPC transfers and 0x approvals/swaps in a Postgres `pg_advisory_xact_lock` keyed by `${networkId}:${fromAddress}` and fetches the `pending` nonce inside the lock (eliminating simultaneous withdrawal nonce collisions).
- **DexScreener Server Pricing (`src/lib/server/prices.ts`):** Authoritative server-side price fallback for any unlisted/DexScreener token so `/api/quote` and `/api/trade` never rely on client prices.
- **Non-EVM Fallback (`src/lib/server/ledger.ts`):** Native `BTC`, `SOL`, `TRC20`, `XRP` auto-payout `< $10,000` when the Non-EVM Hot Vault is funded on `mainnet`; if empty, safely queues in `/admin` (`pending_mpc`).
- **Swap Page (`src/app/swap/page.tsx`):** Clears stale quotes immediately on pair/amount change and depends only on primitive state so WebSocket price ticks never loop quote fetches.
- **Send Crypto (`src/components/WalletModal.tsx`):** Hides zero-balance `USDT` placeholders and displays a clean empty state when no withdrawable balance exists.

---

## 5. External Services & Scheduled Jobs
- **Vercel Project:** `bitrateexchange` (`https://www.bitratedex.com`, Odoo DNS `www` CNAME → Vercel).
- **Alchemy 5 Mainnet Webhooks (`https://www.bitratedex.com/api/webhooks/alchemy`):**
  - `wh_453r556qjtuw2v2t` (`BASE_MAINNET`)
  - `wh_bq38fj8mqia5szc1` (`BNB_MAINNET`)
  - `wh_52fu1fhepu4f4vco` (`ETH_MAINNET`)
  - `wh_gktszy4y8d3vikp5` (`ARB_MAINNET`)
  - `wh_gc00pexdwjooo88k` (`MATIC_MAINNET`)
- **Cron Jobs (`cron-job.org`, with `Authorization: Bearer <CRON_SECRET>`):**
  - `https://www.bitratedex.com/api/orders/match` (Limit order matcher)
  - `https://www.bitratedex.com/api/cron/rebalance` (Auto-hedger, L2 bridge rebalancer, Hot→Cold overflow)
- **SEO & GEO:**
  - `src/app/robots.ts` (`/robots.txt`), `src/app/sitemap.ts` (`/sitemap.xml` — 31 pages discovered in Google Search Console), `public/llms.txt` (`/llms.txt`).
  - `src/app/layout.tsx` includes JSON-LD (`Organization`, `WebSite`, `FinancialService`, `FAQPage`) and BRT referral OpenGraph/Twitter share preview (`2,000 BRT on Sign Up + 1,000 BRT per Referral`).

---

## 6. Pending Operator Tasks / Notes
- **Before heavy Mainnet deposits:** Keep a small gas cushion (~`$5–$10`) of native `BNB` (BSC), `ETH` (Base/Arbitrum/Ethereum), and `POL` (Polygon) inside Hot MPC `0xb9121A51D7F2a8e9F1BbfA05fA26b3C925e11684`.
- **Security hygiene:** Rotate any GitHub/Vercel API tokens previously shared in chat.
- **Database state:** Testnet-era `ETH`/`USDT`/`BTC`/`ANET` balances and test logs were wiped before Mainnet launch; only `BRT` pre-launch rewards remain in `spot_balances`.
- **Conversation backup:** Use `scripts/backup-antigravity.ps1` to back up Antigravity's local `conversations/` and `brain/` folders to a private USB/drive (never commit raw `.db` or `transcript.jsonl` logs to GitHub).
