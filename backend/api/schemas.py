"""Skema request/response API."""

from __future__ import annotations

from typing import Any, Optional

from pydantic import BaseModel, Field, field_validator
from pydantic_core import PydanticCustomError

from services.plan import MAX_MESSAGE_WORDS


class PlanRequest(BaseModel):
    text: str
    api_key: Optional[str] = None
    provider: str = "auto"
    base_url: Optional[str] = None
    model: Optional[str] = None


class ChatRequest(BaseModel):
    """Satu pesan chat. conversation_id kosong = percakapan baru."""
    edit_message_id: Optional[str] = None
    reply_id: Optional[str] = None
    message: str = Field(min_length=1, max_length=2000)
    conversation_id: Optional[str] = None
    api_key: Optional[str] = None
    provider: str = "auto"
    base_url: Optional[str] = None
    model: Optional[str] = None

    @field_validator("message")
    @classmethod
    def _word_limit(cls, value: str) -> str:
        count = len(value.split())
        if count > MAX_MESSAGE_WORDS:
            # PydanticCustomError, bukan ValueError: pesannya tampil di chat tanpa awalan "Value error,".
            raise PydanticCustomError("word_limit", f"Pesan maksimal {MAX_MESSAGE_WORDS} kata, sekarang {count} kata")
        return value


class ValidateKeyRequest(BaseModel):
    """Request untuk validasi API key LLM."""
    api_key: str = Field(min_length=1)
    provider: Optional[str] = "auto"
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


class CompileVideoRequest(BaseModel):
    """Request untuk compile video dari captured frames (base64 PNG)."""
    word: str = "SAYA"
    frames: list[str]  # List of base64 data URLs
    fps: int = 30
