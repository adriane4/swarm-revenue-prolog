# Free $0 Docker Deployment Guide (Kinyarwanda & English)

## Option A — Render (Byoroshye cyane / Easiest, $0 Free Tier)
1. Ohereza iyi project kuri **GitHub** repository yawe (public cyangwa private).
2. Fungura [render.com](https://render.com) → **New** → **Blueprint** (cyangwa **Web Service** → **Docker**).
3. Hitamo repo yawe ya GitHub; Render izahita isoma `render.yaml` na `Dockerfile`.
4. Muri **Environment Variables**, ongeramo:
   - `TELEGRAM_WALLET_ADDRESS` = TON wallet address yawe
   - `MOMO_API_KEY`, `MOMO_SUBSCRIPTION_KEY`, `MOMO_USER_ID` (igihe uzaba ubifite)
5. Kanda **Deploy**. Nyuma yo kurangira, genzura:
   ```bash
   python3 scripts/self_test.py --url https://<your-service>.onrender.com
   ```

## Option B — Koyeb ($0 Free Tier, Dockerfile direct)
1. Fungura [koyeb.com](https://www.koyeb.com) → **Create Service** → **GitHub** → **Docker**.
2. Port: `7860`, Health check path: `/health`.
3. Shyiramo `TELEGRAM_WALLET_ADDRESS` muri **Secrets**, hanyuma ukande **Deploy**.

## Option C — Oracle Cloud Free Tier / Free VPS (24/7 + Persistent Shards)
1. Kora Ubuntu VM y'ubuntu kuri Oracle Cloud Free Tier.
2. Kora copy y'izi files ku server yawe, ukore `.env` (ukuye kuri `.env.example`, ntuyishyire muri Git), hanyuma ukore:
   ```bash
   docker compose up -d --build
   python3 scripts/self_test.py --url http://127.0.0.1:7860
   ```

## Option D — Fly.io (with persistent `/app/shards` volume)
```bash
fly launch --no-deploy
fly volumes create swarm_shards --size 1 --region jnb
fly secrets set TELEGRAM_WALLET_ADDRESS="<your-ton-address>"
fly deploy
```
