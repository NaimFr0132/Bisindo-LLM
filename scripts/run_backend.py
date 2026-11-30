"""
Jalankan backend BISINDO dari root repo tanpa harus mengingat path uvicorn.

    py -3.11 scripts/run_backend.py            # http://127.0.0.1:8000
    py -3.11 scripts/run_backend.py --reload   # mode pengembangan
"""
import argparse
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--host", default="127.0.0.1")
    p.add_argument("--port", type=int, default=8000)
    p.add_argument("--reload", action="store_true")
    a = p.parse_args()

    import uvicorn

    uvicorn.run(
        "backend.app:app",
        host=a.host,
        port=a.port,
        reload=a.reload,
        reload_dirs=[str(ROOT / "backend")] if a.reload else None,
    )
