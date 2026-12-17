"""Layanan ekspor video MP4 lewat Remotion (apps/renderer)."""

from __future__ import annotations

import asyncio
import json
import re
import shutil
import subprocess
import sys
import uuid
from datetime import datetime
from pathlib import Path
from typing import Any, Optional

import config
from config import EXPORTS_DIR, HAND_MODEL_DIR, RENDERER_DIR, RENDERER_PUBLIC, TEMP_DIR
from services.keypoints import TWO_HAND_LETTERS, build_frames_from_text

# Satu render Remotion sekaligus: render memakai CPU penuh, antrean lebih cepat dari paralel.
_render_lock = asyncio.Lock()


async def _remotion(composition: str, props_data: dict[str, Any], uid: str, *extra: str) -> Path:
    """
    Render satu komposisi ke storage/exports/{uid}.mp4. Data dikirim lewat --props,
    jadi Root.jsx tidak pernah diubah dan render tidak saling tertukar.
    """
    props = TEMP_DIR / f"{uid}_props.json"
    out = EXPORTS_DIR / f"{uid}.mp4"
    props.write_text(json.dumps(props_data), encoding="utf-8")
    cmd = [
        "npx", "remotion", "render", "src/index.jsx", composition, str(out),
        f"--props={props}", *extra, "--log=error",
    ]
    try:
        async with _render_lock:
            proc = await asyncio.to_thread(
                subprocess.run,
                cmd,
                cwd=str(RENDERER_DIR),
                capture_output=True,
                text=True,
                shell=(sys.platform == "win32"),
                timeout=900,
            )
    finally:
        props.unlink(missing_ok=True)
    if proc.returncode != 0 or not out.exists():
        tail = (proc.stderr or proc.stdout or "")[-800:]
        raise RuntimeError(f"Render video gagal: {tail}")
    return out


async def render_3d(frames: list[dict[str, Any]], uid: str) -> Path:
    """Render avatar tangan 3D (komposisi Isyara3D) ke storage/exports/{uid}.mp4."""
    # Container Linux tidak punya GPU: pakai WebGL perangkat lunak.
    gl = "swangle" if sys.platform == "linux" else "angle"
    return await _remotion("Isyara3D", {"frames": frames}, uid, f"--public-dir={HAND_MODEL_DIR}", f"--gl={gl}")


def make_uid(word: str) -> str:
    """YYYYMMDD_HHMMSS_<KATA>_<acak>: akhiran acak mencegah dua render di detik yang sama saling timpa."""
    ts = datetime.now().strftime("%Y%m%d_%H%M%S")
    clean = re.sub(r"[^A-Z]", "", word.upper()) or "SESSION"
    return f"{ts}_{clean[:16]}_{uuid.uuid4().hex[:6]}"


def video_path(path: Path) -> str:
    """Lokasi file relatif terhadap root repo, mis. storage/exports/xxx.mp4."""
    return path.relative_to(config.BASE_DIR).as_posix()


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

    # Komposisi SignLLM membaca keypoint lewat staticFile, jadi salinannya harus ada di public/.
    RENDERER_PUBLIC.mkdir(parents=True, exist_ok=True)
    kp_public_path.write_text(json.dumps(payload), encoding="utf-8")
    shutil.copy2(kp_public_path, kp_output_path)
    try:
        final_mp4 = await _remotion(
            "SignLLM",
            {"word": clean_word, "keypointsFile": kp_filename, "totalFrames": total_frames},
            uid,
        )
    finally:
        kp_public_path.unlink(missing_ok=True)

    return {
        "uid": uid,
        "word": clean_word,
        "total_frames": total_frames,
        "video_url": f"/storage/exports/{final_mp4.name}",
        "video_path": video_path(final_mp4),
        "keypoints_url": f"/storage/exports/{kp_output_path.name}",
        "keypoints_path": video_path(kp_output_path),
    }


async def compile_from_frames(
    word: str,
    frames: list[str],
    fps: int = 30,
) -> dict[str, Any]:
    """
    Compile video dari captured frames (base64 PNG data URLs).
    Menggunakan FFmpeg untuk compile image sequence jadi MP4.
    """
    import base64


    if not frames:
        raise ValueError("Tidak ada frame untuk dikompilasi")
    
    uid = make_uid(word)
    
    # Create temporary directory for frames
    frames_dir = EXPORTS_DIR / f"temp_{uid}"
    frames_dir.mkdir(parents=True, exist_ok=True)
    
    try:
        # Decode base64 frames and save as PNG
        for i, frame_data in enumerate(frames):
            # Remove data URL prefix (data:image/png;base64,...)
            if ',' in frame_data:
                frame_data = frame_data.split(',', 1)[1]
            
            img_bytes = base64.b64decode(frame_data)
            frame_path = frames_dir / f"frame_{i:05d}.png"
            frame_path.write_bytes(img_bytes)
        
        # FFmpeg compile
        output_mp4 = EXPORTS_DIR / f"{uid}.mp4"
        
        cmd = [
            "ffmpeg",
            "-y",  # Overwrite output
            "-framerate", str(fps),
            "-i", str(frames_dir / "frame_%05d.png"),
            "-c:v", "libx264",
            "-preset", "medium",
            "-crf", "23",
            "-pix_fmt", "yuv420p",
            "-movflags", "+faststart",
            str(output_mp4),
        ]
        
        proc = await asyncio.to_thread(
            subprocess.run,
            cmd,
            capture_output=True,
            text=True,
            shell=(sys.platform == "win32"),
        )
        
        if proc.returncode != 0 or not output_mp4.exists():
            tail = (proc.stderr or proc.stdout or "")[-1000:]
            raise RuntimeError(f"FFmpeg compilation failed: {tail}")
        
        return {
            "uid": uid,
            "word": word,
            "total_frames": len(frames),
            "video_url": f"/storage/exports/{uid}.mp4",
            "mp4_url": f"/storage/exports/{uid}.mp4",
            "video_path": video_path(output_mp4),
        }
    
    finally:
        # Cleanup temporary frames
        if frames_dir.exists():
            shutil.rmtree(frames_dir)
