"""
Validasi balasan LLM (orkestrator). Balasan yang tidak sesuai format ditolak dengan
PlanError, tidak pernah diganti diam-diam dengan rencana lain.
"""

from __future__ import annotations

import json
import re
from typing import Any

MAX_LETTERS = 60
MAX_WORDS = 10  # per video
MAX_MESSAGE_WORDS = 50  # per pesan chat; samakan dengan MAX_MESSAGE_WORDS di AppChat.jsx
HOLD_MS = (200, 3000)
PAUSE_MS = (0, 3000)
TRANSITION_MS = (100, 1500)
ACTIONS = ("chat", "generate_video", "learn_letters", "out_of_scope")
OUT_OF_SCOPE_REPLY = (
    "Maaf, ISYARA hanya membahas bahasa isyarat, fenomena seputar teman-teman inklusi, dan fingerspelling BISINDO. "
    "Silakan tanyakan hal seputar itu atau minta video ejaan sebuah kata."
)
DEFAULT_HOLD_MS = 600  # sama dengan "biasanya 600" di prompt, untuk huruf yang tidak dieja LLM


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


def _spell(corrected: str, llm_words: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """
    Huruf dipecah dari teks koreksi, bukan dari LLM: model kecil sering melewatkan huruf
    (SELAMAT -> SELAT). Jeda per kata dan lama tahan huruf tetap keputusan LLM.
    """
    texts = [t for t in (re.sub(r"[^A-Z]", "", w.upper()) for w in corrected.split()) if t]
    if len(texts) != len(llm_words):
        raise PlanError(f"jumlah kata di 'corrected' ({len(texts)}) tidak sama dengan 'words' ({len(llm_words)})")
    words = []
    for text, llm in zip(texts, llm_words):
        holds: dict[str, int] = {}
        for item in llm["letters"]:
            holds.setdefault(item["letter"], item["hold_ms"])
        letters = [{"letter": c, "hold_ms": holds.get(c, DEFAULT_HOLD_MS)} for c in text]
        words.append({"text": text, "letters": letters, "pause_ms": llm["pause_ms"]})
    return words


def loads_json(raw: str) -> Any:
    """JSON dari balasan LLM; pagar ```json hanya pembungkus. PlanError kalau bukan JSON."""
    text = raw.strip()
    # Pagar ```json ... ``` hanya pembungkus, isinya tetap diperiksa penuh.
    fenced = re.fullmatch(r"```(?:json)?\s*(.*?)\s*```", text, flags=re.DOTALL)
    if fenced:
        text = fenced.group(1)
    try:
        data = json.loads(text)
    except json.JSONDecodeError as exc:
        raise PlanError(f"balasan bukan JSON yang valid ({exc.msg})") from exc
    return data


def parse_reply(raw: str) -> dict[str, Any]:
    """Ubah teks balasan LLM menjadi rencana yang sudah diperiksa."""
    data = loads_json(raw)
    if not isinstance(data, dict):
        raise PlanError("balasan harus berupa objek JSON")

    action = data.get("action")
    if action not in ACTIONS:
        raise PlanError(f"'action' harus salah satu dari {', '.join(ACTIONS)}, didapat {action!r}")
    if action == "out_of_scope":  # teks tetap: jawaban LLM di luar topik tidak pernah sampai ke pengguna
        return {"action": action, "response": OUT_OF_SCOPE_REPLY}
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
    if len(words) > MAX_WORDS:
        raise PlanError(f"terlalu panjang: {len(words)} kata, maksimal {MAX_WORDS} kata per video")
    out_words = []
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
        # Jeda setelah kata ini diatur LLM per kata; kata terakhir tidak punya jeda.
        last = wi == len(words)
        pause = 0 if last else _int_in(word.get("pause_ms"), *PAUSE_MS, f"kata ke-{wi} pause_ms")
        out_words.append({"text": "".join(i["letter"] for i in items), "letters": items, "pause_ms": pause})
    corrected = _text(data, "corrected")
    spelled = _spell(corrected, out_words)
    total = sum(len(w["letters"]) for w in spelled)
    if total > MAX_LETTERS:
        raise PlanError(f"terlalu panjang: {total} huruf, maksimal {MAX_LETTERS}")

    llm = [w["text"] for w in out_words]
    backend = [w["text"] for w in spelled]
    return {
        "action": "generate_video",
        "response": response,
        "corrected": corrected,
        "words": spelled,
        # Untuk penelitian: akurasi ejaan LLM dibanding ejaan backend yang dipakai video.
        "spelling": {"match": llm == backend, "llm": llm, "backend": backend},
        "transition_ms": _int_in(data.get("transition_ms"), *TRANSITION_MS, "transition_ms"),
    }
