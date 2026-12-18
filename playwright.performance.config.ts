import { defineConfig } from '@playwright/test';
import preview from './playwright.config';

export default defineConfig({
  ...preview,
  testDir: 'tests/performance',
  workers: 1,
  timeout: 180_000,
  use: { ...preview.use, trace: 'off' },
});
