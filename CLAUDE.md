# Strumyk

A first-person walk along a small forest stream, in the browser. TypeScript, three.js, Rapier, Vite. No framework, no
backend, no saved games. Every merge to `main` publishes the game to <https://wlk.github.io/strumyk/>.

- [README.md](README.md): what the player can do, controls, settings, URL parameters, troubleshooting.
- [docs/PLAN.md](docs/PLAN.md): design rules and the risks that shaped them. Read it before you change water, physics,
  climbing or level of detail: most odd-looking code there answers a risk in that table.

## The game in short

- **Mood:** calm and realistic, modelled on photos of two real places, a ravine (location 1) and a floodplain
  (location 2). There are no goals, scores, enemies or tutorials. The default look is late autumn in mist, as in the
  photos.
- **The water is simulated, not animated.** Whatever lies in the stream holds it back; digging and heaping change its
  way. New things in the world must take part in this, not only look right.
- **Everything works from the keyboard alone.** The mouse only makes looking around easier.
- **The forest is the same on every load.** Only the place of the shovel changes. Reloading resets what the player did.
- **All sound is generated** while playing. There are no audio files.
- **Supported:** the newest Chrome and Firefox on a computer with a real graphics card. No fallbacks for older ones.

## Commands

```sh
npm run dev             # http://localhost:5180
npm run typecheck
npm test                # Vitest: unit tests and headless simulation, no browser
npx vitest run tests/water.test.ts
npm run test:coverage   # what CI runs; fails below the limits in vite.config.ts
npm run test:e2e        # Playwright in the installed Chrome, needs a graphics card, not part of CI
npx playwright test e2e/digging.spec.ts
npm run build           # type check and dist/
```

There is no linter or formatter. `npm run build` and `npm run test:coverage` are the checks that must pass. If water
tests run into the time limit on a busy computer, use the limit of CI: `npm run test:coverage -- --testTimeout=180000`.

**Several checkouts:** port 5180 is fixed, and the browser tests reuse whatever already runs there. With git worktrees
they can silently test the code of another checkout. Check with `lsof -nP -iTCP:5180 -sTCP:LISTEN` first, and do not
stop a server that you did not start.

## Architecture

All paths from here on are inside `src/` unless they start with another folder of the repository.

```
config, core, world, sim, physics, player   no DOM, no renderer; run in Vitest
        ↓
game/simulation.ts   the whole game without picture or sound: step(intent, pitch) in, events out
        ↓
game/game.ts         main loop; connects the simulation with render/, audio/ and ui/
```

- **Layers.** The first six folders must not import from `game`, `render`, `audio` or `ui`. The one exception is
  `player/input.ts`, which listens to the browser.
- **Fixed steps.** `Simulation.step` always advances 1/60 s (`STEP`). The picture is interpolated between two steps.
  Never put a frame's duration into the simulation.
- **Events.** The simulation reports what happened as `GameEvent`s. `GameView.handle` and `Game.hear` turn them into
  particles, sound and messages. `render/` reads the simulation and never changes it.
- **One ground.** `terrainHeight(x, z)` is the original ground, `Ground` adds what was dug or heaped up. Water,
  colliders and picture all follow `Ground.onChange`. Never compute a ground height anywhere else.
- **One place per thing.** `Gear` owns hands, backpack and shovel. A thing is in the world, in the hand or in the
  backpack, never in two of them. Soil is conserved.
- **Axes and units.** +x runs downstream, y is up, z is across; metres, seconds, kilograms, radians. Yaw 0 looks toward
  −z. Place things by distance from the stream with `zAt(x, distance)` and `streamDistance(x, z)`, not with a raw z.
- **Season and weather** become numbers in `config/environment.ts` (`EnvironmentState`), which move smoothly to their
  new values. Simulation and picture read those numbers instead of asking which season it is. Only music and birds
  choose by name.

## Code style

- Follow the file you are in: no semicolons (except in GLSL), single quotes, two spaces, `readonly` wherever possible,
  arrow functions for helpers, named exports only.
- **Immutable by default:** settings, layout, environment and backpack are replaced, never edited. **Exception:** water,
  ground, physics and instance buffers are updated in place, because they change 60 times a second. Keep that inside
  the module that owns the buffer.
- **No unexplained numbers.** Tuning values are named constants at the top of the file, related ones grouped in an
  `as const` object, with the unit in the comment.
- **Comments say why**, in one or two plain sentences: the reason, the unit, what went wrong before. Not what the next
  line does.
- **Randomness is seeded** with `createRandom`. `Math.random` is allowed only for sound and the place of the shovel.
  `createLayout` uses one random sequence for everything, so one more call in the middle moves everything placed after
  it. Give new kinds of things their own seed, or add them at the end.
- **Let the compiler find the gaps.** Tables are typed as `Record<ItemKind, …>`, `Record<Notice, …>` and so on. Add the
  new name to the union type and fix what no longer compiles.
- Build page elements with `el()` from `ui/dom.ts`, never with markup strings.
- Texts for the player are short, plain English. Keys are written in square brackets: `[E] Pick up the rock`.

## Rendering and speed

- The goal is more than 60 frames per second at 3840 × 2160 with quality *high*. Measure before and after any change to
  shaders, geometry or the simulation step: `__strumyk.state()` has `fps`, `draw` (calls and triangles) and `gpu` (the
  name of the graphics card).
- Avoid creating objects in code that runs per cell, per instance or per frame. Reuse buffers and scratch vectors.
- Extend three.js materials with `patchMaterial` from `render/shaderKit.ts`. Its `key` identifies the compiled program:
  two materials with different shader code need different keys, or one gets the shader of the other.
- Values that many shaders need belong in `shared` in the same file.
- Tone mapping happens once, in the final pass (`render/post.ts`). Everything before it is linear.
- Whatever creates GPU resources must free them in `dispose()`: changing the quality rebuilds the whole view.
- Look at all five seasons, and at *low* and *high* quality, before you call a visual change finished.

## Tests

- Write the failing test first. Behaviour belongs in `tests/` if it can be shown without a browser, which is true for
  nearly everything outside `render/`, `audio/` and `ui/`.
- Test what the player would notice ("rocks across the ravine raise the water"), not private details.
- Anything that uses Rapier needs `beforeAll(loadRapier)`. `streamScene()` in `tests/streamScene.ts` sets up a stretch
  of the real stream with water and physics.
- Tests with flowing water simulate minutes and are slow. Use the shortest stretch and time that prove the point.
- Browser tests use the `game` fixture from `e2e/game.ts`; any console error fails them. Press real keys for what is
  being tested, and use `window.__strumyk` (`game/testApi.ts`) only to set up the scene and read the state. Let time
  pass with `game.advance(seconds)` rather than by waiting. Find elements by `data-testid`.
- `__strumyk` exists on the development server, and in a build with `?test=1`. For pictures of one look, use the
  address: `?season=winter&weather=snow&quality=high`.
- On a busy computer browser tests can fail for lack of time. Run the test alone, and compare with `main`, before you
  blame or change the code.

## What belongs together

| Change | Also update |
| --- | --- |
| Setting | `config/settings.ts` (type, default, range or switch, `parseSettings`), `ui/menu.ts`, `tests/settings.test.ts`, README table |
| Key | `player/input.ts`, `Game.handle`, `CONTROLS` in `ui/menu.ts`, `ui/hints.ts`, README table |
| Kind of thing to pick up | `ItemKind` and all its tables, hints, a test for floating or sinking |
| Solid object in the world | collider **and** water blockage **and** picture, from the same numbers |
| Design rule or new risk | `docs/PLAN.md` |

## Git and pull requests

- Never commit to `main`; branch from it as `feat/…`, `fix/…`, `perf/…`, `docs/…` or `chore/…`. Often several branches
  are in work at once in separate worktrees: leave the changes of others alone.
- Commit messages: `feat: snow stays on things that are picked up`. Say what the player or developer gets.
- Before you open a pull request, run `npm run build`, `npm run test:coverage` and the browser tests that touch the
  change.
- The description has *What changes*, *Good to know* if there is something, and a *Test plan* with check boxes. Tick
  only what was really done, and report failures and known limits openly.
- `gh-pages` holds build output from CI. Never edit it by hand.
- The repository is public. `resources/` holds the original photos and stays out of git. Textures made from them carry
  no metadata.
