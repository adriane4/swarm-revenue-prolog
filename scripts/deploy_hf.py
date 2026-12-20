#!/usr/bin/env python3
"""Automated Hugging Face Docker Space deployer.

Reads HF_TOKEN and HF_SPACE_ID strictly from environment variables / Secrets.
Never prints, logs, or commits secret values.
"""
from __future__ import annotations

import os
import subprocess
import sys
import time
from pathlib import Path

try:
    from huggingface_hub import HfApi
except ImportError:
    print("ERROR: huggingface_hub not installed. Run: pip install huggingface_hub", file=sys.stderr)
    sys.exit(1)

OPTIONAL_SECRETS = [
    "MOMO_API_KEY",
    "MOMO_SUBSCRIPTION_KEY",
    "MOMO_USER_ID",
    "MOMO_ENV",
    "TELEGRAM_WALLET_ADDRESS",
    "TELEGRAM_BOT_TOKEN",
]

FILES_TO_UPLOAD = [
    "Dockerfile",
    "requirements.txt",
    "app.py",
    "README.md",
    "prolog/agent_engine.pl",
    "prolog/human_reply.pl",
    "prolog/payment_ledger.pl",
    "prolog/telemetry_admin.pl",
    "prolog/server.pl",
]


def space_url_from_id(space_id: str) -> str:
    slug = space_id.replace("/", "-").replace("_", "-").lower()
    return f"https://{slug}.hf.space"


def main() -> int:
    token = os.environ.get("HF_TOKEN", "").strip()
    space_id = os.environ.get("HF_SPACE_ID", "").strip()

    if not token:
        print("FAIL: HF_TOKEN environment variable is missing.", file=sys.stderr)
        return 1
    api = HfApi(token=token)
    if not space_id or "/" not in space_id:
        user_info = api.whoami()
        username = user_info.get("name", "").strip()
        if not username:
            print("FAIL: Could not resolve Hugging Face username from HF_TOKEN.", file=sys.stderr)
            return 1
        space_id = f"{username}/swarm-revenue"
        print(f"HF_SPACE_ID not set; using default Space '{space_id}'.")

    print(f"Ensuring Docker Space '{space_id}' exists...")
    api.create_repo(
        repo_id=space_id,
        repo_type="space",
        space_sdk="docker",
        exist_ok=True,
    )

    for secret_name in OPTIONAL_SECRETS:
        val = os.environ.get(secret_name, "").strip()
        if val:
            api.add_space_secret(repo_id=space_id, key=secret_name, value=val)
            print(f"Injected Space secret: {secret_name} (value redacted)")

    repo_root = Path(__file__).resolve().parent.parent
    for rel_path in FILES_TO_UPLOAD:
        full_path = repo_root / rel_path
        if not full_path.exists():
            print(f"FAIL: Required file missing: {rel_path}", file=sys.stderr)
            return 1
        api.upload_file(
            path_or_fileobj=str(full_path),
            path_in_repo=rel_path,
            repo_id=space_id,
            repo_type="space",
            commit_message=f"Deploy {rel_path}",
        )
        print(f"Uploaded {rel_path}")

    print("Waiting for Hugging Face Space runtime to reach RUNNING...")
    for attempt in range(1, 61):
        runtime = api.get_space_runtime(repo_id=space_id)
        stage = getattr(runtime, "stage", "UNKNOWN")
        print(f"  [{attempt}/60] Space stage: {stage}")
        if stage == "RUNNING":
            break
        if stage in {"BUILD_ERROR", "RUNTIME_ERROR", "CONFIG_ERROR"}:
            print(f"FAIL: Space entered error stage: {stage}", file=sys.stderr)
            return 1
        time.sleep(10)
    else:
        print("FAIL: Timed out waiting for Space to reach RUNNING.", file=sys.stderr)
        return 1

    live_url = space_url_from_id(space_id)
    print(f"Space LIVE at {live_url}")
    print("Running automated post-deployment self-test suite...")
    test_script = Path(__file__).resolve().parent / "self_test.py"
    proc = subprocess.run([sys.executable, str(test_script), "--url", live_url], check=False)
    return proc.returncode


if __name__ == "__main__":
    raise SystemExit(main())
