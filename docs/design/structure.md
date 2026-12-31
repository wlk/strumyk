# How the code is divided

The game is put together from small parts that do not know each other, after patterns that many games use.
A new feature should be new files and one line in a list.
Two features that are written at the same time then seldom change the same lines.

## Rules

- **The simulation is a list of systems** (update method).
  Each does its share of a step in a file of its own in `game/systems`: a class with `step` and `configure`, if it needs them.
  `SYSTEMS` in `systems.ts` says in which order.
  What a system reads should have been brought up to date before.
- **The picture is a list of parts**, in the same way, in `render/parts`.
  A part says what is in the scene (`objects`), hears of events (`handle`), follows the simulation (`update`) and gives back what the scene does not (`dispose`).
  One that has to make something first which would stop the picture says so (`isReady`), and the loading screen waits for it.
  What lies on the finished picture and not in the forest goes into `onLens` ([lens](lens.md)).
  `PARTS` in `parts.ts` is the list.
- **Parts find each other by their class.**
  `stage.get(Woods)` gives the only `Woods` there is, and makes it if nobody has asked before.
  So nothing has to be passed through constructors, and a part that another one needs is no question of the order in the list.
- **`Simulation` and `GameView` know no single feature.**
  Whoever wants something of one asks with `sim.get(…)` or `view.get(…)`.
  The short ways in `Simulation`, such as `sim.water`, are for what nearly everybody asks for: a new feature does not add one.
- **Events are reported to nobody in particular** (event queue).
  A system adds them to `stage.events`, and after the step picture, sound, texts and the room take what they need.
  What an event consists of stands in the file that reports it, and `game/events.ts` has one line for each.
  Reactions are tables by type of event: `handle` of the parts, `audio/eventSounds.ts`, `game/shell/overlay.ts`, `systems/hearsay.ts`.
- **What the player asks for is an `Action`** (command), from whatever device it comes.
  `COMMANDS` in `game/shell/commands.ts` says what becomes of it.
- **`game/shell` is everything around the simulation**, one file for each task: the loop, the devices, what is written over the picture, the picture and its graphics card, the room, what the player chose.
  `Game` only connects them.
  The rest of `game/` knows neither picture nor sound nor page.
- **What a kind of thing is like stands in tables** with one entry for each kind (type object), so that the compiler asks for a new one.
- **Lists have one entry per line, and those without an order go by the alphabet.**
  At the end of a list everybody meets who adds something.
- **What does not change is not worked out again** (dirty flag, sleeping).
  See [water](water.md), [things](things.md) and [body](body.md) for who may rest and what wakes them.

## Tools that are there already

Before you write a small helper, look here.

| What | Where |
| --- | --- |
| Limits, mixing, sums and averages, vectors, distances in space and seen from above, how steep a ground is, a point of a turned thing | `core/math.ts` |
| Numbers read out of a table, also between its entries | `core/tables.ts` |
| What lies near a place along the stream | `core/cells.ts` |
| Smooth lines, and lines in so many parts | `core/curve.ts` |
| What waits until somebody asks, and what counts only once | `core/queue.ts` |
| Left and right | `core/side.ts` |
| Meshes out of numbers, many of the same mesh, new numbers every picture, what never moves or lies on a long piece of ground, and a stand-in for what comes later | `render/geometry.ts` |
| Numbers that shaders read as a texture | `render/dataTextures.ts` |
| Numbers in the text of a shader, and changes to materials | `render/glsl.ts`, `render/shaderKit.ts` |
| A picture made out of another one, and other values than those of the forest for a single drawing | `render/fullscreen.ts`, `withShared` in `render/shaderKit.ts` |
| What may be in the picture: balls, boxes and upright things | `render/edges.ts` |
| Who sees what: eyes, water and shadows, and how many copies in a mesh each of them draws; and water, drops and flakes, which cover without being solid | `render/layers.ts`, `render/seeThrough.ts` |
| Panels that open and close, and are used with keys | `ui/dom.ts`, `ui/panelFocus.ts` |
| Work for another core, also where browsers have no workers | `render/hire.ts` |
| For tests: numbers in steps and how far they are spread, a season with its weather, places beside the stream, bones of a body, somebody with a shovel | `tests/measures.ts`, `tests/weather.ts`, `tests/alongStream.ts`, `tests/bones.ts`, `tests/handScene.ts` |
| For tests of shaders: their functions, run with numbers and without a graphics card | `tests/shaderFunctions.ts` |
| For tests of the picture: somebody who looks somewhere, and what eyes, water and sun draw then | `tests/viewers.ts` |
| For browser tests: the pixels of the picture | `e2e/pixels.ts` |

What runs for every tree, thing or leaf in every step keeps its formulas written out:
a function that gets objects of all kinds is slower there.

## Speed

- **Measure in the game itself**, before and after, and in turns with the other version.
  Alone in a benchmark the heights of the ground once took half the time, while in the game they took twice as long.
  One version after the other shows nothing: from one minute to the next the same computer was a tenth slower, which is more than most changes bring.
  So open both builds in one browser and let them take turns.
- **For the graphics card** draw the same picture a few times and read one pixel, which waits until all of it is done; the least of a dozen turns is exact to a fifth of a millisecond.
  **For the processor** make the screen tiny and slow the processor four times, as on a middling phone.
- **What the picture does not show is not drawn, and not worked out either.**
  three.js leaves out a mesh that is outside, but a crowd of trees is a single mesh, and so are all rocks of a shape.
  So whoever makes such a list asks `Edges` and puts what is in the picture first, then what only the sun and the water see (`Shares` in `render/layers.ts`).
  The water writes its map only where it is in the picture (`render/seenWater.ts`), and one's own body is skinned only for those who look at it.
  All of it together made a picture a tenth cheaper for the graphics card, and a sixth to a quarter for a phone.
- **A call that draws nothing costs as much as one that draws a tree**: about 2 µs on a fast computer and 10 on a phone, and a picture has several hundred calls.
  A mesh with `count = 0` is such a call. Hide it (`visible`), or move it to a layer that only those see who see something of it.
- **Numbers that are read millions of times are made with `constants`** (`core/constants.ts`), above all those behind the heights of the ground.
  V8 gives objects that are written alike one hidden layout.
  As soon as one of them gets a fraction where another has a whole number, it throws away what it had compiled for the layout, and then does so for ever: in every start the slopes of the land were thrown away 279 times, and took twice as long as they have to.
  To find such places start Chrome with `--no-sandbox --js-flags="--log-deopt --no-logfile-per-isolate --logfile=/tmp/v8.log"`, or a script with `node --log-deopt`.
  The same place dozens of times with *Insufficient type feedback for generic named access* is one.
- **What only depends on the way down the stream is worked out once for a whole row** across it (`core/remembered.ts`).

## Adding something

| What | Where |
| --- | --- |
| Something that happens in every step | a class in `game/systems`, a line in `SYSTEMS` |
| Something to see | a class in `render/parts`, a line in `PARTS` |
| Something to hear that belongs to the forest and not to an event | a line in `MURMURS` if it goes on all the time, or in `HAPPENINGS` with its sound in `FOLEY` if it comes now and then, all in `audio/surroundings` |
| Something that is reported | the type of the event in the file that reports it, a line in `GameEvent`, a sound (or `silent`) in `audio/eventSounds.ts`, and whoever else reacts |
| Something that others in the room must hear of | the same, and a line in `ToldEvents` and `TOLD`, a check in `game/shared/messages.ts`, a price in `game/shared/hearing.ts`, a line in `systems/hearsay.ts` |
| Something that the player can do | a line in `Action`, its keys in `player/input.ts`, a line in `COMMANDS`, buttons in `ui/touchButtons.ts` and `player/padControls.ts` |
| Something around the simulation | a file in `game/shell`, and `Game` connects it |
| A command to type | see [cheats](cheats.md) |

## Risks

| Risk | Answer |
| --- | --- |
| Two parts need each other before one of them exists | `Parts.get` says so and stops. Ask in `step` or `update`, not in the constructor |
| A new file is forgotten in the list and does nothing | `tests/systems.test.ts` and `tests/viewParts.test.ts` look for files that no list has |
| Something is missing at the edge of the picture, or comes in late while somebody turns | `Edges` leaves room for how far the eyes may turn until the lists are made anew. Tests compare with the corners of what is drawn; in the browser the same picture was drawn with and without everything outside at 120 places, and nothing was missing |
| Something reads what will only be brought up to date later in the step | The list is the only place that says who comes first, in groups that belong together |
| An event comes from the player and from others in the room, and is told back for ever | `stage.events.add(event, false)` for what others told: see [rooms](rooms.md) |

## Tests

- `npx vitest run systems viewParts commands loop choices situation eventSounds tests/simulation`
- `npx vitest run math tables cells curve reported constants remembered geometry dataTextures glsl edges inFrustum` for the tools.
- `tools/check_rules.sh` watches the layers.
