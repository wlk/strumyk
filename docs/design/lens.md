# What sticks to the lens

Rain, splashes, mud, snow and bits of twigs leave a mark on the picture for a few seconds, as on the lens of a camera.
What lands there and for how long is in `sim/lens.ts`, what throws it in `render/onTheLens.ts`, and how it looks in `render/lensView.ts`.

## Rules

- **It is very slight.** Marks are small, few and soon gone, and whoever does not look for them hardly notices more than that it rains.
  In full rain there are about three at a time.
  Whoever adds a cause counts how many marks somebody gets in a minute of ordinary play.
- The middle of the picture stays clear (`CLEAR`): there the player aims.
  Nothing lands right above it either, because drops run down.
- **All of them are out of focus, and what is behind them shines through.** So they have no colours of their own: they are as dark or as bright as the picture behind them.
  A drop is a lens itself and shows the forest upside down.
  Flakes turn into drops, leaves and twigs slip off, and mud stays longest.
- What throws something at the lens is a table of events (`HITS`): a splash or a tree that is shaken nearby, soil that is dug or stuck to wood, boots that run through mud or water, a twig that touches the face.
  Rain and snow come by themselves, more of them for somebody who looks up, and none below a roof that keeps dry.
- The marks belong to the picture and not to the walk: they are neither saved nor sent, and everybody has their own.
- A camera that flies, or that shows the player from above, is another one: its lens is clean.
- They are drawn in the last pass, on the finished picture (`onLens` of a part, see [structure](structure.md)), and cost only the few pixels that they cover.
  Without any mark nothing is drawn.

## Risks

| Risk | Answer |
| --- | --- |
| Drops cannot be seen: they show the same grass that is behind them | A drop shows a wide piece of the picture, turned upside down, so it is dark before the sky and bright before the ground |
| Before a white sky a drop looks like a jellyfish: a brown cap without a body | Its rim is dark all around, and its picture has less colour than the forest |
| The sun and its glitter make single points of a drop blink | Each pixel takes the mean of sixteen places and cuts off what is too bright |
| Marks are brighter or darker than the picture around them | They go through the same film and vignette as the picture (`GLSL_DEVELOPED`) |
| The shader is made ready when the first drop falls, and the walk stops for a moment | The mesh is always in the scene, with nothing to draw |
| Heavy rain for minutes makes a dirty window | At most 14 marks at once, and the oldest goes first |

## Tests

- `npx vitest run lens onTheLens`: how many, where, how long, and what throws them.
- `npx playwright test e2e/lens.spec.ts`: a drop in the rain, and none during the flight.
- `__strumyk.lens()` gives the marks of the moment; `catch('water')` adds one and `wipe()` takes all away.
  Look at each kind before a white sky and before dark ground.
