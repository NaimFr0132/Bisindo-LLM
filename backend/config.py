"""
Konfigurasi path & konstanta bersama untuk backend BISINDO.

Struktur repo yang diasumsikan:

    BISINDO/
      frontend/           frontend React + Three.js
      backend/            FastAPI
      apps/renderer/      Remotion renderer
      engines/signllm/    pipeline keypoint MediaPipe
      assets/hand3d/      model GLB + sumber Blender
      storage/            sessions, exports, temporary
"""
from __future__ import annotations

import os
import sys
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent
BASE_DIR = BACKEND_DIR.parent

APPS_DIR = BASE_DIR / "apps"
FRONTEND_DIR = BASE_DIR / "frontend"
WEB_DIR = FRONTEND_DIR
RENDERER_DIR = APPS_DIR / "renderer"
RENDERER_PUBLIC = RENDERER_DIR / "public"
ROOT_JSX = RENDERER_DIR / "src" / "Root.jsx"

SIGNLLM_DIR = BASE_DIR / "engines" / "signllm"
SIGNLLM_SCRIPTS = SIGNLLM_DIR / "scripts"
BUNDLE_PATH = SIGNLLM_DIR / "bisindo_keypoints_all.json"

ASSETS_HAND3D = BASE_DIR / "assets" / "hand3d"
HAND_MODEL_DIR = ASSETS_HAND3D / "models"

STORAGE_DIR = BASE_DIR / "storage"
SESSIONS_DIR = STORAGE_DIR / "sessions"
EXPORTS_DIR = STORAGE_DIR / "exports"
TEMP_DIR = STORAGE_DIR / "temporary"
CONVERSATIONS_DIR = STORAGE_DIR / "conversations"
MEMORY_DIR = STORAGE_DIR / "memory"
# Varian huruf hasil belajar dari dataset foto. Tetap ada walau API key / LLM diganti.
MEMORY_PATH = MEMORY_DIR / "learned_variants.json"

# Dataset foto BISINDO ({train,val}/{A..Z}/*.jpg) untuk belajar varian baru.
PHOTO_DATASET_DIR = RENDERER_PUBLIC / "bisindo" / "images"

for _d in (SESSIONS_DIR, EXPORTS_DIR, TEMP_DIR, CONVERSATIONS_DIR, MEMORY_DIR):
    _d.mkdir(parents=True, exist_ok=True)

# Modul interpolasi tinggal di engines/signllm/scripts dengan nama berawalan angka,
# jadi harus diimpor lewat import_module setelah folder dimasukkan ke sys.path.
if str(SIGNLLM_SCRIPTS) not in sys.path:
    sys.path.insert(0, str(SIGNLLM_SCRIPTS))

INTERPOLATE_MODULE = "02_interpolate_hand_sequence"
LEARN_MODULE = "learn_letters"

# AI lokal default (Ollama) untuk pengguna tanpa API key. Diubah lewat env tanpa menyentuh kode.
LOCAL_LLM_URL = os.environ.get("ISYARA_LOCAL_URL", "http://127.0.0.1:11434")
LOCAL_LLM_MODEL = os.environ.get("ISYARA_LOCAL_MODEL", "qwen3.5:4b")
LOCAL_NUM_CTX = 8192  # GPU 6 GB; Ollama memotong diam-diam di atas num_ctx
API_CONTEXT_TOKENS = 100_000  # anggaran konteks penyedia API
MAX_SESSIONS = 20  # percakapan per client (browser)

# Admin & peninjau (tahap 3). Folder dibuat services.admin saat pertama menulis.
ADMIN_DIR = STORAGE_DIR / "admin"
ADMIN_SESSION_HOURS = 12
MIN_PASSWORD = 10
# Mode publik (default) mengabaikan base_url kiriman pengguna supaya server tidak jadi proxy (SSRF).
RESEARCH_MODE = os.environ.get("ISYARA_RESEARCH_MODE") == "1"
