"""Panggilan ke LLM (orkestrator ISYARA). Satu penyedia per permintaan, tanpa fallback diam-diam."""

from __future__ import annotations

from typing import Any, Optional

import httpx

import config

from services.plan import HOLD_MS, MAX_LETTERS, PAUSE_MS, TRANSITION_MS

SYSTEM_PROMPT = f"""Kamu adalah ISYARA, orkestrator video fingerspelling BISINDO (abjad A-Z).
Balas HANYA dengan satu objek JSON valid, tanpa markdown, sesuai salah satu bentuk ini.

1. Pengguna minta dibuatkan video (mis. "buatkan video hallo selamat datang"):
{{"action": "generate_video",
  "response": "<kalimat singkat untuk pengguna>",
  "corrected": "<teks yang diminta setelah typo diperbaiki, huruf kecil>",
  "words": [{{"letters": [{{"letter": "H", "hold_ms": 600}}, {{"letter": "A", "hold_ms": 600}}], "pause_ms": 500}},
            {{"letters": [{{"letter": "I", "hold_ms": 600}}]}}],
  "transition_ms": 450}}
Aturan:
- Hanya teks yang ingin dieja, tanpa kata perintah seperti "buatkan video".
- Perbaiki typo bahasa Indonesia (mis. "hallo" -> "halo"), tulis angka sebagai kata.
- Setiap "letter" tepat satu huruf kapital A-Z. Buang tanda baca. Satu objek di "words" per kata.
- hold_ms {HOLD_MS[0]}-{HOLD_MS[1]} (biasanya 600; 750-850 untuk huruf mirip M, N, U, V, K, P).
- pause_ms {PAUSE_MS[0]}-{PAUSE_MS[1]} di tiap kata (kecuali kata terakhir) adalah jeda setelah kata itu.
  Tentukan per kata, jangan disamakan: lebih panjang di akhir frasa/kalimat atau setelah koma,
  lebih pendek di antara kata yang menyatu (mis. "selamat datang").
- "transition_ms" WAJIB ada, satu angka {TRANSITION_MS[0]}-{TRANSITION_MS[1]} di tingkat atas objek (bukan di dalam "words"),
  yaitu lama perpindahan antarhuruf untuk seluruh video.
- Total maksimal {MAX_LETTERS} huruf. Kalau lebih, pakai bentuk 2 dan minta teks yang lebih pendek.

2. Percakapan biasa (mis. "apa itu BISINDO?"):
{{"action": "chat", "response": "<jawaban ramah dan singkat>"}}

3. Pengguna bilang huruf tertentu salah, terbalik, tidak menghadap ke depan, atau kurang jelas, dan minta diperbaiki
   (pose huruf itu akan ditolak dan dicari ulang dari dataset foto). Kalau hurufnya tidak disebut, pakai bentuk 2 dan tanyakan hurufnya:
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


async def _call_ollama(
    client: httpx.AsyncClient,
    messages: list[dict[str, str]],
    temperature: float,
) -> str:
    model = config.LOCAL_LLM_MODEL
    endpoint = f"{config.LOCAL_LLM_URL.rstrip('/')}/api/chat"
    try:
        resp = await client.post(
            endpoint,
            json={
                "model": model,
                "messages": messages,
                "stream": False,
                "format": "json",
                "think": False,  # mode berpikir Qwen lambat dan tidak dibutuhkan untuk JSON rencana
                "options": {"num_ctx": config.LOCAL_NUM_CTX, "temperature": temperature},
            },
        )
    except httpx.ConnectError as exc:
        raise RuntimeError("AI lokal belum aktif di server. Admin perlu menjalankan Ollama.") from exc
    except httpx.TimeoutException as exc:  # pesan bawaan httpx sering kosong
        raise RuntimeError("AI lokal terlalu lama merespons. Coba lagi sebentar lagi.") from exc
    if resp.status_code == 404:
        raise RuntimeError(f"Model {model} belum diunduh di server. Admin perlu menjalankan: ollama pull {model}")
    if resp.is_error:
        raise RuntimeError(f"HTTP {resp.status_code} ({endpoint}): {_extract_provider_error(resp)}")
    return resp.json().get("message", {}).get("content") or ""


async def local_status() -> dict[str, Any]:
    """Apakah Ollama terjangkau dan modelnya sudah diunduh. Untuk /api/health, bukan untuk pengguna."""
    model = config.LOCAL_LLM_MODEL
    try:
        async with httpx.AsyncClient(timeout=2) as client:
            resp = await client.get(f"{config.LOCAL_LLM_URL.rstrip('/')}/api/tags")
        names = {m.get("name", "") for m in resp.json().get("models", [])} if resp.is_success else set()
    except (httpx.HTTPError, ValueError, AttributeError):  # bukan Ollama atau balasan bukan JSON
        return {"ready": False, "model": model, "detail": "AI lokal belum aktif di server. Admin perlu menjalankan Ollama."}
    if model in names or f"{model}:latest" in names:
        return {"ready": True, "model": model, "detail": ""}
    return {"ready": False, "model": model, "detail": f"Model {model} belum diunduh. Admin perlu menjalankan: ollama pull {model}"}


async def _call_anthropic(
    client: httpx.AsyncClient,
    api_key: str,
    system: str,
    messages: list[dict[str, str]],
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
            # Anthropic tidak menerima role system di messages: digabung ke system.
            "system": "\n\n".join([system] + [m["content"] for m in messages if m["role"] == "system"]),
            "messages": [m for m in messages if m["role"] != "system"],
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
    history: Optional[list[dict[str, str]]] = None,
) -> tuple[str, str, str]:
    """Kirim satu pesan. Mengembalikan (teks_mentah, penyedia, model). Error jaringan/HTTP dilempar."""
    turns = list(history or []) + [{"role": "user", "content": message}]
    messages = [{"role": "system", "content": system}] + turns
    if not (api_key or "").strip():
        async with httpx.AsyncClient(timeout=180) as client:  # muat model pertama kali bisa > 60 detik
            return await _call_ollama(client, messages, temperature), "lokal", config.LOCAL_LLM_MODEL

    name = (provider or "").strip().lower()
    if name in ("", "auto"):
        name = provider_for_key(api_key)
    base_url = (base_url or "").strip() if config.RESEARCH_MODE else ""
    model = (model or "").strip()

    async with httpx.AsyncClient(timeout=60) as client:
        if name == "anthropic":
            use_model = model or ANTHROPIC_MODEL
            raw = await _call_anthropic(client, api_key, system, turns, base_url, use_model, temperature)
            return raw, name, use_model

        cand = next((c for c in PROVIDER_CANDIDATES if c[0] == name), None)
        url = base_url or (cand[1] if cand else "")
        if not url:
            raise RuntimeError(f"Penyedia '{name}' butuh Base URL di Pengaturan")
        use_model = model or (cand[2] if cand else "gpt-4o-mini")
        raw = await _call_openai_compat(client, url, api_key, use_model, messages, temperature)
        return raw, name, use_model
