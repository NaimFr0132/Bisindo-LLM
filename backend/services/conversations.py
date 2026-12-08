"""Riwayat percakapan: satu file JSON per percakapan di storage/conversations."""

from __future__ import annotations

import json
import os
import re
import threading
import uuid
from datetime import datetime
from pathlib import Path
from typing import Any, Optional

import config

_ID = re.compile(r"[0-9a-f]{32}")
_lock = threading.Lock()


def now() -> str:
    return datetime.now().isoformat(timespec="seconds")


def new_id() -> str:
    return uuid.uuid4().hex


def _path(conv_id: str) -> Path:
    if not _ID.fullmatch(conv_id or ""):
        raise KeyError(conv_id)
    return config.CONVERSATIONS_DIR / f"{conv_id}.json"


def _write(conv: dict[str, Any]) -> None:
    path = _path(conv["id"])
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(conv, ensure_ascii=False, indent=1), encoding="utf-8")
    os.replace(tmp, path)  # atomik: file lama tetap utuh kalau penulisan gagal


def get(conv_id: str) -> Optional[dict[str, Any]]:
    try:
        path = _path(conv_id)
    except KeyError:
        return None
    if not path.exists():
        return None
    return json.loads(path.read_text(encoding="utf-8"))


def message(role: str, content: str, **extra: Any) -> dict[str, Any]:
    return {"id": new_id(), "role": role, "content": content, "created_at": now(), **extra}


def append(conv_id: Optional[str], title: str, messages: list[dict[str, Any]]) -> str:
    """Tambahkan pesan; percakapan baru dibuat kalau conv_id kosong/tidak ada. Mengembalikan id."""
    with _lock:
        conv = get(conv_id) if conv_id else None
        if conv is None:
            conv = {"id": new_id(), "title": title[:60], "created_at": now(), "messages": []}
        conv["messages"].extend(messages)
        conv["updated_at"] = now()
        _write(conv)
        return conv["id"]


def list_all() -> list[dict[str, Any]]:
    # shortcut: membaca semua file tiap kali, cukup untuk ratusan percakapan; pakai indeks/SQLite kalau ribuan.
    out = []
    for p in config.CONVERSATIONS_DIR.glob("*.json"):
        conv = json.loads(p.read_text(encoding="utf-8"))
        out.append({"id": conv["id"], "title": conv["title"], "updated_at": conv.get("updated_at", "")})
    return sorted(out, key=lambda c: c["updated_at"], reverse=True)
