import { defineConfig } from '@playwright/test'

/** Uses the installed Google Chrome with the real graphics card: the game is unusable on a software renderer. */
export default defineConfig({
  testDir: 'e2e',
  timeout: 45_000,
  fullyParallel: true,
  // Every worker draws a full forest; more than four at once would measure the machine, not the game.
  workers: 4,
  reporter: [['list']],
  use: {
    baseURL: 'http://localhost:5180',
    channel: 'chrome',
    viewport: { width: 1000, height: 640 },
    screenshot: 'only-on-failure',
    launchOptions: { args: ['--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'] },
  },
  webServer: { command: 'npm run dev', url: 'http://localhost:5180', reuseExistingServer: true, timeout: 30_000 },
})
