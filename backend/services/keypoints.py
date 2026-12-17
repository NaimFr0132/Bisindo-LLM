"""Layanan keypoint: bundle A-Z (+ varian hasil belajar), pembentukan frame, dan interpolasi."""

from __future__ import annotations

import json
from importlib import import_module
from typing import Any, Optional

from config import BUNDLE_PATH, INTERPOLATE_MODULE, LEARN_MODULE, MEMORY_PATH

FPS = 30

_bundle_cache: Optional[dict[str, Any]] = None
_merged_cache: tuple[float, dict[str, Any]] | None = None

_interp = import_module(INTERPOLATE_MODULE)
TWO_HAND_LETTERS: set[str] = _interp.TWO_HAND_LETTERS
load_letter_from_bundle = _interp.load_letter_from_bundle
build_sequence = _interp.build_sequence
hand_score = _interp.hand_score
apply_memory = import_module(LEARN_MODULE).apply_memory


def load_memory() -> dict[str, Any]:
    """Memori belajar di disk: varian per huruf + catatan eksperimen. Tidak terikat API key."""
    if not MEMORY_PATH.exists():
        return {"letters": {}, "experiments": []}
    return json.loads(MEMORY_PATH.read_text(encoding="utf-8"))


def get_bundle() -> dict[str, Any]:
    """Bundle dataset ditambah varian hasil belajar. Varian yang ditolak pengguna dikeluarkan sebelum pemilihan."""
    global _bundle_cache, _merged_cache
    if _bundle_cache is None:
        if not BUNDLE_PATH.exists():
            raise FileNotFoundError(f"Keypoint bundle tidak ditemukan: {BUNDLE_PATH}")
        _bundle_cache = json.loads(BUNDLE_PATH.read_text(encoding="utf-8"))
        # Simpan acuan tetap walau instalasi baru tidak punya memori belajar.
        photos = json.loads(BUNDLE_PATH.with_name("photo_landmarks.json").read_text(encoding="utf-8"))
        for letter, entry in _bundle_cache["letters"].items():
            entry["reference"] = _REFERENCE.get(letter)
            if letter in photos:
                entry["variants"].insert(0, photos[letter])

    mtime = MEMORY_PATH.stat().st_mtime if MEMORY_PATH.exists() else 0.0
    if _merged_cache is None or _merged_cache[0] != mtime:
        _merged_cache = (mtime, apply_memory(_bundle_cache, load_memory()))
    return _merged_cache[1]


def available_letters() -> list[str]:
    return sorted(get_bundle().get("letters", {}).keys())


# Pose yang divalidasi terhadap foto, termasuk tangan samping dan punggung tangan.
# Skor arah telapak bukan ukuran kebenaran isyarat.
_REFERENCE = {
    "A": "0.npy", "B": "0.npy", "C": "learned:augmented_image_12.jpg",
    "D": "5.npy", "E": "original:E_Polos Gelap_Samsung_A53 5G.jpg", "F": "6.npy",
    "G": "7.npy", "H": "original:H_Background Bebas_Oppo_A95.jpg", "I": "0.npy", "J": "0.npy",
    "K": "learned:wall white (1).jpg", "L": "7.npy", "M": "learned:augmented_image_100.jpg",
    "N": "6.npy", "O": "2.npy", "P": "5.npy", "Q": "1.npy",
    "R": "5.npy", "S": "learned:augmented_image_0.jpg", "T": "learned:augmented_image_0.jpg",
    "U": "4.npy", "V": "4.npy", "W": "4.npy", "X": "4.npy", "Y": "original:Y_baju_Iph_Iph15.jpg", "Z": "0.npy",
}


def _build(
    specs: list[tuple[str, Optional[int]]],
    transition_frames: int,
    mode: str,
    prefer_hand: str,
    default_hold: int = 18,
) -> tuple[str, list[dict[str, Any]], list[dict[str, Any]]]:
    """specs = [(huruf, hold_frames atau None)]. Mengembalikan (kata_bersih, frames, meta_huruf)."""
    bundle = get_bundle()
    letters_data: list[dict[str, Any]] = []
    for letter, hold in specs:
        res = load_letter_from_bundle(bundle, letter, prefer_hand)
        if res is None:
            continue
        hands = [(h, side) for h, side in ((res["right"], "Right"), (res["left"], "Left")) if h is not None]
        letters_data.append(
            {
                "letter": letter,
                "right": res["right"],
                "left": res["left"],
                "source": res["source"],
                "hold_frames": hold if hold is not None else default_hold,
                "facing_score": sum(hand_score(h, side) for h, side in hands) / len(hands),
            }
        )

    if not letters_data:
        return "", [], []

    frames = build_sequence(
        letters_data,
        hold_frames=default_hold,
        transition_frames=transition_frames,
        mode=mode,
        photo_poses=True,
    )
    meta = [
        {
            "letter": h["letter"],
            "has_right": h["right"] is not None,
            "has_left": h["left"] is not None,
            "source": h["source"],
            "reference": h["source"] == _REFERENCE.get(h["letter"]),
            "hold_frames": h["hold_frames"],
            "facing_score": h["facing_score"],
        }
        for h in letters_data
    ]
    return "".join(h["letter"] for h in letters_data), frames, meta


def build_frames_from_text(
    text: str,
    hold_frames: int = 18,
    transition_frames: int = 14,
    mode: str = "smooth",
    prefer_hand: str = "Right",
) -> tuple[str, list[dict[str, Any]], list[dict[str, Any]]]:
    """Ubah teks menjadi urutan frame keypoint siap-render (durasi sama untuk semua huruf)."""
    specs = [(c, None) for c in text.upper() if c.isalpha()]
    return _build(specs, transition_frames, mode, prefer_hand, default_hold=hold_frames)


def ms_to_frames(ms: int) -> int:
    return max(1, round(ms * FPS / 1000))


def build_frames_from_plan(plan: dict[str, Any]) -> tuple[str, list[dict[str, Any]], list[dict[str, Any]]]:
    """
    Frame dari rencana LLM yang sudah divalidasi (lihat services.plan).
    Jeda antarkata = tangan menahan huruf terakhir kata itu selama pause_ms milik kata itu.
    """
    specs: list[tuple[str, Optional[int]]] = []
    for word in plan["words"]:
        for li, item in enumerate(word["letters"]):
            hold = ms_to_frames(item["hold_ms"])
            if li == len(word["letters"]) - 1:
                hold += round(word["pause_ms"] * FPS / 1000)
            specs.append((item["letter"], hold))
    return _build(specs, ms_to_frames(plan["transition_ms"]), "smooth", "Right")
