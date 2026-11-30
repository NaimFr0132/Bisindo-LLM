"""WebSocket /ws/keypoints — streaming 21 landmark per tangan secara real-time."""

from __future__ import annotations

import asyncio
import json
from typing import Any, Optional

from fastapi import APIRouter, WebSocket, WebSocketDisconnect

from services.keypoints import build_frames_from_text

router = APIRouter()


@router.websocket("/ws/keypoints")
async def ws_keypoints(websocket: WebSocket):
    await websocket.accept()

    stream_task: Optional[asyncio.Task] = None
    pause_event = asyncio.Event()
    pause_event.set()
    speed = {"value": 1.0}

    async def stop_stream():
        nonlocal stream_task
        if stream_task and not stream_task.done():
            stream_task.cancel()
            try:
                await stream_task
            except asyncio.CancelledError:
                pass
        stream_task = None

    async def run_stream(
        text: str, hold_frames: int, transition_frames: int, mode: str, fps: int
    ):
        clean, frames, meta = build_frames_from_text(
            text,
            hold_frames=hold_frames,
            transition_frames=transition_frames,
            mode=mode,
        )
        if not frames:
            await websocket.send_json(
                {"type": "error", "message": "Tidak ada huruf valid A-Z di bundle"}
            )
            return

        total = len(frames)
        await websocket.send_json(
            {"type": "start", "word": clean, "totalFrames": total, "fps": fps, "letters": meta}
        )

        for idx, fr in enumerate(frames):
            await pause_event.wait()
            await websocket.send_json(
                {
                    "type": "frame",
                    "frame": idx,
                    "totalFrames": total,
                    "letter": fr["letter"],
                    "phase": fr["phase"],
                    "twoHand": fr["right_hand"] is not None and fr["left_hand"] is not None,
                    "right_hand": fr["right_hand"],
                    "left_hand": fr["left_hand"],
                }
            )
            await asyncio.sleep(1.0 / max(1.0, fps * speed["value"]))

        await websocket.send_json({"type": "done", "word": clean, "totalFrames": total})

    try:
        while True:
            msg: dict[str, Any] = json.loads(await websocket.receive_text())
            action = msg.get("action")

            if action == "stream":
                await stop_stream()
                pause_event.set()
                speed["value"] = float(msg.get("speed", 1.0))
                stream_task = asyncio.create_task(
                    run_stream(
                        str(msg.get("text", "SAYA")),
                        int(msg.get("hold_frames", 18)),
                        int(msg.get("transition_frames", 14)),
                        str(msg.get("mode", "smooth")),
                        int(msg.get("fps", 30)),
                    )
                )
            elif action == "pause":
                pause_event.clear()
            elif action == "resume":
                pause_event.set()
            elif action == "speed":
                value = float(msg.get("speed", 1.0))
                if value > 0:
                    speed["value"] = value
            elif action == "stop":
                await stop_stream()
                await websocket.send_json({"type": "stopped"})
    except (WebSocketDisconnect, json.JSONDecodeError):
        await stop_stream()
    except Exception:  # noqa: BLE001 - klien putus di tengah stream
        await stop_stream()
