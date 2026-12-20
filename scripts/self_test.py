#!/usr/bin/env python3
"""Automated 5-check post-deployment verification suite for the Swarm Control Plane."""
from __future__ import annotations

import argparse
import json
import sys
import time
import urllib.error
import urllib.request
from typing import Any


def http_json(url: str, method: str = "GET", payload: dict[str, Any] | None = None) -> tuple[int, dict[str, Any]]:
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    headers = {"Accept": "application/json"}
    if data is not None:
        headers["Content-Type"] = "application/json"
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=15) as resp:
            return resp.status, json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        body = exc.read().decode("utf-8", errors="replace")
        try:
            parsed = json.loads(body)
        except json.JSONDecodeError:
            parsed = {"raw": body}
        return exc.code, parsed


def run_suite(base_url: str) -> int:
    base = base_url.rstrip("/")
    results: list[tuple[str, bool, str]] = []
    stamp = int(time.time())

    # 1. HTTP 200 health & ping
    try:
        status, body = http_json(f"{base}/health")
        ok = status == 200 and body.get("status") == "ok"
        results.append(("1. Health & Keep-Alive (/health)", ok, f"HTTP {status}, engine={body.get('engine')}"))
    except Exception as exc:
        results.append(("1. Health & Keep-Alive (/health)", False, str(exc)))

    # 2. 1:1 lead binding & 5-layer deep pain/enjoyment scoring
    bound_agent_id = None
    initial_remaining = None
    try:
        status, body = http_json(
            f"{base}/api/bind",
            method="POST",
            payload={
                "customer_id": f"selftest_cust_{stamp}",
                "lead_text": "Urgent: my business cashflow sheet is broken and I am losing clients today",
                "language": "auto",
            },
        )
        analysis = body.get("analysis", {})
        bound_agent_id = body.get("agent_id")
        initial_remaining = body.get("remaining_rwf")
        ok = (
            status == 200
            and bound_agent_id is not None
            and "layer_1_surface_pain" in analysis
            and "layer_5_urgency_signal" in analysis
            and isinstance(initial_remaining, int)
        )
        results.append(
            ("2. 1:1 Lead Binding & 5-Layer Analysis", ok, f"agent_id={bound_agent_id}, remaining_rwf={initial_remaining}")
        )
    except Exception as exc:
        results.append(("2. 1:1 Lead Binding & 5-Layer Analysis", False, str(exc)))

    # 3. Sniper-chat <= 25 words response
    try:
        status, body = http_json(
            f"{base}/api/reply",
            method="POST",
            payload={
                "message": "Ndashaka amafaranga tracker yihuse uyu munsi",
                "language": "auto",
                "price_rwf": 200,
                "preview": "Daily cashflow header",
            },
        )
        words = int(body.get("word_count", 999))
        ok = status == 200 and 1 <= words <= 25 and bool(body.get("reply"))
        results.append(
            ("3. Sniper Chat <= 25 Words", ok, f"words={words}, lang={body.get('language')}, source={body.get('source')}")
        )
    except Exception as exc:
        results.append(("3. Sniper Chat <= 25 Words", False, str(exc)))

    # 4. Sandbox MoMo/Telegram idempotent payment verification reducing remaining_rwf
    try:
        tx_ref = f"SELFTEST-TX-{stamp}"
        status, pay1 = http_json(
            f"{base}/api/payment/verify",
            method="POST",
            payload={
                "agent_id": bound_agent_id or 1,
                "channel": "mtn_momo",
                "tx_reference": tx_ref,
                "amount_rwf": 100,
            },
        )
        after_rem = pay1.get("remaining_rwf")
        _, pay_dup = http_json(
            f"{base}/api/payment/verify",
            method="POST",
            payload={
                "agent_id": bound_agent_id or 1,
                "channel": "mtn_momo",
                "tx_reference": tx_ref,
                "amount_rwf": 100,
            },
        )
        reduced = initial_remaining is None or (isinstance(after_rem, int) and after_rem < initial_remaining)
        dup_blocked = pay_dup.get("duplicate") is True and pay_dup.get("verified") is False
        ok = status == 200 and pay1.get("verified") is True and reduced and dup_blocked
        results.append(
            (
                "4. Idempotent Payment & Ledger Deduction",
                ok,
                f"remaining_rwf={after_rem}, duplicate_blocked={dup_blocked}",
            )
        )
    except Exception as exc:
        results.append(("4. Idempotent Payment & Ledger Deduction", False, str(exc)))

    # 5. Swarm learning rule assertion
    try:
        status, body = http_json(
            f"{base}/api/learn",
            method="POST",
            payload={
                "pattern_id": f"pat_selftest_{stamp}",
                "pain_tag": "verification",
                "winning_hook": "Instant 15% preview reduces hesitation before 200 RWF checkout.",
            },
        )
        ok = status == 200 and body.get("asserted") is True
        results.append(("5. Swarm Learning Rule Assertion", ok, f"pattern_id={body.get('pattern_id')}"))
    except Exception as exc:
        results.append(("5. Swarm Learning Rule Assertion", False, str(exc)))

    print(f"\n=== Post-Deployment Verification Report: {base} ===")
    all_passed = True
    for name, passed, detail in results:
        tag = "PASS" if passed else "FAIL"
        if not passed:
            all_passed = False
        print(f"[{tag}] {name} — {detail}")
    print(f"Summary: {'ALL 5 CHECKS PASSED' if all_passed else 'ONE OR MORE CHECKS FAILED'}\n")
    return 0 if all_passed else 1


def main() -> int:
    parser = argparse.ArgumentParser(description="Run 5-check post-deployment self-test suite.")
    parser.add_argument("--url", required=True, help="Target base URL (e.g. https://user-space.hf.space)")
    args = parser.parse_args()
    return run_suite(args.url)


if __name__ == "__main__":
    raise SystemExit(main())
