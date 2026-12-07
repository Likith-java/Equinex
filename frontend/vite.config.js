import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    // Fail loudly if 5173 is busy instead of silently moving to 5174+.
    // A silent port change breaks CORS (backend only allows :5173) and
    // breaks the WebSocket stream-ticket endpoint.
    strictPort: true,
    proxy: {
      '/api': {
        // Use 127.0.0.1 explicitly: on Windows with Node 17+, 'localhost'
        // resolves to ::1 (IPv6) which can cause ECONNREFUSED via the proxy.
        target: 'http://127.0.0.1:5000',
        changeOrigin: true,
        ws: true,
      },
    },
  },
})
