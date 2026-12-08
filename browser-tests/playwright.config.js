import { defineConfig, devices } from '@playwright/test';
import { operator } from '../test-fixtures/config.js';

export default defineConfig({
  testDir: '.',
  workers: 1,
  use: {
    headless: true,
    httpCredentials: operator,
    locale: 'id-ID',
    timezoneId: 'America/Los_Angeles',
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'ponsel', use: { ...devices['Pixel 7'] } },
  ],
});
