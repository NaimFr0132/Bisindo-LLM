"""Layanan ekspor video MP4 lewat Remotion (apps/renderer)."""

from __future__ import annotations

import asyncio
import json
import re
import shutil
import subprocess
import sys
from datetime import datetime
from typing import Any, Optional

from config import EXPORTS_DIR, RENDERER_DIR, RENDERER_PUBLIC, ROOT_JSX
from services.keypoints import TWO_HAND_LETTERS, build_frames_from_text


def make_uid(word: str) -> str:
    ts = datetime.now().strftime("%Y%m%d_%H%M%S")
    clean = re.sub(r"[^A-Z]", "", word.upper()) or "SESSION"
    return f"{ts}_{clean[:16]}"


def patch_root_jsx(keypoints_filename: str, total_frames: int) -> None:
    """Arahkan komposisi SignLLM di Root.jsx ke file keypoint & durasi baru."""
    src = ROOT_JSX.read_text(encoding="utf-8")
    pattern = re.compile(r'(<Composition\s+id="SignLLM"[\s\S]*?/>)', re.MULTILINE)
    m = pattern.search(src)
    if not m:
        raise RuntimeError("Blok komposisi SignLLM tidak ditemukan di Root.jsx")
    block = m.group(1)
    block = re.sub(
        r"durationInFrames=\{\d+\}", f"durationInFrames={{{total_frames}}}", block, count=1
    )
    block = re.sub(
        r"keypointsFile:\s*'[^']*'", f"keypointsFile: '{keypoints_filename}'", block, count=1
    )
    ROOT_JSX.write_text(src[: m.start(1)] + block + src[m.end(1) :], encoding="utf-8")


def _run_render(output_path: str) -> subprocess.CompletedProcess:
    cmd = ["npx", "remotion", "render", "src/index.jsx", "SignLLM", output_path]
    return subprocess.run(
        cmd,
        cwd=str(RENDERER_DIR),
        capture_output=True,
        text=True,
        shell=(sys.platform == "win32"),
    )


async def export_video(
    text: str,
    hold_frames: int = 18,
    transition_frames: int = 14,
    mode: str = "smooth",
    prefer_hand: str = "Right",
    frames: Optional[list[dict[str, Any]]] = None,
    word: Optional[str] = None,
) -> dict[str, Any]:
    """
    Render MP4. Kalau `frames` diberikan (rekaman sesi), frame itu yang dipakai;
    kalau tidak, frame dibangun dari `text`.
    """
    meta: list[dict[str, Any]] = []
    if frames:
        clean_word = re.sub(r"[^A-Z]", "", (word or text).upper()) or "SESSION"
    else:
        clean_word, frames, meta = build_frames_from_text(
            text,
            hold_frames=hold_frames,
            transition_frames=transition_frames,
            mode=mode,
            prefer_hand=prefer_hand,
        )
        if not frames:
            raise ValueError("Tidak ada huruf valid A-Z untuk diekspor")

    uid = make_uid(clean_word)
    total_frames = len(frames)

    kp_filename = f"keypoints_{uid.lower()}.json"
    kp_public_path = RENDERER_PUBLIC / kp_filename
    kp_output_path = EXPORTS_DIR / f"{uid}_keypoints.json"

    payload = {
        "word": clean_word,
        "totalFrames": total_frames,
        "fps": 30,
        "holdFrames": hold_frames,
        "transitionFrames": transition_frames,
        "mode": mode,
        "twoHandLetters": sorted(TWO_HAND_LETTERS & set(clean_word)),
        "letters": meta,
        "frames": frames,
    }

    RENDERER_PUBLIC.mkdir(parents=True, exist_ok=True)
    kp_public_path.write_text(json.dumps(payload), encoding="utf-8")
    shutil.copy2(kp_public_path, kp_output_path)

    patch_root_jsx(kp_filename, total_frames)

    out_mp4_public = RENDERER_PUBLIC / f"{uid.lower()}_signllm.mp4"
    final_mp4 = EXPORTS_DIR / f"{uid}.mp4"

    proc = await asyncio.to_thread(_run_render, str(out_mp4_public))
    if proc.returncode != 0 or not out_mp4_public.exists():
        tail = (proc.stderr or proc.stdout or "")[-1000:]
        raise RuntimeError(f"Render Remotion gagal: {tail}")

    shutil.copy2(out_mp4_public, final_mp4)
    return {
        "uid": uid,
        "word": clean_word,
        "total_frames": total_frames,
        "video_url": f"/storage/exports/{uid}.mp4",
        "keypoints_url": f"/storage/exports/{uid}_keypoints.json",
    }
