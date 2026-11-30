"""Layanan keypoint: bundle A-Z, pembentukan frame, dan interpolasi."""

from __future__ import annotations

from importlib import import_module
from typing import Any, Optional

from config import BUNDLE_PATH, INTERPOLATE_MODULE

_bundle_cache: Optional[dict[str, Any]] = None

_interp = import_module(INTERPOLATE_MODULE)
TWO_HAND_LETTERS: set[str] = _interp.TWO_HAND_LETTERS
load_letter_from_bundle = _interp.load_letter_from_bundle
build_sequence = _interp.build_sequence


def get_bundle() -> dict[str, Any]:
    global _bundle_cache
    if _bundle_cache is None:
        if not BUNDLE_PATH.exists():
            raise FileNotFoundError(f"Keypoint bundle tidak ditemukan: {BUNDLE_PATH}")
        import json

        loaded: dict[str, Any] = json.loads(BUNDLE_PATH.read_text(encoding="utf-8"))
        _bundle_cache = loaded
    return _bundle_cache


def available_letters() -> list[str]:
    return sorted(get_bundle().get("letters", {}).keys())


def build_frames_from_text(
    text: str,
    hold_frames: int = 18,
    transition_frames: int = 14,
    mode: str = "smooth",
    prefer_hand: str = "Right",
) -> tuple[str, list[dict[str, Any]], list[dict[str, Any]]]:
    """
    Ubah teks menjadi urutan frame keypoint siap-render.

    Mengembalikan (kata_bersih, frames, meta_huruf).
    Setiap tangan yang hadir selalu berisi tepat 21 titik.
    """
    bundle = get_bundle()
    letters = [c for c in text.upper() if c.isalpha()]

    letters_data: list[dict[str, Any]] = []
    for letter in letters:
        res = load_letter_from_bundle(bundle, letter, prefer_hand)
        if res is None:
            continue
        letters_data.append(
            {
                "letter": letter,
                "right": res["right"],
                "left": res["left"],
                "source": res["source"],
            }
        )

    if not letters_data:
        return "", [], []

    frames = build_sequence(
        letters_data,
        hold_frames=hold_frames,
        transition_frames=transition_frames,
        mode=mode,
    )

    meta = [
        {
            "letter": h["letter"],
            "has_right": h["right"] is not None,
            "has_left": h["left"] is not None,
            "source": h["source"],
        }
        for h in letters_data
    ]
    clean = "".join(h["letter"] for h in letters_data)
    return clean, frames, meta
