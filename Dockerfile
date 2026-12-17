# Satu image untuk semuanya: FastAPI menyajikan frontend hasil build dan memanggil Remotion (Node) untuk render.
# Debian bookworm dipilih karena python3-nya versi 3.11, sama dengan yang dipakai proyek.
FROM node:24-bookworm-slim

# Baris 2-4: pustaka Chrome Headless Shell (Remotion). Baris terakhir: OpenCV/MediaPipe.
RUN apt-get update && apt-get install -y --no-install-recommends \
      python3 python3-pip ca-certificates \
      libnss3 libdbus-1-3 libatk1.0-0 libatk-bridge2.0-0 libgbm1 libasound2 libcups2 \
      libxrandr2 libxkbcommon0 libxfixes3 libxcomposite1 libxdamage1 \
      libpango-1.0-0 libcairo2 \
      libgl1 libegl1 libgles2 libglib2.0-0 \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
RUN chown node:node /app

COPY backend/requirements.txt backend/requirements.txt
RUN pip install --no-cache-dir --break-system-packages -r backend/requirements.txt

USER node

# Renderer memakai modul 3D dari frontend, jadi kedua node_modules dibutuhkan saat jalan.
COPY --chown=node:node frontend/package.json frontend/package-lock.json frontend/
RUN npm --prefix frontend ci
COPY --chown=node:node apps/renderer/package.json apps/renderer/package-lock.json apps/renderer/
RUN npm --prefix apps/renderer ci && cd apps/renderer && npx remotion browser ensure

COPY --chown=node:node . .
RUN npm --prefix frontend run build

EXPOSE 8000
CMD ["python3", "scripts/run_backend.py", "--host", "0.0.0.0"]
