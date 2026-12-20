"""FastAPI supervisor & 24/7 health-check wrapper for the SWI-Prolog Swarm Server."""
from __future__ import annotations

import asyncio
import html
import os
import subprocess
import sys
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any

import httpx
from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import HTMLResponse, JSONResponse

PROLOG_PORT = int(os.environ.get("PROLOG_PORT", "8081"))
PROLOG_BASE = f"http://127.0.0.1:{PROLOG_PORT}"
PROLOG_ENTRY = Path(__file__).parent / "prolog" / "server.pl"
HEARTBEAT_INTERVAL_SEC = int(os.environ.get("HEARTBEAT_INTERVAL_SEC", "45"))

_prolog_proc: subprocess.Popen[bytes] | None = None
_heartbeat_task: asyncio.Task[None] | None = None


def _start_prolog() -> subprocess.Popen[bytes]:
    env = os.environ.copy()
    env["PROLOG_PORT"] = str(PROLOG_PORT)
    return subprocess.Popen(
        ["swipl", str(PROLOG_ENTRY)],
        env=env,
        stdout=sys.stdout,
        stderr=sys.stderr,
    )


async def _heartbeat_loop() -> None:
    """Keep internal Prolog engine warm and responsive 24/7."""
    async with httpx.AsyncClient(timeout=5.0) as client:
        while True:
            try:
                await client.get(f"{PROLOG_BASE}/ping")
            except Exception:
                global _prolog_proc
                if _prolog_proc is None or _prolog_proc.poll() is not None:
                    if PROLOG_ENTRY.exists():
                        _prolog_proc = _start_prolog()
            await asyncio.sleep(HEARTBEAT_INTERVAL_SEC)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    global _prolog_proc, _heartbeat_task
    os.makedirs("shards", exist_ok=True)
    if PROLOG_ENTRY.exists():
        _prolog_proc = _start_prolog()
        for _ in range(30):
            try:
                async with httpx.AsyncClient(timeout=1.5) as client:
                    res = await client.get(f"{PROLOG_BASE}/ping")
                    if res.status_code == 200:
                        break
            except Exception:
                await asyncio.sleep(0.3)
    _heartbeat_task = asyncio.create_task(_heartbeat_loop())
    try:
        yield
    finally:
        if _heartbeat_task:
            _heartbeat_task.cancel()
        if _prolog_proc and _prolog_proc.poll() is None:
            _prolog_proc.terminate()
            try:
                _prolog_proc.wait(timeout=5)
            except subprocess.TimeoutExpired:
                _prolog_proc.kill()


app = FastAPI(title="Swarm Revenue Control Plane", lifespan=lifespan)


async def _proxy_get(path: str) -> JSONResponse:
    async with httpx.AsyncClient(timeout=10.0) as client:
        res = await client.get(f"{PROLOG_BASE}{path}")
        return JSONResponse(status_code=res.status_code, content=res.json())


async def _proxy_post(path: str, payload: dict[str, Any]) -> JSONResponse:
    async with httpx.AsyncClient(timeout=10.0) as client:
        res = await client.post(f"{PROLOG_BASE}{path}", json=payload)
        return JSONResponse(status_code=res.status_code, content=res.json())


@app.get("/health")
async def health() -> JSONResponse:
    try:
        return await _proxy_get("/health")
    except Exception as exc:
        raise HTTPException(status_code=503, detail=f"Prolog engine unavailable: {exc}")


@app.get("/ping")
async def ping() -> JSONResponse:
    try:
        return await _proxy_get("/ping")
    except Exception:
        return JSONResponse(status_code=200, content={"pong": True, "supervisor": "ok"})


@app.get("/api/telemetry")
async def telemetry() -> JSONResponse:
    return await _proxy_get("/api/telemetry")


@app.post("/api/bootstrap")
async def bootstrap() -> JSONResponse:
    return await _proxy_post("/api/bootstrap", {})


@app.post("/api/bind")
async def bind(request: Request) -> JSONResponse:
    return await _proxy_post("/api/bind", await request.json())


@app.post("/api/analyze")
async def analyze(request: Request) -> JSONResponse:
    return await _proxy_post("/api/analyze", await request.json())


@app.post("/api/reply")
async def reply(request: Request) -> JSONResponse:
    return await _proxy_post("/api/reply", await request.json())


@app.post("/api/payment/verify")
async def payment_verify(request: Request) -> JSONResponse:
    return await _proxy_post("/api/payment/verify", await request.json())


@app.post("/api/learn")
async def learn(request: Request) -> JSONResponse:
    return await _proxy_post("/api/learn", await request.json())


@app.post("/api/invent")
async def invent(request: Request) -> JSONResponse:
    return await _proxy_post("/api/invent", await request.json())


@app.post("/api/kill-switch")
async def kill_switch(request: Request) -> JSONResponse:
    return await _proxy_post("/api/kill-switch", await request.json())


@app.get("/", response_class=HTMLResponse)
async def dashboard() -> HTMLResponse:
    mode = "live_enforced" if (
        os.environ.get("MOMO_API_KEY") and os.environ.get("TELEGRAM_WALLET_ADDRESS")
    ) else "sandbox_ready"
    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            data = (await client.get(f"{PROLOG_BASE}/api/telemetry")).json()
            summary = data.get("summary", {})
    except Exception:
        summary = {"total_remaining_rwf": 0, "total_revenue_rwf": 0, "kill_switch_active": False}

    page = f"""<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>SWI-Prolog Swarm Control Plane</title>
  <style>
    body {{ font-family: system-ui, -apple-system, sans-serif; background: #f8fafc; color: #0f172a; margin: 0; padding: 32px; }}
    .wrap {{ max-width: 960px; margin: 0 auto; }}
    .grid {{ display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 16px; margin-top: 24px; }}
    .card {{ background: #fff; border: 1px solid #e2e8f0; border-radius: 8px; padding: 16px; }}
    .label {{ font-size: 12px; color: #64748b; }}
    .value {{ font-size: 24px; font-weight: 600; margin-top: 6px; font-variant-numeric: tabular-nums; }}
    a {{ color: #0f172a; }}
  </style>
</head>
<body>
  <div class="wrap">
    <h1>SWI-Prolog Autonomous Swarm</h1>
    <p>1:1 Agent-to-Customer Revenue & Micro-Invention Engine running on port 7860.</p>
    <div class="grid">
      <div class="card"><div class="label">Target Swarm</div><div class="value">1,000,000</div></div>
      <div class="card"><div class="label">Payment Mode</div><div class="value">{html.escape(mode)}</div></div>
      <div class="card"><div class="label">Remaining RWF</div><div class="value">{html.escape(str(summary.get('total_remaining_rwf', 0)))}</div></div>
      <div class="card"><div class="label">Verified Revenue RWF</div><div class="value">{html.escape(str(summary.get('total_revenue_rwf', 0)))}</div></div>
    </div>
    <p style="margin-top:24px;font-size:14px;">
      Endpoints: <a href="/health">/health</a> · <a href="/ping">/ping</a> · <a href="/api/telemetry">/api/telemetry</a>
    </p>
  </div>
</body>
</html>"""
    return HTMLResponse(content=page)
