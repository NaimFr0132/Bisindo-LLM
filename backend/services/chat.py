"""Layanan chat dengan LLM untuk deteksi intent & respon percakapan."""

from __future__ import annotations

import json
import re
from typing import Any, Optional

import httpx

from services.planner import DEFAULT_ENDPOINTS

SYSTEM_PROMPT = """Kamu adalah asisten ISYARA untuk bahasa isyarat BISINDO.

Tugasmu:
1. Jika user minta dibuatkan video (mis: "buatkan video HALO", "buat video kata SAYA"),
   balas dengan JSON:
   {"action": "generate_video", "word": "HALO", "response": "Baik, saya akan membuat video untuk kata HALO."}

2. Jika user chat biasa (mis: "apa itu BISINDO?", "halo", "apa kabar"),
   balas dengan JSON:
   {"action": "chat", "response": "BISINDO adalah bahasa isyarat Indonesia..."}

Aturan:
- word hanya huruf A-Z kapital, pisahkan spasi jika lebih dari 1 kata
- Respon harus ramah dan natural
- Output harus JSON valid tanpa markdown fence"""

PROVIDER_CANDIDATES: list[tuple[str, str, str]] = [
    ("openai", "https://api.openai.com/v1/chat/completions", "gpt-4o-mini"),
    ("gemini", "https://generativelanguage.googleapis.com/v1beta/openai", "gemini-2.0-flash"),
    ("deepseek", "https://api.deepseek.com/v1/chat/completions", "deepseek-chat"),
    ("openrouter", "https://openrouter.ai/api/v1/chat/completions", "openai/gpt-4o-mini"),
    ("groq", "https://api.groq.com/openai/v1/chat/completions", "llama-3.3-70b-versatile"),
]


def _candidate_order(api_key: str, provider: Optional[str]) -> list[tuple[str, str, str]]:
    p = (provider or "").strip().lower()
    if p and p != "auto" and p in DEFAULT_ENDPOINTS:
        url, model = DEFAULT_ENDPOINTS[p]
        rest = [c for c in PROVIDER_CANDIDATES if c[0] != p]
        return [(p, url, model)] + rest

    # Tebak urutan berdasarkan prefix key agar cepat
    if api_key.startswith("AIza"):
        first = "gemini"
    elif api_key.startswith("sk-or-"):
        first = "openrouter"
    elif api_key.startswith("gsk_"):
        first = "groq"
    else:
        first = "openai"

    ordered = [c for c in PROVIDER_CANDIDATES if c[0] == first]
    ordered += [c for c in PROVIDER_CANDIDATES if c[0] != first]
    return ordered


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
    temperature: float = 0.7,
) -> str:
    endpoint = _build_chat_completions_url(url)
    headers = {
        "Content-Type": "application/json",
        "Authorization": f"Bearer {api_key}",
    }
    payload = {
        "model": model,
        "messages": messages,
        "temperature": temperature,
    }

    resp = await client.post(endpoint, json=payload, headers=headers)
    if resp.is_error:
        detail = _extract_provider_error(resp)
        raise RuntimeError(f"HTTP {resp.status_code} ({endpoint}): {detail}")
    data = resp.json()
    return data.get("choices", [{}])[0].get("message", {}).get("content", "")


async def _call_anthropic(
    client: httpx.AsyncClient,
    api_key: str,
    system: str,
    user_message: str,
    base_url: Optional[str] = None,
    model: Optional[str] = None,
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
            "model": (model or "").strip() or "claude-3-5-haiku-latest",
            "max_tokens": 512,
            "system": system,
            "messages": [{"role": "user", "content": user_message}],
        },
    )
    if resp.is_error:
        detail = _extract_provider_error(resp)
        raise RuntimeError(f"HTTP {resp.status_code} ({endpoint}): {detail}")
    data = resp.json()
    blocks = data.get("content", [])
    return "".join(b.get("text", "") for b in blocks if b.get("type") == "text")


async def _call_gemini_native(
    client: httpx.AsyncClient,
    api_key: str,
    system: str,
    user_message: str,
) -> str:
    url = f"https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key={api_key}"
    resp = await client.post(
        url,
        headers={"Content-Type": "application/json"},
        json={
            "system_instruction": {"parts": [{"text": system}]},
            "contents": [{"parts": [{"text": user_message}]}],
        },
    )
    resp.raise_for_status()
    data = resp.json()
    return (
        data.get("candidates", [{}])[0]
        .get("content", {})
        .get("parts", [{}])[0]
        .get("text", "")
    )


async def _invoke_any_provider(
    message: str,
    system: str,
    api_key: str,
    provider: Optional[str] = None,
    base_url: Optional[str] = None,
    model: Optional[str] = None,
    temperature: float = 0.7,
) -> tuple[str, str]:
    messages = [
        {"role": "system", "content": system},
        {"role": "user", "content": message},
    ]

    norm_provider = (provider or "").strip().lower()

    async with httpx.AsyncClient(timeout=20) as client:
        if norm_provider == "anthropic" or (
            not base_url and norm_provider in ("", "auto") and api_key.startswith("sk-ant-")
        ):
            content = await _call_anthropic(
                client, api_key, system, message, base_url=base_url, model=model
            )
            return content, "anthropic"

        if base_url and base_url.strip():
            default_model = dict((c[0], c[2]) for c in PROVIDER_CANDIDATES).get(
                norm_provider, "gpt-4o-mini"
            )
            content = await _call_openai_compat(
                client,
                base_url.strip(),
                api_key,
                (model or "").strip() or default_model,
                messages,
                temperature,
            )
            return content, (norm_provider or "custom")

        if norm_provider and norm_provider != "auto":
            cand = next((c for c in PROVIDER_CANDIDATES if c[0] == norm_provider), None)
            if cand:
                cand_name, cand_url, cand_model = cand
                use_model = (model or "").strip() or cand_model
                content = await _call_openai_compat(
                    client, cand_url, api_key, use_model, messages, temperature
                )
                return content, cand_name

        last_err: Optional[Exception] = None
        for cand_name, cand_url, cand_model in _candidate_order(api_key, provider):
            use_model = (model or "").strip() or cand_model
            try:
                content = await _call_openai_compat(
                    client, cand_url, api_key, use_model, messages, temperature
                )
                return content, cand_name
            except Exception as exc:
                last_err = exc

        if last_err:
            raise last_err
        raise RuntimeError("Tidak ada provider yang cocok untuk API key ini")


async def chat_with_llm(
    message: str,
    api_key: Optional[str] = None,
    provider: str = "auto",
    base_url: Optional[str] = None,
    model: Optional[str] = None,
) -> dict[str, Any]:
    """Chat dengan LLM. Deteksi apakah user minta generate video atau chat biasa."""
    key = (api_key or "").strip()
    if not key:
        return {
            "action": "chat",
            "error": True,
            "response": "Mohon masukkan API terlebih dahulu di pengaturan.",
        }

    try:
        content, detected = await _invoke_any_provider(
            message=message,
            system=SYSTEM_PROMPT,
            api_key=key,
            provider=provider,
            base_url=base_url,
            model=model,
            temperature=0.7,
        )
        try:
            cleaned = re.sub(r"```json\s*|\s*```", "", content).strip()
            result = json.loads(cleaned)
            if "action" not in result:
                result["action"] = "chat"
            if "response" not in result:
                result["response"] = content
            result["provider"] = detected
            result["error"] = False
            return result
        except json.JSONDecodeError:
            return {
                "action": "chat",
                "provider": detected,
                "error": False,
                "response": content or "Maaf, saya tidak mengerti.",
            }
    except Exception as exc:
        return {
            "action": "chat",
            "error": True,
            "response": f"Error komunikasi dengan LLM: {exc}",
        }
