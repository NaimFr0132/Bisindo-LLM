"""
Admin ISYARA: pengguna (owner/admin), sesi login, dan catatan audit.
Pengguna biasa tetap anonim; modul ini hanya untuk peninjau. Data di storage/admin/ (JSON).
Kata sandi dan token tidak pernah disimpan apa adanya: kata sandi di-hash scrypt, token sesi di-hash SHA-256.
"""

from __future__ import annotations

import hashlib
import hmac
import json
import os
import re
import secrets
import threading
import time
from datetime import datetime, timedelta
from typing import Any, Optional

import config

# Peran -> izin. Peran atau izin baru cukup ditambah di sini; endpoint memeriksa izin, bukan peran.
ROLES: dict[str, set[str]] = {
    "owner": {"manage_admins", "review", "view_all"},
    "admin": {"review", "view_all"},
}

_USERNAME = re.compile(r"[a-z0-9_]{3,32}")
_lock = threading.RLock()
# shortcut: hilang saat server restart dan tidak dibagi antarproses; pindah ke penyimpanan bersama kalau server lebih dari satu proses.
_failures: dict[str, list[float]] = {}
_throttle = threading.Lock()
# Username tak dikenal tetap di-hash, supaya waktu respons tidak membocorkan username mana yang ada.
_DUMMY_SALT = secrets.token_bytes(16)
_MAX_FAILURES = 5
_FAILURE_WINDOW = 15 * 60


class AdminError(ValueError):
    """Pesannya aman ditampilkan ke pengguna."""

    def __init__(self, message: str, throttled: bool = False):
        super().__init__(message)
        self.throttled = throttled


def now() -> datetime:
    return datetime.now()


def _iso(dt: datetime) -> str:
    return dt.isoformat(timespec="seconds")


def _sha(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def _hash_password(password: str, salt: bytes) -> str:
    return hashlib.scrypt(password.encode(), salt=salt, n=2**14, r=8, p=1).hex()


def _load(name: str) -> dict[str, Any]:
    path = config.ADMIN_DIR / name
    with _lock:  # Windows: os.replace di _save gagal kalau file sedang dibuka pembaca lain
        return json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}


def _save(name: str, data: dict[str, Any]) -> None:
    config.ADMIN_DIR.mkdir(parents=True, exist_ok=True)
    path = config.ADMIN_DIR / name
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")
    os.replace(tmp, path)


def audit(actor: str, action: str, target: str) -> None:
    with _lock:
        config.ADMIN_DIR.mkdir(parents=True, exist_ok=True)
        line = json.dumps({"at": _iso(now()), "actor": actor, "action": action, "target": target}, ensure_ascii=False)
        with open(config.ADMIN_DIR / "audit.jsonl", "a", encoding="utf-8") as f:
            f.write(line + "\n")


def read_audit(limit: int = 200) -> list[dict[str, Any]]:
    path = config.ADMIN_DIR / "audit.jsonl"
    if not path.exists():
        return []
    with _lock:
        lines = path.read_text(encoding="utf-8").splitlines()
    return [json.loads(x) for x in reversed(lines[-limit:])]


def _new_user(users: dict[str, Any], username: str, password: str, role: str) -> None:
    if not _USERNAME.fullmatch(username or ""):
        raise AdminError("Username hanya huruf kecil, angka, atau _ (3-32 karakter)")
    if len(password or "") < config.MIN_PASSWORD:
        raise AdminError(f"Kata sandi minimal {config.MIN_PASSWORD} karakter")
    if username in users:
        raise AdminError("Username sudah dipakai")
    salt = secrets.token_bytes(16)
    users[username] = {"role": role, "hash": _hash_password(password, salt), "salt": salt.hex(), "created_at": _iso(now())}


def create_owner(username: str, password: str) -> None:
    with _lock:
        users = _load("users.json")
        if any(u["role"] == "owner" for u in users.values()):
            raise AdminError("Owner sudah ada")
        _new_user(users, username, password, "owner")
        _save("users.json", users)
    audit(username, "create_owner", username)


def list_users() -> list[dict[str, Any]]:
    users = _load("users.json")
    return [{"username": n, "role": u["role"], "created_at": u["created_at"]} for n, u in sorted(users.items())]


def remove_user(actor: str, username: str) -> None:
    with _lock:
        users = _load("users.json")
        if username not in users:
            raise AdminError("Admin tidak ditemukan")
        if users[username]["role"] == "owner":
            raise AdminError("Owner tidak bisa dicabut")
        del users[username]
        _save("users.json", users)
        sessions = {k: v for k, v in _load("sessions.json").items() if v["username"] != username}
        _save("sessions.json", sessions)
    audit(actor, "remove_user", username)


def _active(entries: dict[str, Any]) -> dict[str, Any]:
    t = _iso(now())
    return {k: v for k, v in entries.items() if v["expires_at"] > t}


def create_admin(actor: str, username: str, password: str) -> None:
    """Owner membuat akun admin langsung; kata sandi diberikan owner ke admin lewat jalur pribadi."""
    with _lock:
        users = _load("users.json")
        _new_user(users, username, password, "admin")
        _save("users.json", users)
    audit(actor, "create_admin", username)


def login(username: str, password: str) -> str:
    t = time.monotonic()
    with _throttle:
        # Buang catatan kedaluwarsa supaya username acak tidak menumpuk di memori.
        for name in [n for n, ts in _failures.items() if all(t - x >= _FAILURE_WINDOW for x in ts)]:
            del _failures[name]
        recent = [x for x in _failures.get(username, []) if t - x < _FAILURE_WINDOW]
        if len(recent) >= _MAX_FAILURES:
            raise AdminError("Terlalu banyak percobaan. Coba lagi nanti.", throttled=True)
        # Dicatat SEBELUM hash: permintaan paralel tidak bisa lolos dari batas. Dihapus kalau berhasil.
        _failures[username] = [*recent, t]
    user = _load("users.json").get(username)
    digest = _hash_password(password or "", bytes.fromhex(user["salt"]) if user else _DUMMY_SALT)
    if user is None or not hmac.compare_digest(digest, user["hash"]):
        if user is not None:  # username acak tidak dicatat, supaya audit tidak bisa dibanjiri
            audit(username, "login_failed", username)
        raise AdminError("Username atau kata sandi salah")
    with _throttle:
        _failures.pop(username, None)
    token = secrets.token_urlsafe(32)
    with _lock:
        sessions = _active(_load("sessions.json"))
        sessions[_sha(token)] = {
            "username": username,
            "expires_at": _iso(now() + timedelta(hours=config.ADMIN_SESSION_HOURS)),
        }
        _save("sessions.json", sessions)
    audit(username, "login", username)
    return token


def logout(token: str) -> None:
    with _lock:
        sessions = _load("sessions.json")
        if sessions.pop(_sha(token or ""), None) is not None:
            _save("sessions.json", sessions)


def session_user(token: Optional[str]) -> Optional[dict[str, str]]:
    if not token:
        return None
    session = _active(_load("sessions.json")).get(_sha(token))
    if session is None:
        return None
    user = _load("users.json").get(session["username"])
    if user is None:
        return None  # admin sudah dicabut
    return {"username": session["username"], "role": user["role"]}
