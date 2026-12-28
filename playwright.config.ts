import { defineConfig, devices } from '@playwright/test'

/** Another checkout may already use 5180: `PORT=5190 npm run test:e2e` tests this one. */
const PORT = process.env.PORT ?? '5180'
const ADDRESS = `http://localhost:${PORT}`
const ON_PHONES = /phone\.spec\.ts/
const CHROME = { channel: 'chrome', launchOptions: { args: ['--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'] } }

/**
 * Uses the installed Google Chrome with the real graphics card: the game is unusable on a software renderer.
 * The phones are imitated. Safari and Firefox come with Playwright: npx playwright install webkit firefox
 */
export default defineConfig({
  testDir: 'e2e',
  timeout: 45_000,
  fullyParallel: true,
  // Every worker draws a full forest; more than four at once would measure the machine, not the game.
  workers: 4,
  reporter: [['list']],
  use: { baseURL: ADDRESS, screenshot: 'only-on-failure' },
  projects: [
    { name: 'computer', testIgnore: ON_PHONES, use: { ...CHROME, viewport: { width: 1000, height: 640 } } },
    { name: 'android-chrome', testMatch: ON_PHONES, use: { ...devices['Pixel 7'], ...CHROME } },
    { name: 'iphone-safari', testMatch: ON_PHONES, use: { ...devices['iPhone 15'] } },
    // Playwright cannot imitate a whole phone in Firefox, only its screen and the fingers.
    { name: 'android-firefox', testMatch: ON_PHONES, use: { browserName: 'firefox', viewport: { width: 412, height: 839 }, deviceScaleFactor: 2.625, hasTouch: true } },
  ],
  // It starts a relay for walking together as well, see tools/devRelay.ts. That needs `npm install --prefix server` once.
  webServer: {
    command: `npm run dev -- --port ${PORT}`, url: ADDRESS, reuseExistingServer: true, timeout: 60_000,
    // By default the server is killed at once, and the relay never removes its temporary folder.
    gracefulShutdown: { signal: 'SIGTERM', timeout: 5_000 },
  },
})
