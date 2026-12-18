"""OpenCode Go usage — backend API routes.

Mounted by the Hermes web server at ``/api/plugins/opencode-usage/`` once the
plugin is enabled.

Routes:
    GET /usage    current OpenCode Go plan usage windows (rolling 5h, weekly, monthly)

The API key is read server-side through Hermes's secret scope
(``agent.secret_scope.get_secret``, the ``OPENCODE_GO_API_KEY`` declared in
``plugin.yaml``'s ``requires_env``) and never leaves this process: the desktop
plugin only receives the percentages and reset timestamps.
"""

from __future__ import annotations

import json
import logging
import os
import threading
import time
import urllib.error
import urllib.request
from datetime import datetime, timezone
from typing import Any

from fastapi import APIRouter, HTTPException

_log = logging.getLogger(__name__)
router = APIRouter()

USAGE_URL = "https://opencode.ai/zen/go/v1/usage"
ENV_NAME = "OPENCODE_GO_API_KEY"
WINDOWS = ("rolling", "weekly", "monthly")
# The upstream endpoint is cheap but the plugin may poll every minute from several
# windows; a short memo keeps that to one real request per half minute.
CACHE_TTL_SECS = 30.0
UPSTREAM_TIMEOUT_SECS = 10.0

_cache_lock = threading.Lock()
_cache: dict[str, Any] = {"at": 0.0, "key_tag": "", "payload": None}


def _api_key() -> str:
    """OPENCODE_GO_API_KEY through Hermes's profile-aware secret scope."""
    key = ""
    try:
        from agent.secret_scope import get_secret  # type: ignore
    except Exception:  # health: allow BLE001 -- outside Hermes (bare interpreter / tests)
        get_secret = None  # type: ignore[assignment]
    if get_secret is not None:
        try:
            key = (get_secret(ENV_NAME) or "").strip()
        except Exception as exc:  # health: allow BLE001 -- UnscopedSecretError on a multiplexed gateway
            _log.warning("opencode-usage: %s lookup through the secret scope failed: %s", ENV_NAME, exc)
            key = ""
    if not key:
        key = os.environ.get(ENV_NAME, "").strip()
    if key:
        return key
    raise HTTPException(
        status_code=503,
        detail=f"{ENV_NAME} is not configured for this Hermes profile.",
    )


def _fetch_usage(key: str) -> dict[str, Any]:
    request = urllib.request.Request(
        USAGE_URL,
        headers={
            "Authorization": f"Bearer {key}",
            "Accept": "application/json",
            "User-Agent": "hermes-opencode-usage/0.2",
        },
        method="GET",
    )
    try:
        with urllib.request.urlopen(request, timeout=UPSTREAM_TIMEOUT_SECS) as response:
            body = response.read(1_000_000)
    except urllib.error.HTTPError as exc:
        detail = ""
        try:
            detail = exc.read(400).decode("utf-8", "replace").strip()
        except Exception:  # health: allow BLE001 -- best-effort error text
            pass
        _log.warning("opencode usage upstream answered HTTP %s: %s", exc.code, detail[:200])
        raise HTTPException(
            status_code=502,
            detail=f"opencode.ai usage endpoint answered HTTP {exc.code}" + (f": {detail[:200]}" if detail else ""),
        ) from None
    except (urllib.error.URLError, TimeoutError, OSError) as exc:
        _log.warning("opencode usage upstream unreachable: %s", exc)
        raise HTTPException(status_code=502, detail=f"opencode.ai usage endpoint unreachable: {exc}") from None
    try:
        data = json.loads(body.decode("utf-8"))
    except (UnicodeDecodeError, ValueError):
        raise HTTPException(status_code=502, detail="opencode.ai usage endpoint returned non-JSON") from None
    if not isinstance(data, dict) or not isinstance(data.get("usage"), dict):
        raise HTTPException(status_code=502, detail="opencode.ai usage endpoint returned an unexpected shape")
    return data


def _normalise(raw: dict[str, Any]) -> dict[str, Any]:
    """Keep the three known windows (percent + resetsAt + status), pass unknown extras through."""
    usage = raw.get("usage") if isinstance(raw, dict) else None
    out: dict[str, Any] = {}
    if isinstance(usage, dict):
        for name in WINDOWS:
            window = usage.get(name)
            if not isinstance(window, dict):
                continue
            item: dict[str, Any] = {}
            for k, v in window.items():
                item[k] = v
            percent = item.get("percent")
            if isinstance(percent, (int, float)) and not isinstance(percent, bool):
                item["percent"] = max(0.0, min(100.0, float(percent)))
            resets = item.get("resetsAt")
            if isinstance(resets, str) and not resets.strip():
                item.pop("resetsAt", None)
            out[name] = item
    if not out:
        raise HTTPException(status_code=502, detail="opencode.ai usage response contained no usage windows")
    return out


@router.get("/usage")
def get_usage(refresh: bool = False) -> dict[str, Any]:
    """Current OpenCode Go usage. ``?refresh=true`` bypasses the 30 s memo."""
    key = _api_key()
    key_tag = f"{len(key)}:{key[-4:]}"
    now = time.monotonic()

    with _cache_lock:
        fresh = (
            not refresh
            and _cache["payload"] is not None
            and _cache["key_tag"] == key_tag
            and now - _cache["at"] < CACHE_TTL_SECS
        )
        if fresh:
            return {**_cache["payload"], "cached": True}

    raw = _fetch_usage(key)
    payload = {
        "fetchedAt": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
        "source": USAGE_URL,
        "usage": _normalise(raw),
    }
    with _cache_lock:
        _cache.update({"at": time.monotonic(), "key_tag": key_tag, "payload": payload})
    return {**payload, "cached": False}
