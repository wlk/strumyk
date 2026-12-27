import { defineConfig } from 'vitest/config'

export default defineConfig(({ command }) => ({
  // Relative addresses: the build works in any folder of a host, such as /strumyk/ on GitHub Pages.
  base: './',
  // Shown in the game as its version. A development server has no build time.
  define: { __BUILD_TIME__: JSON.stringify(command === 'build' ? new Date().toISOString() : '') },
  server: { port: 5180, strictPort: true },
  preview: { port: 5181, strictPort: true },
  // Most of the bundle is the physics engine, which is needed from the first frame.
  // Only the newest Chrome and Firefox are supported.
  build: { target: 'esnext', chunkSizeWarningLimit: 5500 },
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    // Some tests simulate minutes of flowing water; coverage makes them several times slower.
    testTimeout: 40_000,
    coverage: {
      provider: 'v8',
      // Rendering, audio and UI need a real browser: the Playwright suite covers them.
      include: ['src/core/**', 'src/config/**', 'src/world/**', 'src/sim/**', 'src/physics/**', 'src/player/**', 'src/audio/score.ts', 'src/audio/grains.ts', 'src/audio/birdsong.ts', 'src/audio/concert.ts', 'src/game/gear.ts', 'src/game/simulation.ts', 'src/game/companions.ts', 'src/game/companionPosture.ts', 'src/game/nameTags.ts', 'src/game/ownPosture.ts', 'src/game/walkerPose.ts', 'src/game/rooms.ts', 'src/game/shared/**', 'src/game/flyover/**', 'src/net/**', 'src/game/savedWalk.ts', 'src/game/walkShelf.ts'],
      exclude: ['src/player/input.ts'],
      thresholds: { lines: 80, functions: 80, branches: 75, statements: 80 },
    },
  },
}))
