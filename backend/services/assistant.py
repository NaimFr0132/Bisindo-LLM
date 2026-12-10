"""
Alur satu pesan chat ISYARA:
pesan -> LLM (orkestrator) -> validasi rencana -> frame keypoint -> render MP4 3D -> pesan video.
Setiap permintaan dicatat (log) di pesan balasan dan disimpan bersama percakapan.
"""

from __future__ import annotations

import asyncio
import time
from importlib import import_module
from typing import Any, Optional

import config
from services import context, conversations
from services.chat import ask_llm
from services.exporter import make_uid, render_3d, video_path
from services.keypoints import FPS, build_frames_from_plan, get_bundle
from services.plan import PlanError, loads_json, parse_reply

SUMMARY_PROMPT = (
    "Ringkas percakapan berikut dalam bahasa Indonesia, maksimal 150 kata. Sebutkan kata atau huruf "
    'yang sudah dibuatkan video dan keluhan pengguna. Balas JSON {"summary": "..."}.'
)

FULL_FACING = 10.0


def _weak_letters(meta: list[dict[str, Any]]) -> list[str]:
    return sorted({m["letter"] for m in meta if m["facing_score"] < FULL_FACING})


async def _make_video(reply: dict[str, Any], log: dict[str, Any]) -> tuple[str, dict[str, Any]]:
    clean, frames, meta = build_frames_from_plan(reply)
    # Penilai sebelum render: huruf yang telapaknya belum menghadap depan dipelajari ulang
    # dari dataset foto dulu; varian yang lebih baik disimpan ke memori lalu frame dibangun ulang.
    weak = _weak_letters(meta)
    learned = ""
    if weak:
        learned = await _learn(weak, log)
        if not any(r["tried"] for r in log["learning"]):
            learned = ""  # semua foto sudah pernah dicoba: tidak ada yang baru untuk dilaporkan
        clean, frames, meta = build_frames_from_plan(reply)
        weak = _weak_letters(meta)
    log["dataset"] = {
        "bundle": config.BUNDLE_PATH.name,
        "memory": config.MEMORY_PATH.name,
        "letters": meta,  # sumber varian (dataset atau learned:...), skor hadap, durasi per huruf
    }
    started = time.monotonic()
    path = await render_3d(frames, make_uid(clean))
    log["render_seconds"] = round(time.monotonic() - started, 1)
    log["video_path"] = video_path(path)

    video = {
        "url": f"/storage/exports/{path.name}",
        "file": path.name,
        "word": " ".join(w["text"] for w in reply["words"]),
        "corrected": reply["corrected"],
        "frames": len(frames),
        "seconds": round(len(frames) / FPS, 1),
    }
    content = reply["response"]
    if learned:
        content += "\n\n" + learned
    if weak:
        content += (
            f"\n\nCatatan: huruf {', '.join(weak)} tetap memakai pose dengan punggung atau sisi tangan "
            "menghadap kamera, karena tidak ada foto di dataset yang lebih baik."
        )
    return content, video


def parse_summary(raw: str) -> str:
    """Teks ringkasan dari balasan LLM. ValueError (PlanError) kalau kosong atau bukan bentuk {"summary": "..."}."""
    data = loads_json(raw)
    summary = data.get("summary") if isinstance(data, dict) else None
    if not isinstance(summary, str) or not summary.strip():
        raise PlanError("ringkasan kosong atau bukan teks")
    return summary.strip()


# Dua permintaan yang belajar bersamaan bisa saling menimpa file memori.
_learn_lock = asyncio.Lock()


async def _learn(letters: list[str], log: dict[str, Any], reject_current: bool = False) -> str:
    learn = import_module(config.LEARN_MODULE).learn  # MediaPipe dimuat hanya saat dibutuhkan
    async with _learn_lock:
        reports = await asyncio.to_thread(
            learn, letters, get_bundle(), config.MEMORY_PATH, config.PHOTO_DATASET_DIR,
            reject_current=reject_current,
        )
    log["learning"] = reports
    lines = [
        (f"- {r['letter']}: varian {r['rejected']} ditolak. " if r.get("rejected") else f"- {r['letter']}: ")
        + f"skor {r['before']} -> {r['after']} ({r['tried']} foto dicoba, {r['note']})"
        for r in reports
    ]
    return "Hasil belajar dari dataset foto (disimpan di memori, tetap dipakai walau API diganti):\n" + "\n".join(lines)


async def handle_message(
    conversation_id: Optional[str],
    text: str,
    api_key: str,
    provider: Optional[str],
    base_url: Optional[str],
    model: Optional[str],
    client_id: str,
) -> dict[str, Any]:
    user_msg = conversations.message("user", text)
    conv_id = conversations.append(conversation_id, text, [user_msg], client_id)

    log: dict[str, Any] = {
        "original_text": text,
        "provider": None,
        "model": None,
        "raw_llm": None,
        "plan": None,
        "status": "ok",
        "error": None,
        "started_at": conversations.now(),
    }
    role, content, video = "assistant", "", None
    try:
        async def summarize(older: list[dict[str, str]]) -> str:
            lines = "\n".join(f"{m['role']}: {m['content']}" for m in older)
            raw_summary, _, _ = await ask_llm(lines, api_key, provider, base_url, model, system=SUMMARY_PROMPT)
            return parse_summary(raw_summary)

        conv = conversations.get(conv_id, client_id)
        history, info = await context.build(conv, text, context.budget(api_key), summarize)
        if "summary_upto" in info:
            conversations.set_summary(conv_id, info["summary"], info["summary_upto"])
        log.update(info)
        raw, log["provider"], log["model"] = await ask_llm(
            text, api_key, provider, base_url, model, history=history
        )
        log["raw_llm"] = raw
        reply = parse_reply(raw)
        log["plan"] = reply
        if reply["action"] == "generate_video":
            content, video = await _make_video(reply, log)
        elif reply["action"] == "learn_letters":
            # Pengguna yang bilang hurufnya salah: varian yang sedang dipakai ditolak dulu.
            content = reply["response"] + "\n\n" + await _learn(reply["letters"], log, reject_current=True)
        else:
            content = reply["response"]
    except PlanError as exc:
        role, log["status"], log["error"] = "notice", "invalid_plan", str(exc)
        content = f"Balasan LLM tidak sesuai format, permintaan dibatalkan: {exc}"
    except Exception as exc:  # noqa: BLE001 - semua kegagalan dilaporkan ke chat & log
        stage = "llm_error" if log["raw_llm"] is None else "pipeline_error"
        role, log["status"], log["error"] = "notice", stage, str(exc)
        content = f"Permintaan gagal ({'LLM' if stage == 'llm_error' else 'pembuatan video'}): {exc}"
    log["finished_at"] = conversations.now()

    extra = {"log": log}
    if video:
        extra["video"] = video
    reply_msg = conversations.message(role, content, **extra)
    conversations.append(conv_id, text, [reply_msg], client_id)
    return {"conversation_id": conv_id, "messages": [user_msg, reply_msg]}
