import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Backend FastAPI di :8000. Dev server meneruskan API, WebSocket, model 3D,
// dan artefak (sesi/ekspor) ke sana supaya frontend cukup satu origin.
const BACKEND = 'http://127.0.0.1:8000';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': { target: BACKEND, changeOrigin: true },
      '/assets': { target: BACKEND, changeOrigin: true },
      '/storage': { target: BACKEND, changeOrigin: true },
      '/ws': { target: BACKEND.replace('http', 'ws'), ws: true },
    },
  },
});
