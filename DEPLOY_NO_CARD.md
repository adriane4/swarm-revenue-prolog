# Zero Visa/Mastercard Deployment Guide

Both **AI Studio Publish** and **Render (`HTTP 402`)** require adding a payment card. Use any of these **0-card** paths with your GitHub repo (`https://github.com/adriane4/swarm-revenue-prolog`).

## Option A — Koyeb (Full 24/7 Backend + React + SWI-Prolog, Free Tier)
1. Sign up at https://app.koyeb.com with GitHub (no card required on Free web service).
2. Click **Create Web Service** → **GitHub** → select `adriane4/swarm-revenue-prolog` (`main`).
3. Choose **Dockerfile** and set Dockerfile path to **`Dockerfile.node`**.
4. Select **Free** instance (`512 MB RAM`, port `3000`, health check `/health`).
5. Add Environment Variables (optional, only the ones you use):
   - `TELEGRAM_WALLET_ADDRESS` (public TON receiving wallet)
   - `MOMO_NUMBER` or `MOMO_MERCHANT_CODE` + `MOMO_RECIPIENT_NAME`
   - `GROQ_API_KEY` (free real LLM at https://console.groq.com)
   - `TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_USERNAME`, `TELEGRAM_WEBHOOK_SECRET`
6. Deploy — your public live intake URL becomes `https://<your-app>.koyeb.app/?intake=1`.

## Option B — Cloudflare Tunnel (100% Free, 0 Card, Persistent Local Files)
Run on your own PC/laptop or free Linux VM:
```bash
npm install
npm run build
NODE_ENV=production PORT=3000 npx tsx server.ts
```
In a second terminal:
```bash
cloudflared tunnel --url http://localhost:3000
```
Share the generated `https://*.trycloudflare.com/?intake=1` URL directly with real customers!

## Option C — Vercel (Frontend Showcase Only, 0 Card)
1. Import `adriane4/swarm-revenue-prolog` at https://vercel.com/new.
2. Vercel auto-detects `vercel.json` (`npm run build` → `dist`).
3. Note: Vercel serves the frontend UI only; the 24/7 Express radar daemon, SSE live chat, and `toncenter.com` watcher require Option A (Koyeb) or Option B (Cloudflare Tunnel).
