"""Router REST: health, planner, ekspor video, dan sesi."""

from __future__ import annotations

import re
from typing import Optional

from fastapi import APIRouter, Depends, Header, HTTPException

from api.schemas import ChatRequest, CompileVideoRequest, ExportVideoRequest, PlanRequest, SessionSaveRequest, ValidateKeyRequest
from config import ROOT_JSX
from services import conversations, exporter, planner
from services.assistant import handle_message
from services.chat import ask_llm
from services.keypoints import TWO_HAND_LETTERS, available_letters
from services.plan import PlanError
from sessions import store as session_store

router = APIRouter(prefix="/api")


def client_id(x_isyara_client: str = Header(...)) -> str:
    """ID acak browser (bukan akun). Dipakai untuk memisahkan riwayat antarpengguna."""
    if not re.fullmatch(r"[0-9a-f]{32}", x_isyara_client):
        raise HTTPException(status_code=400, detail="Header X-Isyara-Client tidak valid")
    return x_isyara_client


def _require_key(api_key: Optional[str]) -> str:
    key = (api_key or "").strip()
    if not key:
        raise HTTPException(status_code=400, detail="API key belum diisi. Buka Pengaturan untuk mengisinya.")
    return key


@router.get("/health")
async def health():
    return {
        "status": "ok",
        "letters": available_letters(),
        "two_hand_letters": sorted(TWO_HAND_LETTERS),
        "remotion_ready": ROOT_JSX.exists(),
    }


@router.post("/plan")
async def plan_gesture(req: PlanRequest):
    """Rencana gestur dari LLM. Gagal = error ke pengguna, tanpa rencana pengganti."""
    key = _require_key(req.api_key)
    if not req.text.strip():
        raise HTTPException(status_code=400, detail="Teks tidak boleh kosong")
    try:
        return await planner.plan_gesture(req.text, key, req.provider, req.base_url, req.model)
    except PlanError as exc:
        raise HTTPException(status_code=502, detail=f"Balasan LLM tidak sesuai format: {exc}") from exc
    except Exception as exc:  # noqa: BLE001 - pesan penyedia diteruskan ke pengguna
        raise HTTPException(status_code=502, detail=f"Permintaan ke LLM gagal: {exc}") from exc


@router.post("/chat")
async def chat(req: ChatRequest, client: str = Depends(client_id)):
    """Satu pesan chat: dijawab, atau dibuatkan video, lalu disimpan ke percakapan beserta log."""
    key = _require_key(req.api_key)
    if not req.message.strip():
        raise HTTPException(status_code=400, detail="Pesan tidak boleh kosong")
    if req.edit_message_id is not None and not (req.conversation_id and req.reply_id):
        raise HTTPException(400, "Percakapan dan balasan diperlukan untuk edit")
    try:
        return await handle_message(
            req.conversation_id, req.message.strip(), key, req.provider, req.base_url, req.model, client,
            req.edit_message_id, req.reply_id,
        )
    except conversations.EditConflict as exc:
        raise HTTPException(409, str(exc)) from exc


@router.post("/validate-key")
async def validate_key(req: ValidateKeyRequest):
    """Uji koneksi ke LLM tanpa membuat percakapan."""
    try:
        raw, provider, model = await ask_llm(
            "Balas dengan kata OK saja.", req.api_key.strip(), req.provider, req.base_url, req.model,
            system="Kamu asisten uji koneksi.",
        )
    except Exception as exc:  # noqa: BLE001 - pesan error ditampilkan di Pengaturan
        return {"ok": False, "error": str(exc)}
    return {"ok": True, "provider": provider, "model": model, "reply": raw[:80]}


@router.get("/conversations")
def list_conversations(client: str = Depends(client_id)):
    return {"conversations": conversations.list_all(client)}


@router.get("/conversations/{conv_id}")
def get_conversation(conv_id: str, client: str = Depends(client_id)):
    conv = conversations.get(conv_id, client)
    if conv is None:
        raise HTTPException(status_code=404, detail="Percakapan tidak ditemukan")
    return conv


@router.delete("/conversations/{conv_id}")
def delete_conversation(conv_id: str, client: str = Depends(client_id)):
    if not conversations.delete(conv_id, client):
        raise HTTPException(status_code=404, detail="Percakapan tidak ditemukan")
    return {"ok": True}


@router.post("/export-video")
async def export_video(req: ExportVideoRequest):
    try:
        return await exporter.export_video(
            req.text,
            hold_frames=req.hold_frames,
            transition_frames=req.transition_frames,
            mode=req.mode,
            prefer_hand=req.prefer_hand,
            frames=req.frames,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@router.post("/compile-video")
async def compile_video(req: CompileVideoRequest):
    """Compile video dari captured frames (3D mesh renders)."""
    try:
        return await exporter.compile_from_frames(
            req.word,
            req.frames,
            req.fps,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@router.get("/sessions")
def list_sessions():
    return {"sessions": session_store.list_sessions()}


@router.post("/sessions")
def save_session(req: SessionSaveRequest):
    if not req.frames:
        raise HTTPException(status_code=400, detail="Tidak ada frame untuk disimpan")
    return session_store.save_session(req.word, req.frames)


@router.get("/sessions/{uid}")
def get_session(uid: str):
    data = session_store.load_session(uid)
    if data is None:
        raise HTTPException(status_code=404, detail="Sesi tidak ditemukan")
    return data
