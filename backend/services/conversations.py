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
# RLock: pembaca juga mengunci (Windows menolak os.replace saat file dibuka), dan append memanggil get.
_lock = threading.RLock()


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


def _read(conv_id: str) -> Optional[dict[str, Any]]:
    try:
        path = _path(conv_id)
    except KeyError:
        return None
    with _lock:
        if not path.exists():
            return None
        return json.loads(path.read_text(encoding="utf-8"))


def get(conv_id: str, client_id: Optional[str] = None) -> Optional[dict[str, Any]]:
    """Percakapan milik client_id. Milik client lain (atau lama tanpa client) = None, seolah tidak ada."""
    conv = _read(conv_id)
    if conv is None or (client_id is not None and conv.get("client_id") != client_id):
        return None
    return conv


def message(role: str, content: str, **extra: Any) -> dict[str, Any]:
    return {"id": new_id(), "role": role, "content": content, "created_at": now(), **extra}


def _all() -> list[dict[str, Any]]:
    # shortcut: membaca semua file tiap kali, cukup untuk ratusan percakapan; pakai indeks/SQLite kalau ribuan.
    with _lock:
        return [json.loads(p.read_text(encoding="utf-8")) for p in config.CONVERSATIONS_DIR.glob("*.json")]


def append(conv_id: Optional[str], title: str, messages: list[dict[str, Any]], client_id: str) -> str:
    """Tambahkan pesan; percakapan baru dibuat kalau conv_id kosong/tidak ada/milik client lain. Mengembalikan id."""
    with _lock:
        conv = get(conv_id, client_id) if conv_id else None
        if conv is None:
            own = sorted((c for c in _all() if c.get("client_id") == client_id), key=lambda c: c.get("updated_at", ""))
            for old in own[: max(0, len(own) - (config.MAX_SESSIONS - 1))]:
                _path(old["id"]).unlink(missing_ok=True)  # sesi tertua dibuang supaya maksimal MAX_SESSIONS
            conv = {"id": new_id(), "client_id": client_id, "title": title[:60], "created_at": now(), "messages": []}
        conv["messages"].extend(messages)
        conv["updated_at"] = now()
        _write(conv)
        return conv["id"]


class EditConflict(Exception):
    pass


def edit_target(conv_id, client_id, message_id, reply_id):
    conv = get(conv_id, client_id)
    messages = conv["messages"] if conv else []
    for index, (user, reply) in enumerate(zip(messages, messages[1:])):
        if (user["id"] == message_id and user["role"] == "user"
                and reply["id"] == reply_id and reply["role"] in ("assistant", "notice")
                and reply.get("reply_to", message_id) == message_id):
            return conv, index
    raise EditConflict("Pesan sudah berubah atau tidak tersedia. Buka kembali percakapan.")


def replace_exchange(original, index, user, reply, client_id):
    with _lock:
        old = original["messages"]
        conv, _ = edit_target(original["id"], client_id, user["id"], old[index + 1]["id"])
        if conv["messages"][:index + 2] != old[:index + 2]:
            raise EditConflict("Riwayat berubah. Buka kembali percakapan.")
        conv["messages"][index:index + 2] = [user, reply]
        if index == 0:
            conv["title"] = user["content"][:60]
        conv.pop("summary", None)
        conv.pop("summary_upto", None)
        conv["updated_at"] = now()
        _write(conv)


def delete(conv_id: str, client_id: str) -> bool:
    """Hapus percakapan milik client_id. False kalau tidak ada atau milik client lain."""
    with _lock:
        if get(conv_id, client_id) is None:
            return False
        _path(conv_id).unlink()
        return True


def set_summary(conv_id: str, summary: str, upto: int) -> None:
    """Ringkasan pesan [0:upto]; pesan sesudahnya dikirim utuh ke LLM."""
    with _lock:
        conv = _read(conv_id)
        if conv is None:
            return
        conv["summary"], conv["summary_upto"] = summary, upto
        _write(conv)


def list_every() -> list[dict[str, Any]]:
    """Semua percakapan untuk admin, termasuk yang lama tanpa pemilik (client_id None)."""
    out = [
        {"id": c["id"], "title": c["title"], "updated_at": c.get("updated_at", ""), "client_id": c.get("client_id")}
        for c in _all()
    ]
    return sorted(out, key=lambda c: c["updated_at"], reverse=True)


def list_all(client_id: str) -> list[dict[str, Any]]:
    out = [
        {"id": c["id"], "title": c["title"], "updated_at": c.get("updated_at", "")}
        for c in _all()
        if c.get("client_id") == client_id
    ]
    return sorted(out, key=lambda c: c["updated_at"], reverse=True)
