import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: [
          'apple-touch-icon.png',
          'icon.svg',
          'pwa-192x192.png',
          'pwa-512x512.png',
          'pwa-maskable-512x512.png',
        ],
        manifest: {
          id: '/',
          name: 'LGS Deneme Analiz & Öğrenci Arşivi',
          short_name: 'LGS Analiz',
          description:
            'Toplu LGS deneme sonuçlarını PDF ve Excel dosyalarından okuyarak her öğrenci için satır satır deneme arşivi, renkli karşılaştırma grafikleri ve kazanım eksikleri analizi sunan uygulama.',
          theme_color: '#1D4ED8',
          background_color: '#F8FAFC',
          display: 'standalone',
          start_url: '/',
          scope: '/',
          lang: 'tr',
          icons: [
            {
              src: '/pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2}', '**/eng.traineddata.gz'],
          maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
          // Use the latest static shell online, and the precached shell offline.
          // Do not route or cache any Firebase requests.
          directoryIndex: '__network_navigation__',
          navigateFallbackDenylist: [/./],
          runtimeCaching: [
            // Cache the Turkish dictionary only after someone starts OCR.
            {
              urlPattern: ({ sameOrigin, url }) =>
                sameOrigin && /^\/assets\/ocr\/[^/]+\/tur\.traineddata\.gz$/.test(url.pathname),
              handler: 'CacheFirst',
              options: {
                cacheName: 'deneme-turkish-ocr',
                expiration: { maxEntries: 2, maxAgeSeconds: 60 * 60 * 24 * 180 },
                cacheableResponse: { statuses: [200] },
              },
            },
            {
              urlPattern: ({ request, sameOrigin, url }) =>
                request.mode === 'navigate' && sameOrigin && url.pathname === '/',
              handler: 'NetworkOnly',
              options: {
                fetchOptions: { cache: 'no-store' },
                precacheFallback: { fallbackURL: 'index.html' },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'google-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'gstatic-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
          ],
        },
        devOptions: {
          enabled: true,
          type: 'module',
        },
      }),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, { recursive: true, force: true });
          }
        },
      },
    ],
    build: {
      rolldownOptions: {
        output: {
          assetFileNames: asset => asset.names.some(name => /^(eng|tur)\.traineddata\.gz$/.test(name))
            ? 'assets/ocr/[hash]/[name][extname]'
            : 'assets/[name]-[hash][extname]',
        },
      },
    },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
