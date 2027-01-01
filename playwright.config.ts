import { defineConfig, devices } from '@playwright/test';

/** Egyszerre két munkakönyvtárban is futhat, más-más kapun. */
const port = Number(process.env.CUTKIT_PORT ?? 4179);

export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  use: {
    baseURL: `http://localhost:${port}`,
    // A narráció tesztjéhez: a böngésző beépített, másodpercenként csipogó próbamikrofonja.
    launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] },
  },
  webServer: { command: `npm run build && npx vite preview --port ${port} --strictPort`, port },
  projects: [
    { name: 'gep', use: { ...devices['Desktop Chrome'] } },
    { name: 'telefon', use: { ...devices['Pixel 7'] } },
  ],
});
