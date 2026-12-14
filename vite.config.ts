import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  // onnxruntime-web ships two builds: one that inlines its wasm (bundle) and one
  // that loads it at runtime by URL (extern). We vendor the wasm into public/ort
  // and pin the URL in the app, so the extern build is the one to resolve —
  // otherwise Vite bundles a second 28 MB copy.
  resolve: {
    conditions: ['onnxruntime-web-use-extern-wasm', 'import', 'module', 'browser', 'default'],
  },
  // The ort wasm is large and must stay a real file, not be inlined as base64.
  build: {
    assetsInlineLimit: 0,
  },
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: 'auto',
      includeAssets: ['icon-192.png', 'icon-512.png'],
      manifest: {
        name: 'TheOneScan',
        short_name: 'TheOneScan',
        description: 'Pemindai dokumen: kamera, potong, filter, ekspor PDF/JPEG/PNG.',
        lang: 'id',
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#ffffff',
        theme_color: '#ffffff',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,ico,webmanifest}'],
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
        // Model + ort runtime are fetched on first use, not precached: precaching
        // 46 MB would make the first visit unusable on a phone.
        globIgnores: ['models/**', 'ort/**'],
      },
    }),
  ],
})