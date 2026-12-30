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
| Something reads what will only be brought up to date later in the step | The list is the only place that says who comes first, in groups that belong together |
| An event comes from the player and from others in the room, and is told back for ever | `stage.events.add(event, false)` for what others told: see [rooms](rooms.md) |

## Tests

- `npx vitest run systems viewParts commands loop choices situation eventSounds tests/simulation`
- `tools/check_rules.sh` watches the layers.
