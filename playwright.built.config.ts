import { defineConfig } from '@playwright/test'

/** `vite preview` serves dist/ on 5181. If something else uses that port: `PORT=5191 npm run test:built`. */
const PORT = process.env.PORT ?? '5181'
const ADDRESS = `http://localhost:${PORT}`
/** The runners of CI have no graphics card: every browser draws with the processor there, a few pictures a second. */
const ON_RUNNER = Boolean(process.env.CI)

/**
 * Starts the game as it is published, built and served from dist/, once in each engine: `npm run test:built`.
 * This only shows that the build starts. What the player can do is tested by playwright.config.ts, which needs a
 * graphics card. WebKit is the engine of Safari and comes with Playwright, like Firefox: npx playwright install webkit firefox
 */
export default defineConfig({
  testDir: 'e2e',
  testMatch: /\.smoke\.ts$/,
  // Starting means growing the forest and, on a runner, drawing it with the processor.
  timeout: 480_000,
  // Drawing with the processor takes every core, so the engines start one after the other.
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: ADDRESS,
    viewport: { width: 1000, height: 640 },
    screenshot: 'only-on-failure',
    // Without a window Firefox finds no way to draw on a runner, and Chrome only one that takes seconds for a picture.
    // CI gives them a screen that nobody sees: xvfb-run.
    headless: !ON_RUNNER,
  },
  projects: [
    // The same Chrome as in playwright.config.ts. Without a graphics card it would refuse to draw unless told to ignore that.
    { name: 'chrome', use: { channel: 'chrome', launchOptions: { args: ['--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'] } } },
    { name: 'firefox', use: { browserName: 'firefox' } },
    { name: 'webkit', use: { browserName: 'webkit' } },
  ],
  // Never an old build: a server that already runs on the port is an error here, not a shortcut.
  webServer: { command: `npm run build && npm run preview -- --port ${PORT}`, url: ADDRESS, reuseExistingServer: false, timeout: 120_000 },
})
