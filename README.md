# Bitrate Exchange — Zero-KYC Crypto Spot Exchange

Production Next.js 15 crypto spot exchange and instant token swap live at **https://www.bitratedex.com**.

> **New AI agent or fresh Windows install?** Read **[HANDOFF.md](./HANDOFF.md)** first for full architecture, custody rules, fee model, external services, and launch checklist (zero secrets).

## Core Architecture
- **Onboarding & Custody:** Zero-KYC Google OAuth sign-in, Turnkey MPC multi-chain deposit addresses & Hot MPC vault (`< $10,000` auto-payouts), Cold Safe review (`>= $10,000`), and Postgres `pg_advisory_xact_lock` EVM nonce serialization.
- **Markets, Spot & Swap:** Real-time Binance WebSocket prices across 680+ pairs, TradingView `lightweight-charts`, DexScreener server-side lookup for any EVM/Solana contract address, and HMAC-signed 0x v2 Swap quotes.
- **Unified Fees (`0.08%`):** `0.08%` on Spot Buy/Sell, Instant Swap, Limit Orders, and Withdrawal margin (+ live gas/route cost), credited to `BITRATE_TREASURY` and sweepable via `/admin`.
- **Auto-Hedger & Treasury:** Delta-neutral 0x auto-hedger (`$10+` batch threshold), cross-chain L2 liquidity rebalancer (`$300` floor), and Hot→Cold overflow sweeps (`$5,000 → $2,000`).
- **Growth & SEO/GEO:** `2,000 BRT` signup reward + `1,000 BRT` link-based referrals, dynamic `/sitemap.xml`, `/robots.txt`, `/llms.txt`, and JSON-LD structured data.

## Local Development
```bash
npm install
cp .env.example .env.local
# Populate .env.local from Vercel Environment Variables (never commit secrets)
npm run dev
```

## Conversation Backup (Before Reinstalling Windows)
Run `scripts/backup-antigravity.ps1` to back up or restore your local Antigravity conversation history to a private folder or USB drive (**never commit raw logs to GitHub**):
```powershell
# Backup
.\scripts\backup-antigravity.ps1 -Action backup -BackupDir "E:\AntigravityBackup"

# Restore (after reinstalling Windows & closing Antigravity)
.\scripts\backup-antigravity.ps1 -Action restore -BackupDir "E:\AntigravityBackup"
```
