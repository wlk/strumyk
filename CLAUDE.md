# Strumyk

A first-person walk along a small forest stream, in the browser. TypeScript, three.js, Rapier, Vite. No framework, no
backend. Walks are saved in the browser. Every merge to `main` publishes the game to <https://wlk.github.io/strumyk/>.

- [README.md](README.md): what the player can do, controls, settings, URL parameters, troubleshooting.
- [docs/PLAN.md](docs/PLAN.md): the list of design topics. Each has a file in `docs/design` with its rules and the risks that shaped
  them. Read the one of your topic before you change something: most odd-looking code answers a risk in its table.
- [docs/design/structure.md](docs/design/structure.md): how the code is divided, and where something new goes.

## The game in short

- **Mood:** calm and realistic, modelled on photos of two real places, a ravine (location 1) and a floodplain
  (location 2). There are no goals, scores, enemies or tutorials. The default look is late autumn in mist, as in the
  photos.
- **The water is simulated, not animated.** Whatever lies in the stream holds it back; digging and heaping change its
  way. New things in the world must take part in this, not only look right.
- **Everything works from the keyboard alone, by touch alone, and with a controller alone.** The mouse only makes looking
  around easier. A new action needs a key, a button on the touch screen *and* one on the controller.
- **The forest is the same on every load.** Only the place of the shovel changes. What the player did is saved by itself and
  goes on after a reload; the list in the settings has several walks and begins new ones.
- **All sound is generated** while playing. There are no audio files.
- **Supported:** the newest Chrome, Firefox and Safari, on computers with a real graphics card and on phones and tablets.
  No fallbacks for older browsers.

## Commands

```sh
npm run dev             # http://localhost:5180
npm run typecheck
npm test                # Vitest: unit tests and headless simulation, no browser
npx vitest run tests/water.test.ts
npm run test:coverage   # what CI runs; fails below the limits in vite.config.ts
npm run test:e2e        # Playwright in the installed Chrome and on imitated phones, needs a graphics card, not part of CI
npx playwright test e2e/digging.spec.ts
npx playwright install webkit firefox   # once, for the phones
npx playwright test e2e/phone.spec.ts --project=iphone-safari   # or android-chrome, android-firefox
npm run dev -- --host   # to open the game on a real phone in the same network
npm run build           # type check and dist/
npm run test:built      # builds the game and starts it in Chrome, Firefox and WebKit; CI runs it without a graphics card
tools/check_rules.sh    # layers, seeded randomness, no markup strings, named exports only; CI runs it
npm run seasons         # takes the pictures of the loading screen again; the game must be running; needs uv
tools/check_metadata.sh # no picture carries photo metadata; CI runs it; needs exiftool
npm install --prefix server       # once: the relay for rooms is a package of its own. `npm run dev` starts it, and so do the browser tests
npm run dev --prefix server       # a relay by itself on http://localhost:8787, for VITE_ROOMS=ws://localhost:8787 npm run dev
npm run typecheck --prefix server && npm run check --prefix server   # what CI runs for the relay
```

There is no linter or formatter. `npm run build`, `npm run test:coverage` and `tools/check_rules.sh` are the checks that
must pass. If water tests run into the time limit on a busy computer, use the limit of CI:
`npm run test:coverage -- --testTimeout=180000`.

**Several checkouts:** port 5180 is fixed, and the browser tests reuse whatever already runs there. With git worktrees
they can silently test the code of another checkout. Check with `lsof -nP -iTCP:5180 -sTCP:LISTEN` first, and do not
stop a server that you did not start. Use a port of your own instead: `PORT=5190 npx playwright test`. Every server has a
relay of its own on a free port (`tools/devRelay.ts`).

## Architecture

All paths from here on are inside `src/` unless they start with another folder of the repository.

```
config, core, world, sim, physics, player   no DOM, no renderer; run in Vitest
        ↓
game/simulation.ts   the whole game without picture or sound: step(intent, pitch) in, events out. One file per part in game/systems/
        ↓
game/game.ts         connects the simulation with render/, audio/ and ui/. One file per task in game/shell/
```

- **New things are new files, and one line in a list.** What happens in a step is a class in `game/systems/` (`SYSTEMS`), what there
  is to see one in `render/parts/` (`PARTS`), what the player can do an entry in `COMMANDS`. `Simulation`, `GameView` and `Game` know no
  single feature: do not add fields or methods for one there, ask with `sim.get(…)` and `view.get(…)`. Several branches are always in work,
  and these files used to be where they collided.
- **Start.** `opening.ts` shows the loading screen and then loads `main.ts` with the rest of the game. It stays small: what
  it imports delays the first picture. While the forest grows the page is blocked for seconds, so the loading screen may
  only move by `opacity` and `transform`, given to the browser beforehand.
- **Layers.** The first six folders must not import from `game`, `render`, `audio` or `ui`. The one exception is
  `player/input.ts`, which listens to the browser. In `game/` only `shell/`, `game.ts` and `testApi.ts` know picture, sound and page.
- **Fixed steps.** `Simulation.step` always advances 1/60 s (`STEP`). The picture is interpolated between two steps.
  Never put a frame's duration into the simulation.
- **Events.** The simulation reports what happened as `GameEvent`s. The parts of the picture (`handle`), `audio/eventSounds.ts` and
  `game/shell/overlay.ts` turn them into particles, sound and messages. `render/` reads the simulation and never changes it.
- **One ground.** `terrainHeight(x, z)` is the original ground, `Ground` adds what was dug or heaped up. Beside the valley it is a net of
  half-metre triangles, see [land](docs/design/land.md). Water,
  colliders and picture all follow `Ground.onChange`. Never compute a ground height anywhere else.
- **One place per thing.** `Gear` owns hands, backpack and shovel. A thing is in the world, in the hand or in the
  backpack, never in two of them. Soil is conserved.
- **Saved walks.** `Simulation.remember` returns all that the player changed as a `SavedWalk`, and the constructor of `Simulation`
  goes on from one. `WalkShelf` stores several, `WalkKeeper` decides when. Data from the browser is checked in `readWalk`, and a
  bad save starts a new walk instead of failing. `forestMark` changes with the layout: every change of the forest ends all
  walks of the players, so say so in the pull request.
- **Axes and units.** +x runs downstream, y is up, z is across; metres, seconds, kilograms, radians. Yaw 0 looks toward
  −z. Place things by distance from the stream with `zAt(x, distance)` and `streamDistance(x, z)`, not with a raw z. Only on the
  land beside the valley, further than about 12 m from the stream, plain x and z are used.
- **Camera and player are two things.** During the flight over the forest (`game/flyover`) the camera is far from the
  player, and `Watching` (`game/systems`) makes the forest alive where the camera is. Ask it which part that is, the
  `Pose` of a picture where the eyes are, and the `Listener` of a sound where the ears are, not the feet of the player.
- **Season and weather** become numbers in `config/environment.ts` (`EnvironmentState`), which move smoothly to their
  new values. Simulation and picture read those numbers instead of asking which season it is. Only music and birds
  choose by name.

## Walking together

Up to four players share a forest. Read [docs/design/rooms.md](docs/design/rooms.md) before you change anything that more than one
player can touch.

- **Every browser runs the whole simulation.** `game/shared/` tells the others what this player did and applies what
  they did. `net/` is the way there: names, frames, and the rules of the relay (`net/relay.ts`), which `server/` (a
  Cloudflare Worker, one Durable Object per room) and the relay of the tests (`tests/roomRelay.ts`) both use.
- **The relay knows nothing about the game** and must stay that way. It keeps no forest, only a room's password.
- **New things that players can change must be shared**, or the forests drift apart: who may change it (a row in the
  ledger, or one keeper), how the others hear of it (a `Message`), and what a late player is told (`Snapshot`).
- **Never trust another player.** Every value of a message is checked in `shared/messages.ts` before it reaches the
  simulation: finite, within its range, of its length. Add the check together with the field, and give a new kind of
  message its price in `shared/hearing.ts`, all of it, because it is taken when the message is heard and not when it
  happens: that is what keeps one player from stalling the others.
- **Names are text from strangers.** A name passes `cleanName` (`config/playerName.ts`) wherever it comes from, and
  reaches the page only as text. What a walker looks like follows from name and number (`player/look.ts`) and is never sent.
- **What the simulation reports to the others** goes out as events (`Told`) or deeds (`Deed`), and comes in through
  `Simulation.hear` and `Simulation.repeat`. These must not report again, or it echoes for ever.
- **Others are drawn from what they tell about their body** (`WalkerPose`), a tenth of a second later. `postureOf` makes the
  same `Posture` of it that `ownPosture` makes for the own body, and `SharedWorld.whenSeen` holds back whatever else they do.
- **Others have a head, and arms that hang**; the own body has neither, because the camera sits in it (`own` of `PlayerBody`, `Manner`
  of `Figure`). Look at both after a change of the body. `__strumyk.others()` are the others in the picture.
- **A late player is told how the forest differs from an untouched one**, so nobody may hear that on top of a saved
  walk. `knockAt` asks who is in the room before the forest is built: with others there it begins untouched, alone the
  saved walk goes on. Whatever a saved walk brings back must be told to those who come later (`Simulation.movedBefore`),
  and whatever others change far away must reach the saved walk (`SharedWorld.farThings`).
- **`PROTOCOL` in `net/wire.ts`** goes up when frames or the hello change. A change of messages needs nothing: players
  with different builds are never in one room.
- Tests for two or more players run whole simulations over `TestRelay`, without sockets: `tests/together.test.ts`.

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
  `createLayout` gives trees, boulders, dead wood and loose things a sequence each, so one more call in the middle moves
  everything of that kind placed after it. Give new kinds of things a seed of their own.
- **Let the compiler find the gaps.** Tables are typed as `Record<ItemKind, …>`, `Record<Notice, …>` and so on. Add the
  new name to the union type and fix what no longer compiles.
- Build page elements with `el()` from `ui/dom.ts`, never with markup strings.
- Texts for the player are short, plain English. Keys are written in square brackets: `[E] Pick up the rock`.

## Phones and tablets

- **Two different questions.** `isHandheld()` (`ui/device.ts`) is the device: it decides once about quality, resolution and
  sound in the background. `Devices.now` (`keys`, `touch` or `pad`) is what the player uses right now and changes at any
  time, because tablets have keyboards. Controls and texts follow it, through `data-device` on `#ui` and the classes
  `keys-only`, `touch-only` and `pad-only`; an element may have several of them.
- **Where things are.** `player/touchStick.ts` turns the way of the thumb into a `Steering`, `ui/touchButtons.ts` decides
  which buttons there are and what they say; both are tested without a browser. `ui/touchControls.ts` is the only place
  that handles fingers. It calls the same actions as the keys: never give touch its own way into the simulation.
- **Fingers.** Use pointer events and tell fingers apart by `pointerId`. Positions come from `clientX`/`clientY`; Safari has
  no reliable `movementX` for touch. Whatever can be held must be let go in `TouchControls.release()`.
- **No text field may get the focus** while touching: phones zoom in or bring up their keyboard. `Input.useKeyboard(false)`
  takes care of the hidden one.
- **Missing on iPhones:** pointer lock, full screen, linear filtering of 32-bit float textures. Ask before using them. In
  shaders, read float textures with `smoothTexel` or `texelFetch`; render targets are half float.
- **The graphics card can be taken away** at any time (`webglcontextlost`). `game/shell/picture.ts` builds a new `GameView`. So
  nothing that must survive may exist only on the graphics card.
- **Layout.** Use `--left`, `--right`, `--top` and `--bottom` for distances to the edges, they include the notch. The upper
  right corner belongs to the map. `everything fits on every screen` in `e2e/phone.spec.ts` checks sizes and overlaps from
  568 × 320 on: add new controls to its list.
- **Buttons that react to a tap** use `onTap` from `ui/dom.ts`: browsers send no `click` for a second finger, and the first
  one is often walking.
- **Speed.** The processor is the limit on phones, above all `Simulation.step`; fewer pixels do not help there. Measure with
  a slowed processor (Chrome DevTools, *Performance*, *CPU: 4× slowdown*, about a middling phone) and keep a step below
  2.5 ms on a fast computer. `Sharpness` in `render/screenFit.ts` lowers the resolution only where that helps.
- Imitated phones check behaviour, not speed, heat or the bars of the browser. Say in the pull request whether a real
  phone was used.

## Controllers

- **One way in.** `ui/controllers.ts` is the only place that asks the browser for controllers. Each kind is turned into a
  `PadState`; `player/padControls.ts` turns that into the same actions as keys and touch. All of this except
  `ui/controllers.ts` is tested without a browser.
- **Texts are written for the keyboard.** `ui/padTexts.ts` puts the names of the buttons in place of the keys. A new key in
  square brackets needs an entry there; `tests/padTexts.test.ts` finds a missing one.
- **The picture of the buttons** at the beginning of a walk: drawings and words are data in `ui/padPictures.ts`, one for each
  `PadKind`; `game/shell/introduction.ts` decides when it comes and goes. `tests/padPictures.test.ts` finds a button that is
  missing there.
- **Panels** are walked through by position (`ui/panelFocus.ts`): buttons, sliders, check boxes and links are found by
  themselves. Text fields are left out, so whatever needs typing also needs another way.
- **Steam Controller** (2015): only through WebHID, so only in Chrome and its relatives. `player/steamController.ts` has
  bytes and commands, `ui/steamLink.ts` the connection. Whatever takes the mouse away from the player's computer must be
  given back on `blur` and `pagehide`.

## Rendering and speed

- The goal is more than 60 frames per second at 3840 × 2160 with quality *high*. Measure before and after any change to
  shaders, geometry or the simulation step: `__strumyk.state()` has `fps`, `draw` (calls and triangles) and `gpu` (the
  name of the graphics card).
- Avoid creating objects in code that runs per cell, per instance or per frame. Reuse buffers and scratch vectors.
- **Let rest what rests.** Things that sleep, steady water and somebody who stands cost next to nothing, and one stone that is kept awake
  costs more than all the water around it. See [things](docs/design/things.md) and [water](docs/design/water.md) before you wake anything.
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
- Browser tests use the `game` fixture from `e2e/game.ts`; any console error fails them. `game.open()` answers the
  start screen with `walk=alone` in the address (`TEST_PAGE`): only tests of that screen open the page without it. Press real keys for what is
  being tested, and use `window.__strumyk` (`game/testApi.ts`) only to set up the scene and read the state. Let time
  pass with `game.advance(seconds)` rather than by waiting. Find elements by `data-testid`.
- Tests must not be heard on the computer that runs them. Development versions are silent until a box is ticked. Tests that
  need sound ask for it: `?effectsOn=true&musicOn=true`, and only in Chrome, which the configuration mutes. A built game
  sounds by default: open it with `&musicOn=false&effectsOn=false`.
- `__strumyk` exists on the development server, and in a build with `?test=1`. For pictures of one look, use the
  address: `?season=winter&weather=snow&quality=high`.
- On a busy computer browser tests can fail for lack of time. Run the test alone, and compare with `main`, before you
  blame or change the code.
- `e2e/built.smoke.ts` is the only browser test that CI runs, on runners that draw a few pictures a second. It shows
  that the built game starts in every engine. Nothing in it may depend on speed, so behaviour stays in the other tests.

## What belongs together

| Change | Also update |
| --- | --- |
| Setting | `config/settings.ts` (type, default, range or switch, `parseSettings`), `ui/menu.ts`, `tests/settings.test.ts`, README table |
| Key or action | `player/input.ts`, `COMMANDS` in `game/shell/commands.ts`, `player/padControls.ts`, the lists in `ui/controls.ts`, `ui/hints.ts`, `ui/touchButtons.ts`, `ui/padTexts.ts`, `ui/padPictures.ts`, all README tables |
| Command to type after `/` | `CHEATS` in `ui/commandLine.ts`, `DOES` in `game/shell/cheats.ts`, the README table, [cheats](docs/design/cheats.md) |
| Text that names a key | a version for touch in `ui/messages.ts`, or `keys-only`, `touch-only` and `pad-only`; the key in `ui/padTexts.ts` |
| Way to begin a walk | `StartId` with its texts and place in `ui/startChoices.ts`, `Game.beginnings`, `tests/startChoices.test.ts`, `e2e/start.spec.ts`, README |
| Kind of thing to pick up | `ItemKind` and all its tables, among them `POSES` for its picture in the bar, hints, a test for floating or sinking |
| Something new that the player can change | `SavedWalk` with `readWalk` and `writeWalk`, `game/systems/memory.ts`, `tests/savedWalk.test.ts` |
| Face | `FACES` in `player/face.ts` and `PEOPLE` in `tools/build_heads.py`, in the same order, then `npm run heads` |
| Something to wear | `Clothing` and `clothingFor` in `player/clothing.ts`, `CLOTH`, its shape in `PATTERNS` (`render/patterns.ts`, which also runs in a worker: no three.js, no page), its place in `OWN` or `OTHERS` (`render/wardrobe.ts`), its cloth in `bodyMaterial.ts` (`clothShader.ts`, `skinShader.ts`), on the head in `head/faceMaterial.ts`; closed and outward in `tests/surfaceNets.test.ts` or `tests/headShape.test.ts`, over the trousers in `tests/clothes.test.ts` |
| Season or weather | `TEMPERATURES` in `config/environment.ts`: people dress by it |
| Solid object in the world | collider **and** water blockage **and** picture, from the same numbers |
| Place worth a look from the air | a row in `TOUR` (`world/tour.ts`); `tests/flyover.test.ts` checks that the flight names it, looks at it and hits nothing |
| Something players can change | ledger or keeper, `Message` with its checks, `Snapshot`, a test with two walkers; if it is saved: told to late players after a reload, `tests/togetherSaved.test.ts` |
| Something new that the body does | `ownPosture`, `WalkerPose` with its checks in `shared/poseMessage.ts`, `OwnPose`, `postureOf`, a scene in `tests/seenByOthers.test.ts` |
| Look of the forest, or the ground near the footbridge | `npm run seasons`: the loading screen shows it |
| Design rule or new risk | the file of the topic in `docs/design` |
| Something new in a step, in the picture, or an event | see *Adding something* in [docs/design/structure.md](docs/design/structure.md) |

## Git and pull requests

- Never commit to `main`; branch from it as `feat/…`, `fix/…`, `perf/…`, `docs/…` or `chore/…`. Often several branches
  are in work at once in separate worktrees: leave the changes of others alone.
- Commit messages: `feat: snow stays on things that are picked up`. Say what the player or developer gets.
- Before you open a pull request, run `npm run build`, `npm run test:coverage`, `tools/check_rules.sh` and the browser
  tests that touch the change.
- The description has *What changes*, *Good to know* if there is something, and a *Test plan* with check boxes. Tick
  only what was really done, and report failures and known limits openly.
- `gh-pages` holds build output from CI. Never edit it by hand.
- The repository is public. `resources/` holds the original photos and stays out of git. Textures made from them carry
  no metadata.
