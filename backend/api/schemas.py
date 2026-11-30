"""Skema request/response API."""

from __future__ import annotations

from typing import Any, Optional

from pydantic import BaseModel


class PlanRequest(BaseModel):
    text: str
    api_key: Optional[str] = None
    provider: str = "openai"
    base_url: Optional[str] = None
    model: Optional[str] = None


class ExportVideoRequest(BaseModel):
    text: str = "SAYA"
    hold_frames: int = 18
    transition_frames: int = 14
    mode: str = "smooth"
    prefer_hand: str = "Right"
    frames: Optional[list[dict[str, Any]]] = None


class SessionSaveRequest(BaseModel):
    word: str = ""
    frames: list[dict[str, Any]]
