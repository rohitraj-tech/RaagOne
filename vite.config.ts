import tailwindcss from '@tailwindcss/vite';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import { resolveBasePath, resolvePagesPath } from './config/base-path';
import { version } from './package.json';

export default defineConfig(({ command, mode, isPreview }) => {
  const env = loadEnv(mode, process.cwd(), 'RAAGONE_');
  const base =
    command === 'build' || isPreview
      ? resolvePagesPath(env.RAAGONE_BASE_PATH, process.env.GITHUB_REPOSITORY)
      : resolveBasePath(env.RAAGONE_BASE_PATH, undefined);
  // Only Playwright's local audio fixture needs cross-port HTTP in a build.
  const testing = process.env.RAAGONE_E2E === '1';
  const outDir = testing ? 'dist-e2e' : 'dist';
  const mediaHosts = testing ? 'https: http://127.0.0.1:*' : 'https:';
  const policy = [
    "default-src 'self'",
    "script-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    'frame-src https://www.youtube-nocookie.com/embed/',
    "worker-src 'self'",
    `connect-src 'self' ${mediaHosts}`,
    `media-src 'self' blob: ${mediaHosts}`,
  ].join('; ');

  return {
    base,
    build: { outDir },
    plugins: [
      {
        name: 'raagone-production-csp',
        apply: 'build',
        async generateBundle() {
          for (const name of ['LICENSE', 'THIRD_PARTY_NOTICES.txt']) {
            this.emitFile({
              type: 'asset',
              fileName: name === 'LICENSE' ? 'LICENSE.txt' : name,
              source: await readFile(name),
            });
          }
        },
        transformIndexHtml: () => [
          {
            tag: 'meta',
            attrs: { name: 'application-version', content: version },
          },
          {
            tag: 'meta',
            attrs: { 'http-equiv': 'Content-Security-Policy', content: policy },
            injectTo: 'head-prepend',
          },
        ],
      },
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'prompt',
        includeManifestIcons: false,
        injectRegister: false,
        scope: base,
        manifest: {
          id: base,
          name: 'RaagOne',
          short_name: 'RaagOne',
          description: 'Play local and authorized audio online or offline.',
          start_url: base,
          scope: base,
          display: 'standalone',
          theme_color: '#0b101c',
          background_color: '#0b101c',
          icons: [
            { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
            { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          ],
        },
        workbox: {
          cleanupOutdatedCaches: true,
          clientsClaim: true,
          globPatterns: [
            'index.html',
            'manifest.webmanifest',
            'icon-{192,512}.png',
            'assets/*.{js,css,webp}',
          ],
          // Workbox revisions invalidate old keys. Integrity checks also reject
          // unexpected bytes when the worker fetches a new shell for installation.
          manifestTransforms: [
            async (entries) => ({
              manifest: await Promise.all(
                entries.map(async (entry) => {
                  const bytes = await readFile(join(outDir, entry.url));
                  const digest = createHash('sha384')
                    .update(bytes)
                    .digest('base64');
                  return { ...entry, integrity: `sha384-${digest}` };
                }),
              ),
              warnings: [],
            }),
          ],
          navigateFallback: 'index.html',
        },
      }),
    ],
  };
});
