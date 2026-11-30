"""
Layanan perencanaan gestur (SignLLM planner).

Satu panggilan LLM di awal — bukan di render loop. Keluarannya JSON jadwal
(koreksi ejaan, segmentasi kata, jeda, durasi per huruf). Kalau API key kosong
atau panggilan gagal, dipakai rencana deterministik yang ekuivalen.
"""

from __future__ import annotations

import json
import re
from typing import Any, Optional

import httpx

DEFAULT_ENDPOINTS = {
    "openai": ("https://api.openai.com/v1/chat/completions", "gpt-4o-mini"),
    "deepseek": ("https://api.deepseek.com/v1/chat/completions", "deepseek-chat"),
    "gemini": (
        "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
        "gemini-2.0-flash",
    ),
}

PLANNER_SYSTEM_PROMPT = """Kamu adalah perencana gestur BISINDO fingerspelling.
Tugasmu menerima teks bahasa Indonesia mentah lalu mengembalikan JSON valid SAJA (tanpa markdown) dengan struktur:
{
  "original": "<teks asli>",
  "corrected": "<teks ejaan benar>",
  "tokens": [
    {"type": "spell", "text": "HALO", "letters": ["H","A","L","O"]},
    {"type": "pause", "ms": 400}
  ],
  "timing": {
    "slerpMs": 150,
    "holdMs": 600,
    "holdPerLetter": {"M": 750, "N": 750}
  }
}
Aturan:
- Perbaiki typo ringan bahasa Indonesia jika ada.
- Pisahkan antar kata dengan token {"type": "pause", "ms": 400}.
- Hanya huruf A-Z kapital di array "letters".
- Berikan durasi hold sedikit lebih lama (750-850 ms) untuk huruf mirip seperti M, N, U, V, K, P."""


def deterministic_plan(text: str) -> dict[str, Any]:
    words = [re.sub(r"[^A-Z]", "", w.upper()) for w in text.strip().split()]
    words = [w for w in words if w]
    tokens: list[dict[str, Any]] = []
    for idx, w in enumerate(words):
        tokens.append({"type": "spell", "text": w, "letters": list(w)})
        if idx < len(words) - 1:
            tokens.append({"type": "pause", "ms": 400})
    return {
        "original": text,
        "corrected": " ".join(words).lower() if words else "",
        "tokens": tokens,
        "timing": {
            "slerpMs": 150,
            "holdMs": 600,
            "holdPerLetter": {"M": 750, "N": 750},
        },
        "source": "deterministic",
    }


def _resolve_endpoint(provider: str, base_url: Optional[str]) -> tuple[str, str]:
    default_url, default_model = DEFAULT_ENDPOINTS.get(
        (provider or "openai").lower(), DEFAULT_ENDPOINTS["openai"]
    )
    url = (base_url or "").strip() or default_url
    if url.endswith("/v1") or url.endswith("/openai"):
        url = url.rstrip("/") + "/chat/completions"
    return url, default_model


async def plan_gesture(
    text: str,
    api_key: Optional[str] = None,
    provider: str = "openai",
    base_url: Optional[str] = None,
    model: Optional[str] = None,
) -> dict[str, Any]:
    api_key = (api_key or "").strip()
    if not api_key:
        return deterministic_plan(text)

    url, default_model = _resolve_endpoint(provider, base_url)
    payload = {
        "model": (model or "").strip() or default_model,
        "temperature": 0.1,
        "messages": [
            {"role": "system", "content": PLANNER_SYSTEM_PROMPT},
            {"role": "user", "content": text},
        ],
    }

    try:
        async with httpx.AsyncClient(timeout=20.0) as client:
            resp = await client.post(
                url,
                headers={
                    "Authorization": f"Bearer {api_key}",
                    "Content-Type": "application/json",
                },
                json=payload,
            )
            resp.raise_for_status()
            content = resp.json()["choices"][0]["message"]["content"].strip()
            content = re.sub(r"^```(?:json)?\s*|\s*```$", "", content, flags=re.DOTALL)
            parsed = json.loads(content)
            if "tokens" not in parsed:
                raise ValueError("Respons LLM tidak memuat 'tokens'")
            parsed["source"] = f"llm:{provider}"
            return parsed
    except Exception as exc:  # noqa: BLE001 - fallback disengaja
        fallback = deterministic_plan(text)
        fallback["llm_error"] = str(exc)
        return fallback
