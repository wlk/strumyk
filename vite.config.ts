import { defineConfig } from 'vitest/config'
import { devRelay } from './tools/devRelay.ts'

export default defineConfig(async ({ command, mode }) => ({
  // Relative addresses: the build works in any folder of a host, such as /strumyk/ on GitHub Pages.
  base: './',
  // Shown in the game as its version. A development server has no build time.
  define: { __BUILD_TIME__: JSON.stringify(command === 'build' ? new Date().toISOString() : '') },
  // `npm run dev` has rooms to walk in together, without starting anything else.
  plugins: [devRelay()],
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
    // Only the tests have Vitest loaded already. The game would start later for it.
    ...(mode === 'test' && { sequence: { sequencer: (await import('./tools/evenParts.ts')).EvenParts } }),
    coverage: {
      provider: 'v8' as const,
      // Rendering and UI need a real browser: the Playwright suite covers them. What plays sound is tested with tests/fakeAudio.ts.
      include: [
        'src/audio/**',
        'src/config/**',
        'src/core/**',
        'src/game/*.ts',
        'src/game/flyover/**',
        'src/game/lookout/**',
        'src/game/shared/**',
        'src/game/shell/album.ts',
        'src/game/shell/choices.ts',
        'src/game/shell/commands.ts',
        'src/game/shell/introduction.ts',
        'src/game/shell/loop.ts',
        'src/game/shell/situation.ts',
        'src/game/shell/soundscape.ts',
        'src/game/shell/turnToSeat.ts',
        'src/game/shell/warmUp.ts',
        'src/game/systems/**',
        'src/net/**',
        'src/physics/**',
        'src/player/**',
        'src/sim/**',
        'src/world/**',
      ],
      // They listen to the page or start its sound, and the browser tests press the keys.
      exclude: [
        'src/audio/audio.ts',
        'src/game/game.ts',
        'src/game/testApi.ts',
        'src/game/walkKeeper.ts',
        'src/player/input.ts',
      ],
      thresholds: { lines: 80, functions: 80, branches: 75, statements: 80 },
    },
  },
}))
