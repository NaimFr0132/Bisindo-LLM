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
from services import conversations
from services.chat import ask_llm
from services.exporter import render_3d
from services.keypoints import FPS, build_frames_from_plan, get_bundle
from services.plan import PlanError, parse_reply

FULL_FACING = 10.0


def _weak_letters(meta: list[dict[str, Any]]) -> list[str]:
    return sorted({m["letter"] for m in meta if m["facing_score"] < FULL_FACING})


async def _make_video(reply: dict[str, Any], log: dict[str, Any]) -> tuple[str, dict[str, Any]]:
    clean, frames, meta = build_frames_from_plan(reply)
    log["dataset"] = {
        "bundle": config.BUNDLE_PATH.name,
        "memory": config.MEMORY_PATH.name,
        "letters": meta,  # sumber varian (dataset atau learned:...), skor hadap, durasi per huruf
    }
    uid = f"{time.strftime('%Y%m%d_%H%M%S')}_{clean[:16]}_{conversations.new_id()[:6]}"
    started = time.monotonic()
    path = await render_3d(frames, uid)
    log["render_seconds"] = round(time.monotonic() - started, 1)
    log["video_path"] = path.relative_to(config.BASE_DIR).as_posix()

    video = {
        "url": f"/storage/exports/{path.name}",
        "file": path.name,
        "word": " ".join(w["text"] for w in reply["words"]),
        "corrected": reply["corrected"],
        "frames": len(frames),
        "seconds": round(len(frames) / FPS, 1),
    }
    content = reply["response"]
    weak = _weak_letters(meta)
    if weak:
        content += (
            f"\n\nCatatan: huruf {', '.join(weak)} belum sepenuhnya menghadap depan. "
            f"Ketik \"pelajari huruf {' '.join(weak)}\" agar sistem mencari pose yang lebih baik dari dataset foto."
        )
    return content, video


async def _learn(letters: list[str], log: dict[str, Any]) -> str:
    learn = import_module(config.LEARN_MODULE).learn  # MediaPipe dimuat hanya saat dibutuhkan
    reports = await asyncio.to_thread(
        learn, letters, get_bundle(), config.MEMORY_PATH, config.PHOTO_DATASET_DIR
    )
    log["learning"] = reports
    lines = [
        f"- {r['letter']}: skor {r['before']} -> {r['after']} ({r['tried']} foto dicoba, {r['note']})"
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
) -> dict[str, Any]:
    user_msg = conversations.message("user", text)
    conv_id = conversations.append(conversation_id, text, [user_msg])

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
        raw, log["provider"], log["model"] = await ask_llm(text, api_key, provider, base_url, model)
        log["raw_llm"] = raw
        reply = parse_reply(raw)
        log["plan"] = reply
        if reply["action"] == "generate_video":
            content, video = await _make_video(reply, log)
        elif reply["action"] == "learn_letters":
            content = reply["response"] + "\n\n" + await _learn(reply["letters"], log)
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
    conversations.append(conv_id, text, [reply_msg])
    return {"conversation_id": conv_id, "messages": [user_msg, reply_msg]}
