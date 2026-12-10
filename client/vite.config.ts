import path from 'node:path'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  // The root .env also holds the server's settings; only VITE_ variables reach the browser.
  envDir: path.resolve(import.meta.dirname, '..'),
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      // Ask the user before swapping in a new version, so an update never reloads mid-edit.
      registerType: 'prompt',
      // Our own service worker (sw/sw.ts): the same caching as before, plus evening reminders.
      strategies: 'injectManifest',
      srcDir: 'sw',
      filename: 'sw.ts',
      injectManifest: {
        // /api is deliberately not cached. The query cache and the outbox own the data.
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        // The welcome tour screenshots are large and only seen once; load them when needed.
        globIgnores: ['onboarding/**'],
      },
      manifest: {
        name: 'Timefulness',
        short_name: 'Timefulness',
        description: 'Log where your time goes.',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        background_color: '#ffffff',
        theme_color: '#863bff',
        icons: [
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
    }),
  ],
  resolve: {
    alias: { '@': path.resolve(import.meta.dirname, './src') },
  },
  server: {
    // The Express server runs on :3000 and serves its API under /api.
    // Proxy so the browser sees one origin, like in production.
    proxy: { '/api': 'http://localhost:3000' },
  },
})
