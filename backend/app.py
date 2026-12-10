"""
FastAPI backend BISINDO — entry point.

Jalankan dari root repo:
    py -3.11 -m uvicorn backend.app:app --host 127.0.0.1 --port 8000
"""
from __future__ import annotations

import sys
from pathlib import Path

# Backend dijalankan sebagai paket `backend.app`, tapi modul internal memakai
# import datar (`config`, `services`, ...). Tambahkan folder backend ke sys.path.
BACKEND_DIR = Path(__file__).resolve().parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from fastapi import FastAPI  # noqa: E402
from fastapi.responses import FileResponse  # noqa: E402
from fastapi.staticfiles import StaticFiles  # noqa: E402

from api.admin_routes import router as admin_router  # noqa: E402
from api.routes import router as api_router  # noqa: E402
from api.ws import router as ws_router  # noqa: E402
from config import ASSETS_HAND3D, EXPORTS_DIR, FRONTEND_DIR, SESSIONS_DIR, TEMP_DIR  # noqa: E402

app = FastAPI(title="BISINDO 3D SignLLM API", version="1.0.0")

# Tanpa CORS: frontend memanggil lewat origin yang sama (proxy Vite atau build di :8000),
# jadi situs lain tidak bisa memakai API ini dari browser.

app.include_router(api_router)
app.include_router(admin_router)
app.include_router(ws_router)

# Artefak: sesi rekaman & hasil ekspor.
app.mount("/storage/sessions", StaticFiles(directory=str(SESSIONS_DIR)), name="sessions")
app.mount("/storage/exports", StaticFiles(directory=str(EXPORTS_DIR)), name="exports")
app.mount("/storage/temporary", StaticFiles(directory=str(TEMP_DIR)), name="temporary")

# Model 3D tangan (frontend memuat /assets/hand3d/models/hand.glb).
app.mount("/assets/hand3d", StaticFiles(directory=str(ASSETS_HAND3D)), name="hand3d")

# Frontend hasil build (opsional): npm run build dari root lalu buka :8000/
if (FRONTEND_DIR / "dist").exists():
    # Halaman admin adalah rute frontend (SPA): sajikan index.html, React yang memilih tampilannya.
    @app.get("/admin", include_in_schema=False)
    @app.get("/superadmin", include_in_schema=False)
    def admin_page() -> FileResponse:
        return FileResponse(FRONTEND_DIR / "dist" / "index.html")

    app.mount("/", StaticFiles(directory=str(FRONTEND_DIR / "dist"), html=True), name="web")
