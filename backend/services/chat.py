"""Panggilan ke LLM (orkestrator ISYARA). Satu penyedia per permintaan, tanpa fallback diam-diam."""

from __future__ import annotations

from typing import Optional

import httpx

from services.plan import HOLD_MS, MAX_LETTERS, PAUSE_MS, TRANSITION_MS

SYSTEM_PROMPT = f"""Kamu adalah ISYARA, orkestrator video fingerspelling BISINDO (abjad A-Z).
Balas HANYA dengan satu objek JSON valid, tanpa markdown, sesuai salah satu bentuk ini.

1. Pengguna minta dibuatkan video (mis. "buatkan video hallo selamat datang"):
{{"action": "generate_video",
  "response": "<kalimat singkat untuk pengguna>",
  "corrected": "<teks yang diminta setelah typo diperbaiki, huruf kecil>",
  "words": [{{"letters": [{{"letter": "H", "hold_ms": 600}}, {{"letter": "A", "hold_ms": 600}}]}}],
  "pause_ms": 400,
  "transition_ms": 450}}
Aturan:
- Hanya teks yang ingin dieja, tanpa kata perintah seperti "buatkan video".
- Perbaiki typo bahasa Indonesia (mis. "hallo" -> "halo"), tulis angka sebagai kata.
- Setiap "letter" tepat satu huruf kapital A-Z. Buang tanda baca. Satu objek di "words" per kata.
- hold_ms {HOLD_MS[0]}-{HOLD_MS[1]} (biasanya 600; 750-850 untuk huruf mirip M, N, U, V, K, P).
- pause_ms {PAUSE_MS[0]}-{PAUSE_MS[1]} adalah jeda antarkata, transition_ms {TRANSITION_MS[0]}-{TRANSITION_MS[1]} adalah perpindahan antarhuruf.
- Total maksimal {MAX_LETTERS} huruf. Kalau lebih, pakai bentuk 2 dan minta teks yang lebih pendek.

2. Percakapan biasa (mis. "apa itu BISINDO?"):
{{"action": "chat", "response": "<jawaban ramah dan singkat>"}}

3. Pengguna minta huruf tertentu diperbaiki atau dipelajari ulang karena tangannya tidak menghadap ke depan atau kurang jelas:
{{"action": "learn_letters", "letters": ["F", "N"], "response": "<kalimat singkat>"}}"""

PROVIDER_CANDIDATES: list[tuple[str, str, str]] = [
    ("openai", "https://api.openai.com/v1/chat/completions", "gpt-4o-mini"),
    ("gemini", "https://generativelanguage.googleapis.com/v1beta/openai", "gemini-2.0-flash"),
    ("deepseek", "https://api.deepseek.com/v1/chat/completions", "deepseek-chat"),
    ("openrouter", "https://openrouter.ai/api/v1/chat/completions", "openai/gpt-4o-mini"),
    ("groq", "https://api.groq.com/openai/v1/chat/completions", "llama-3.3-70b-versatile"),
]
ANTHROPIC_MODEL = "claude-3-5-haiku-latest"


def provider_for_key(api_key: str) -> str:
    """Tebak penyedia dari awalan key. Key hanya dikirim ke satu penyedia ini."""
    if api_key.startswith("sk-ant-"):
        return "anthropic"
    if api_key.startswith("AIza"):
        return "gemini"
    if api_key.startswith("sk-or-"):
        return "openrouter"
    if api_key.startswith("gsk_"):
        return "groq"
    return "openai"


def _build_chat_completions_url(base_url: str) -> str:
    clean = base_url.strip().rstrip("/")
    if clean.endswith("/chat/completions"):
        return clean
    return f"{clean}/chat/completions"


def _extract_provider_error(resp: httpx.Response) -> str:
    try:
        body = resp.json()
        if isinstance(body, list) and body:
            body = body[0]
        if isinstance(body, dict):
            err = body.get("error")
            if isinstance(err, dict):
                msg = err.get("message") or err.get("status")
                if msg:
                    return str(msg)
            elif isinstance(err, str):
                return err
            if body.get("message"):
                return str(body["message"])
    except Exception:
        pass
    text = resp.text.strip()
    return text[:300] if text else resp.reason_phrase


async def _call_openai_compat(
    client: httpx.AsyncClient,
    url: str,
    api_key: str,
    model: str,
    messages: list[dict[str, str]],
    temperature: float,
) -> str:
    endpoint = _build_chat_completions_url(url)
    resp = await client.post(
        endpoint,
        json={"model": model, "messages": messages, "temperature": temperature},
        headers={"Content-Type": "application/json", "Authorization": f"Bearer {api_key}"},
    )
    if resp.is_error:
        raise RuntimeError(f"HTTP {resp.status_code} ({endpoint}): {_extract_provider_error(resp)}")
    choices = resp.json().get("choices") or [{}]
    return choices[0].get("message", {}).get("content") or ""


async def _call_anthropic(
    client: httpx.AsyncClient,
    api_key: str,
    system: str,
    user_message: str,
    base_url: Optional[str],
    model: str,
    temperature: float,
) -> str:
    base = (base_url or "https://api.anthropic.com").strip().rstrip("/")
    endpoint = base if base.endswith("/v1/messages") else f"{base}/v1/messages"
    resp = await client.post(
        endpoint,
        headers={
            "Content-Type": "application/json",
            "x-api-key": api_key,
            "anthropic-version": "2023-06-01",
        },
        json={
            "model": model,
            "max_tokens": 2048,
            "temperature": temperature,
            "system": system,
            "messages": [{"role": "user", "content": user_message}],
        },
    )
    if resp.is_error:
        raise RuntimeError(f"HTTP {resp.status_code} ({endpoint}): {_extract_provider_error(resp)}")
    blocks = resp.json().get("content", [])
    return "".join(b.get("text", "") for b in blocks if b.get("type") == "text")


async def ask_llm(
    message: str,
    api_key: str,
    provider: Optional[str] = None,
    base_url: Optional[str] = None,
    model: Optional[str] = None,
    system: str = SYSTEM_PROMPT,
    temperature: float = 0.2,
) -> tuple[str, str, str]:
    """Kirim satu pesan. Mengembalikan (teks_mentah, penyedia, model). Error jaringan/HTTP dilempar."""
    name = (provider or "").strip().lower()
    if name in ("", "auto"):
        name = provider_for_key(api_key)
    base_url = (base_url or "").strip()
    model = (model or "").strip()

    async with httpx.AsyncClient(timeout=60) as client:
        if name == "anthropic":
            use_model = model or ANTHROPIC_MODEL
            raw = await _call_anthropic(client, api_key, system, message, base_url, use_model, temperature)
            return raw, name, use_model

        cand = next((c for c in PROVIDER_CANDIDATES if c[0] == name), None)
        url = base_url or (cand[1] if cand else "")
        if not url:
            raise RuntimeError(f"Penyedia '{name}' butuh Base URL di Pengaturan")
        use_model = model or (cand[2] if cand else "gpt-4o-mini")
        messages = [{"role": "system", "content": system}, {"role": "user", "content": message}]
        raw = await _call_openai_compat(client, url, api_key, use_model, messages, temperature)
        return raw, name, use_model
