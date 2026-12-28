import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

/**
 * When `server.hmr` is false, vite-plugin-pwa's default dev script calls
 * `import.meta.hot.send(...)` which rejects with "send was called before connect" in Vite 6.
 * Replace that HMR-dependent script in serve mode with direct SW registration.
 */
function pwaNoHmrFix(): Plugin {
  return {
    name: 'pwa-no-hmr-fix',
    apply: 'serve',
    enforce: 'post',
    transformIndexHtml: {
      order: 'post',
      handler(html) {
        return html.replace(
          /<script id="vite-plugin-pwa:register-dev-sw"[\s\S]*?<\/script>/,
          `<script id="vite-plugin-pwa:register-dev-sw">if ('serviceWorker' in navigator) { window.addEventListener('load', function () { navigator.serviceWorker.register('/dev-sw.js?dev-sw', { scope: '/', type: 'classic' }).catch(function () {}); }); }</script>`,
        );
      },
    },
  };
}

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: [
        'icon.svg',
        'apple-touch-icon.png',
        'pwa-192x192.png',
        'pwa-512x512.png',
        'pwa-maskable-512x512.png',
        'assets/aistudio/f851ea88-16f2-4261-a137-6a14b92eb98f_c9018e40.jpg',
        'assets/aistudio/073884ef-dd28-41d1-a7b8-33accbc478b2_cca78433.jpg',
      ],
      manifest: {
        id: '/',
        name: 'EgliseCollecte',
        short_name: 'EglCollecte',
        description: "Gestion sécurisée des engagements financiers de l'église, en ligne et hors ligne.",
        theme_color: '#0a1418',
        background_color: '#0a1418',
        display: 'standalone',
        orientation: 'portrait-primary',
        start_url: '/',
        scope: '/',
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
        globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2}'],
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
        runtimeCaching: [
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
        suppressWarnings: true,
      },
    }),
    pwaNoHmrFix(),
  ],
  server: {
    host: '0.0.0.0',
    port: 3000,
    allowedHosts: true,
    hmr: false,
  },
});
