import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  use: { baseURL: 'http://localhost:4179' },
  webServer: { command: 'npm run build && npx vite preview --port 4179 --strictPort', port: 4179 },
  projects: [
    { name: 'gep', use: { ...devices['Desktop Chrome'] } },
    { name: 'telefon', use: { ...devices['Pixel 7'] } },
  ],
});
