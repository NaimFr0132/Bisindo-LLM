"""
Validasi balasan LLM (orkestrator). Balasan yang tidak sesuai format ditolak dengan
PlanError, tidak pernah diganti diam-diam dengan rencana lain.
"""

from __future__ import annotations

import json
import re
from typing import Any

MAX_LETTERS = 60
HOLD_MS = (200, 3000)
PAUSE_MS = (0, 3000)
TRANSITION_MS = (100, 1500)
ACTIONS = ("chat", "generate_video", "learn_letters")


class PlanError(ValueError):
    """Balasan LLM tidak bisa dipakai. Pesannya ditampilkan ke pengguna."""


def _int_in(value: Any, lo: int, hi: int, name: str) -> int:
    if isinstance(value, bool) or not isinstance(value, int) or not lo <= value <= hi:
        raise PlanError(f"'{name}' harus bilangan bulat {lo}-{hi}, didapat {value!r}")
    return value


def _letter(value: Any, where: str) -> str:
    if not isinstance(value, str) or not re.fullmatch(r"[A-Z]", value):
        raise PlanError(f"{where}: huruf harus satu karakter A-Z, didapat {value!r}")
    return value


def _text(obj: dict[str, Any], key: str) -> str:
    value = obj.get(key)
    if not isinstance(value, str) or not value.strip():
        raise PlanError(f"'{key}' wajib berupa teks")
    return value.strip()


def parse_reply(raw: str) -> dict[str, Any]:
    """Ubah teks balasan LLM menjadi rencana yang sudah diperiksa."""
    text = raw.strip()
    # Pagar ```json ... ``` hanya pembungkus, isinya tetap diperiksa penuh.
    fenced = re.fullmatch(r"```(?:json)?\s*(.*?)\s*```", text, flags=re.DOTALL)
    if fenced:
        text = fenced.group(1)
    try:
        data = json.loads(text)
    except json.JSONDecodeError as exc:
        raise PlanError(f"balasan bukan JSON yang valid ({exc.msg})") from exc
    if not isinstance(data, dict):
        raise PlanError("balasan harus berupa objek JSON")

    action = data.get("action")
    if action not in ACTIONS:
        raise PlanError(f"'action' harus salah satu dari {', '.join(ACTIONS)}, didapat {action!r}")
    response = _text(data, "response")

    if action == "chat":
        return {"action": "chat", "response": response}

    if action == "learn_letters":
        letters = data.get("letters")
        if not isinstance(letters, list) or not letters:
            raise PlanError("'letters' wajib berupa daftar huruf")
        clean = sorted({_letter(x, "letters") for x in letters})
        return {"action": "learn_letters", "response": response, "letters": clean}

    words = data.get("words")
    if not isinstance(words, list) or not words:
        raise PlanError("'words' wajib berupa daftar kata yang tidak kosong")
    out_words = []
    total = 0
    for wi, word in enumerate(words, 1):
        letters = word.get("letters") if isinstance(word, dict) else None
        if not isinstance(letters, list) or not letters:
            raise PlanError(f"kata ke-{wi}: 'letters' wajib berupa daftar yang tidak kosong")
        items = []
        for li, item in enumerate(letters, 1):
            if not isinstance(item, dict):
                raise PlanError(f"kata ke-{wi} huruf ke-{li}: harus objek {{letter, hold_ms}}")
            items.append(
                {
                    "letter": _letter(item.get("letter"), f"kata ke-{wi} huruf ke-{li}"),
                    "hold_ms": _int_in(item.get("hold_ms"), *HOLD_MS, "hold_ms"),
                }
            )
        total += len(items)
        out_words.append({"text": "".join(i["letter"] for i in items), "letters": items})
    if total > MAX_LETTERS:
        raise PlanError(f"terlalu panjang: {total} huruf, maksimal {MAX_LETTERS}")

    return {
        "action": "generate_video",
        "response": response,
        "corrected": _text(data, "corrected"),
        "words": out_words,
        "pause_ms": _int_in(data.get("pause_ms"), *PAUSE_MS, "pause_ms"),
        "transition_ms": _int_in(data.get("transition_ms"), *TRANSITION_MS, "transition_ms"),
    }
