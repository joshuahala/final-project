import path from 'node:path'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: { '@': path.resolve(import.meta.dirname, './src') },
  },
  server: {
    // The Express server runs on :3000 and serves its API under /api.
    // Proxy so the browser sees one origin, like in production.
    proxy: { '/api': 'http://localhost:3000' },
  },
})
