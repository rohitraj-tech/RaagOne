import { defineConfig, devices } from '@playwright/test';
import { resolvePagesPath } from './config/base-path';
import { loadEnv } from 'vite';

const base = resolvePagesPath(
  loadEnv('production', '.', 'RAAGONE_').RAAGONE_BASE_PATH,
  process.env.GITHUB_REPOSITORY,
);
const live = process.env.RAAGONE_LIVE_URL;
const origin = 'http://127.0.0.1:4175';
const url = new URL(live || origin + base);
if (live) {
  const owner = process.env.GITHUB_REPOSITORY?.split('/')[0]?.toLowerCase();
  if (
    url.origin !== 'https://' + owner + '.github.io' ||
    url.pathname.replace(/\/?$/, '/') !== base ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    !process.env.RAAGONE_ASSET_HASHES
  )
    throw new Error(
      'Expected the deployed GitHub Pages project and verified asset hashes.',
    );
}

export default defineConfig({
  testDir: 'tests/pages',
  forbidOnly: Boolean(process.env.CI),
  workers: 1,
  timeout: 60_000,
  use: {
    baseURL: url.origin + base,
    ...devices['Desktop Chrome'],
    ...(process.env.RAAGONE_TEST_BROWSER_CHANNEL && {
      channel: process.env.RAAGONE_TEST_BROWSER_CHANNEL,
    }),
  },
  ...(live
    ? {}
    : {
        webServer: {
          command:
            'npm run preview -- --host 127.0.0.1 --port 4175 --strictPort',
          env: { RAAGONE_BASE_PATH: base, RAAGONE_E2E: '0' },
          url: origin + base,
        },
      }),
});
