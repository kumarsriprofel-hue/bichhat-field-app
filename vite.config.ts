import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import pkg from './package.json' with { type: 'json' };

// BASE must match the GitHub Pages repository name: https://<user>.github.io/bichhat-field-app/
const BASE = process.env.BASE_PATH ?? '/bichhat-field-app/';

export default defineConfig({
  base: BASE,
  // BUILD_ID identifies this exact build; the Android app compares it with the website's to self-update.
  define: { __APP_VERSION__: JSON.stringify(pkg.version), __BUILD_ID__: JSON.stringify(process.env.BUILD_ID ?? `dev-${Date.now()}`) },
  plugins: [
    react(),
    VitePWA({
      // The Android app (APK) ships its files inside the app, so it needs no service worker.
      disable: process.env.APK === '1',
      registerType: 'prompt',
      includeAssets: ['icon.svg', 'data/*.geojson', 'data/*.json'],
      manifest: {
        name: 'Bichhat Field Survey',
        short_name: 'Bichhat Field',
        description: 'Offline field data collection for embankment-failure research, Satkhira',
        theme_color: '#0b5d4b',
        background_color: '#ffffff',
        display: 'standalone',
        orientation: 'portrait',
        start_url: BASE,
        scope: BASE,
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2,geojson,json}'],
        maximumFileSizeToCacheInBytes: 8 * 1024 * 1024,
        cleanupOutdatedCaches: true,
        navigateFallback: 'index.html',
        runtimeCaching: [
          {
            // Base-map tiles: served from cache first (filled by the tile downloader or while browsing)
            urlPattern: /^https:\/\/tile\.openstreetmap\.org\/.*/,
            handler: 'CacheFirst',
            options: {
              cacheName: 'osm-tiles',
              cacheableResponse: { statuses: [0, 200] },
              matchOptions: { ignoreVary: true },
            },
          },
        ],
      },
    }),
  ],
  test: { environment: 'node', include: ['tests/**/*.test.ts'] },
});
