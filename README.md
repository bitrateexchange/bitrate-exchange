# Bitrate — Zero-KYC Crypto Exchange

A Vercel-ready Next.js decentralized exchange with **Google-only signup that auto-provisions a 128-bit BIP-39 self-custody wallet**, real-time Binance WebSocket prices across 400+ pairs, Coin Overview pages, Spot Market & Limit Orders, and contract-address lookup for any on-chain token.

## Core Features
- **Google-Only Onboarding & Auto-Wallet (`src/components/WalletModal.tsx`, `src/lib/wallet-crypto.ts`)**:
  - Signing up with Google automatically generates a 12-word BIP-39 recovery phrase and raw `0x` private key locally using Web Crypto CSPRNG (`@scure/bip39` + `viem`), encrypted in the browser with **PBKDF2 + AES-256-GCM**.
- **Real-Time Markets Explorer (`/`) & Coin Overview (`/coin/[id]`)**:
  - Merges CoinGecko top coins with all active Binance USDT spot pairs (`src/app/api/markets/route.ts`) and streams live ~1s price updates via Binance `!miniTicker@arr` WebSocket (`src/lib/useBinanceAllTickers.ts`).
  - Paste any EVM (`0x...`) or Solana contract address into any search bar to resolve live on-chain tokens via DexScreener (`src/app/api/token-lookup/route.ts`).
- **Spot Trading Terminal (`/trade`)**:
  - Binance-style 3-column layout: Live Order Book (left), pannable/zoomable TradingView `lightweight-charts` candlesticks (`1m`, `15m`, `1h`, `4h`, `1d`, `1w`, `1M`) with `MA(7)/MA(25)/MA(99)` + side-by-side Buy/Sell/Limit/Swap panels (center), and searchable Pair Explorer + live Market Trades tape (right).
- **Crypto-Only Assets & Transfers (`/wallet`)**:
  - Multi-chain RPC balances (Ethereum, Base, Arbitrum, BSC, Polygon), QR code crypto deposits, and native crypto withdrawals—zero KYC and zero fiat/cash ramps.

## Local Development
```bash
npm install
cp .env.example .env.local
npm run dev
```
Open `http://localhost:3000`.
