"""
Layanan perencanaan gestur untuk studio lama (POST /api/plan).

Satu panggilan LLM lewat services.chat.ask_llm, jadi semua penyedia yang didukung chat
juga didukung di sini. Kegagalan LLM atau format yang rusak dilaporkan sebagai error,
tidak pernah diganti diam-diam dengan rencana lain.
"""

from __future__ import annotations

import json
import re
from typing import Any, Optional

from services.chat import ask_llm
from services.plan import PlanError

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


def parse_plan(raw: str) -> dict[str, Any]:
    """Ubah balasan LLM menjadi rencana; PlanError kalau bukan objek JSON dengan daftar 'tokens'."""
    text = re.sub(r"^```(?:json)?\s*|\s*```$", "", raw.strip(), flags=re.DOTALL)
    try:
        data = json.loads(text)
    except json.JSONDecodeError as exc:
        raise PlanError(f"balasan bukan JSON yang valid ({exc.msg})") from exc
    if not isinstance(data, dict) or not isinstance(data.get("tokens"), list):
        raise PlanError("balasan harus objek JSON dengan daftar 'tokens'")
    return data


async def plan_gesture(
    text: str,
    api_key: str,
    provider: Optional[str] = None,
    base_url: Optional[str] = None,
    model: Optional[str] = None,
) -> dict[str, Any]:
    """Error jaringan/HTTP dari LLM dilempar apa adanya; format rusak dilempar sebagai PlanError."""
    raw, used_provider, used_model = await ask_llm(
        text, api_key, provider, base_url, model, system=PLANNER_SYSTEM_PROMPT, temperature=0.1
    )
    plan = parse_plan(raw)
    plan["source"] = f"llm:{used_provider}"
    plan["model"] = used_model
    return plan
