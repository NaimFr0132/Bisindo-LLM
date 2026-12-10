"""
Riwayat percakapan untuk LLM: pesan terbaru yang muat dalam anggaran token penyedia,
ditambah ringkasan pesan yang lebih lama. Ringkasan disimpan di file percakapan.
"""

from __future__ import annotations

from typing import Any, Awaitable, Callable, Optional

import config
from services.chat import SYSTEM_PROMPT

OUTPUT_RESERVE = 1024  # token yang disisakan untuk balasan LLM

Summarize = Callable[[list[dict[str, str]]], Awaitable[str]]


def tokens(text: str) -> int:
    # shortcut: perkiraan 4 karakter per token; pakai tokenizer model kalau anggaran sering meleset.
    return len(text) // 4


def budget(api_key: str) -> int:
    total = config.API_CONTEXT_TOKENS if (api_key or "").strip() else config.LOCAL_NUM_CTX
    return total - OUTPUT_RESERVE - tokens(SYSTEM_PROMPT)


def _entry(msg: dict[str, Any]) -> Optional[dict[str, str]]:
    if msg.get("role") not in ("user", "assistant"):
        return None  # pesan error (notice) tidak boleh ditiru LLM
    content = msg.get("content", "")
    if msg.get("video"):
        content += f"\n[video dibuat: {msg['video'].get('word', '')}]"
    return {"role": msg["role"], "content": content}


def _indexed(messages: list[dict[str, Any]], start: int = 0) -> list[tuple[int, dict[str, str]]]:
    """(indeks asli, pesan) yang layak jadi riwayat. Pertukaran yang gagal dibuang seluruhnya."""
    out = []
    for i in range(start, len(messages)):
        nxt = messages[i + 1] if i + 1 < len(messages) else None
        if messages[i].get("role") == "user" and nxt is not None and nxt.get("role") == "notice":
            continue  # tanpa ini LLM menjawab ulang permintaan yang sudah gagal
        e = _entry(messages[i])
        if e is not None:
            out.append((i, e))
    return out


def as_history(messages: list[dict[str, Any]]) -> list[dict[str, str]]:
    return [e for _, e in _indexed(messages)]


def _summary_msg(summary: str) -> dict[str, str]:
    return {"role": "system", "content": f"Ringkasan percakapan sebelumnya: {summary}"}


def _newest_fitting(items: list[tuple[int, dict[str, str]]], limit: int) -> list[tuple[int, dict[str, str]]]:
    kept, used = [], 0
    for item in reversed(items):
        used += tokens(item[1]["content"])
        if used > limit:
            break
        kept.append(item)
    return kept[::-1]


async def build(
    conv: Optional[dict[str, Any]], text: str, budget_tokens: int, summarize: Summarize
) -> tuple[list[dict[str, str]], dict[str, Any]]:
    """Mengembalikan (riwayat, info). info: {"summary_upto": n} kalau ringkasan baru dibuat, {"summary_error": ...} kalau gagal."""
    if not conv:
        return [], {}
    start = conv.get("summary_upto", 0)
    raw = conv.get("messages", [])
    items = _indexed(raw, start)
    if items and items[-1][1] == {"role": "user", "content": text}:
        items = items[:-1]  # pesan yang sedang diproses sudah disimpan sebelum LLM dipanggil

    old = conv.get("summary")
    head = [_summary_msg(old)] if old else []
    room = budget_tokens - tokens(text) - sum(tokens(m["content"]) for m in head)
    if room <= 0:
        return [], {}
    if sum(tokens(e["content"]) for _, e in items) <= room:
        return head + [e for _, e in items], {}

    kept = _newest_fitting(items, room // 2)
    cut = kept[0][0] if kept else len(raw)
    older = head + [e for i, e in items if i < cut]
    try:
        summary = await summarize(older)
    except Exception as exc:  # noqa: BLE001 - ringkasan gagal tidak boleh menggagalkan balasan
        return head + [e for _, e in _newest_fitting(items, room)], {"summary_error": str(exc)}
    return [_summary_msg(summary)] + [e for _, e in kept], {"summary_upto": cut, "summary": summary}
