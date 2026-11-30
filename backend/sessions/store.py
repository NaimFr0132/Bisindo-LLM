"""Penyimpanan sesi gerakan (Session Recorder) ke storage/sessions."""

from __future__ import annotations

import json
import re
from datetime import datetime
from typing import Any

from config import SESSIONS_DIR

_SAFE = re.compile(r"[^A-Za-z0-9_-]")


def save_session(word: str, frames: list[dict[str, Any]]) -> dict[str, Any]:
    ts = datetime.now().strftime("%Y%m%d_%H%M%S")
    name = _SAFE.sub("", word)[:24] or "SESSION"
    uid = f"{ts}_{name}"
    path = SESSIONS_DIR / f"{uid}.json"
    path.write_text(
        json.dumps({"word": word, "uid": uid, "frames": frames}, indent=2),
        encoding="utf-8",
    )
    return {"uid": uid, "path": f"/storage/sessions/{uid}.json", "frame_count": len(frames)}


def list_sessions() -> list[dict[str, Any]]:
    out = []
    for p in sorted(SESSIONS_DIR.glob("*.json"), reverse=True):
        out.append({"uid": p.stem, "url": f"/storage/sessions/{p.name}", "size": p.stat().st_size})
    return out


def load_session(uid: str) -> dict[str, Any] | None:
    safe = _SAFE.sub("", uid)
    path = SESSIONS_DIR / f"{safe}.json"
    if not path.exists():
        return None
    return json.loads(path.read_text(encoding="utf-8"))
