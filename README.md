---
title: SWI-Prolog Autonomous Swarm
emoji: ⚡
colorFrom: gray
colorTo: green
sdk: docker
app_port: 7860
pinned: false
---

# Autonomous 1:1 Agent-to-Customer Revenue & Micro-Invention Swarm

A modular, multi-file **SWI-Prolog** + **FastAPI** system designed for 24/7 execution on Hugging Face Spaces (Docker SDK, port `7860`).

## Repository Structure

- `prolog/agent_engine.pl` — 1:1 lead binding, Day-1 bootstrap (`bootstrap_day1_swarm/1`), 5-layer psychology scoring (`deep_analyze_lead/4`), zero-idle-waste timers, strategy mutation (`adapt_strategy/4`), micro-invention (`invent_micro_offer/3`), shared learning (`swarm_learn/3`), and atomic shard persistence (`shards/shard_<N>.pl`).
- `prolog/human_reply.pl` — Sniper-chat (`<= 25` words), linguistic mirroring (`rw`, `en`, `fr`, `mixed`), cache-first zero-cost template engine, and automatic circuit-breaker.
- `prolog/payment_ledger.pl` — Plug-and-play MTN MoMo & Telegram Wallet credential vault (`sandbox_ready` → `live_enforced`), idempotent `tx_reference` ledger, exact `remaining_rwf` deduction, and pay-gated delivery.
- `prolog/telemetry_admin.pl` — Swarm progress `X / 1,000,000`, total `remaining_rwf`, revenue/cost counters, shard health, and emergency kill-switch.
- `prolog/server.pl` — SWI-Prolog HTTP webhook & health server (`library(http/thread_httpd)` + `library(http/http_json)`).
- `app.py` — FastAPI supervisor launching SWI-Prolog, serving port `7860`, exposing `/health` and `/ping`, and running a background heartbeat loop.
- `Dockerfile` — Non-root Debian slim container installing `swi-prolog`, Python dependencies, and writable `/app/shards`.
- `scripts/deploy_hf.py` — Secure Hugging Face Docker Space uploader reading `HF_TOKEN` & `HF_SPACE_ID` strictly from environment variables / Secrets.
- `scripts/self_test.py` — Automated 5-check post-deployment verification suite.

## Local Verification

```bash
# 1. Verify SWI-Prolog module syntax
swipl -g halt -t "halt(1)" prolog/server.pl

# 2. Deploy to Hugging Face Spaces (requires HF_TOKEN and HF_SPACE_ID in environment)
python3 scripts/deploy_hf.py

# 3. Run the 5-check verification suite manually
python3 scripts/self_test.py --url https://your-user-your-space.hf.space
```

## Enabling Live Payments (MTN MoMo & Telegram Wallet)

Open **Settings → Variables and Secrets** in your Hugging Face Space (or your Replit Secrets panel) and add:

| Secret Name | Purpose |
| --- | --- |
| `HF_TOKEN` | Hugging Face Write Token used by `scripts/deploy_hf.py` (never commit) |
| `HF_SPACE_ID` | Target Space repo id, e.g. `username/swarm-revenue` |
| `MOMO_API_KEY` | MTN MoMo Collections API Key |
| `MOMO_SUBSCRIPTION_KEY` | MTN MoMo Primary Subscription Key (`Ocp-Apim-Subscription-Key`) |
| `MOMO_USER_ID` | MTN MoMo API User UUID |
| `MOMO_ENV` | `sandbox` or `mtnrwanda` |
| `TELEGRAM_WALLET_ADDRESS` | TON / Telegram Wallet receiving address |
| `TELEGRAM_BOT_TOKEN` | Bot token for webhook confirmations |

When payment secrets are unset, `payment_ledger.pl` automatically runs in `sandbox_ready` mode. Adding `MOMO_API_KEY` and `TELEGRAM_WALLET_ADDRESS` switches verification straight to `live_enforced` mode with no code changes.
