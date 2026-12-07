"""Router REST: health, planner, ekspor video, dan sesi."""

from __future__ import annotations

from fastapi import APIRouter, HTTPException

from api.schemas import CompileVideoRequest, ExportVideoRequest, PlanRequest, SessionSaveRequest
from config import ROOT_JSX
from services import exporter, planner
from services.keypoints import TWO_HAND_LETTERS, available_letters
from sessions import store as session_store

router = APIRouter(prefix="/api")


@router.get("/health")
def health():
    return {
        "status": "ok",
        "letters": available_letters(),
        "two_hand_letters": sorted(TWO_HAND_LETTERS),
        "remotion_ready": ROOT_JSX.exists(),
    }


@router.post("/plan")
async def plan_gesture(req: PlanRequest):
    if not req.text.strip():
        raise HTTPException(status_code=400, detail="Teks tidak boleh kosong")
    return await planner.plan_gesture(
        req.text,
        api_key=req.api_key,
        provider=req.provider,
        base_url=req.base_url,
        model=req.model,
    )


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
