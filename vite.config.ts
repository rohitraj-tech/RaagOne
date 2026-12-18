import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import { resolveBasePath } from './config/base-path';

export default defineConfig(({ command, mode }) => {
  const env = loadEnv(mode, process.cwd(), 'PULSELITE_');
  const base = resolveBasePath(
    env.PULSELITE_BASE_PATH,
    command === 'build' ? process.env.GITHUB_REPOSITORY : undefined,
  );

  return {
    base,
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'prompt',
        injectRegister: false,
        scope: base,
        manifest: {
          id: base,
          name: 'PulseLite',
          short_name: 'PulseLite',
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
          globPatterns: ['**/*.{html,js,css,png,webp,webmanifest}'],
          navigateFallback: 'index.html',
        },
      }),
    ],
  };
});
