import { defineConfig, devices } from '@playwright/test';
import { projectPath as basePath } from './config/base-path';

const origin = 'http://127.0.0.1:4173';
const chromiumChannel = process.env.RAAGONE_TEST_BROWSER_CHANNEL;

export default defineConfig({
  testDir: 'tests/e2e',
  forbidOnly: Boolean(process.env.CI),
  use: {
    baseURL: origin + basePath,
    trace: 'retain-on-failure',
    ...(chromiumChannel ? { channel: chromiumChannel } : {}),
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'mobile', use: { ...devices['Pixel 7'] } },
  ],
  webServer: {
    command:
      'npm run build && npm run preview -- --host 127.0.0.1 --port 4173 --strictPort',
    env: { RAAGONE_BASE_PATH: basePath, RAAGONE_E2E: '1' },
    url: origin + basePath,
  },
});
