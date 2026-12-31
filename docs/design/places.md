# Places

Locations 3 to 11: single places beside the stream that are made after photos, in `world/spots`.
What grows where in the rest of the forest follows from the ground, in `world/niche.ts`.

## Rules for the places from photos

- `world/spots/` holds the places of locations 3 to 11.
  Each has a frame of its own (`places.ts`): one axis leads away from the stream, the other runs along it, so a place is described in the metres that were estimated from its photos.
- They are built from the parts the forest already has: `FallenWood` for everything of wood or torn earth, trees with a species of their own, and shapes of the ground.
  So picture, collider and water agree without further work.
- Models made from the photos by photogrammetry were tried and are not used: too few photos, thin branches and mist gave smeared ground with holes.
  They served as plans to measure from.
- `shapeGround` changes the natural ground before anything is dug, so `terrainHeight` stays the only source of heights.
- The side brook has a spring of its own in the water solver, and what lies in it holds it back like anything else.
  It brings `SPRING.share` of the flow, and the stream above its mouth has so much less: below it nothing changes.
- The rest of the forest stays as it was.
  Loose things are strewn over the ground as it was before (`unshapedHeight`).
  Trees and boulders in the way are left out, things are moved aside and keep their numbers (`world/aside.ts`).
- Heights are asked for many thousand times per step, so `createWay` looks up only the near parts of a path or a brook.

## Rules for trails

- What people built at the water has a way to it, on every side from where one comes, and stands where a way would cross.
  The footbridge is where the path of location 11 comes down to the stream, and a trail leads to its other end from the [feeder](feeder.md), so one can walk in a circle.
  The jetty is reached along the shore from the hollow beech.
- These trails (`world/trails.ts`) are worn ground and nothing else: heights are as before, and whatever asks where trees may stand does not know of them.
  They wind between what grew there already.
  Whoever moves one looks for room again: tests say which tree or stone is in the way, where it is too steep, and walk the whole of it.
- `wornAt` (`world/spots/path.ts`) knows all paths and trails.
  A new one is one more term there, and what asks for trodden ground follows: earth, leaves, mushrooms and small plants.
- The planks of both begin a small step above the ground, so that nobody has to climb onto them.
- The footbridge stood further up when the forest was made.
  Its gap there stays open (`GREW_AROUND` in `world/structures.ts`): trees take their numbers one after the other, and one more would move all others.
  At its new place the one tree that stood in the way is left out.

## Rules for what grows where

- A `Niche` tells what a place offers: metres from the water, wetness, slope and light.
  Every kind of bush (`world/bushes.ts`) and small plant (`render/undergrowth.ts`) says how well it likes that, from 0 to 1, and never asks for a coordinate.
  So the rules also hold on ground that is added later.
- Wet is low ground near the water, and a fen.
  Light falls into the glades where no trees grow, because both ask the same noise (`lightAt`).
- Small plants stand in patches: a noise with a seed of its own decides where one is, and the niche how dense it gets.
  A second, much wider noise leaves some kinds out of every region (`REGIONS`), so that walking on brings others.
  Low ones are smothered where fallen leaves lie deep (`smothered`).
- Each small plant has its own months (`strength`), and some parts of it have theirs: a `TONE` tells the shader which.
  Sedge, ivy, seedlings and the green twigs of bilberry stay through the winter.
  Sedge and seedlings are in the photos of December; the young beeches still have most of their dead leaves there.
  Wood sorrel, nettles, horsetail and lily of the valley die back.
- A new small plant is a row in `PLANS` and a shape in `undergrowthShapes.ts`.
  With `onLand` it also grows on the hills, see [land](land.md).
- In late autumn the floor of the forest belongs to the brown leaves.
  What is green then stays thin, except on moss.

| Plant | Where |
| --- | --- |
| Sedge | wet banks, also in the meadow |
| Ivy | moist shade |
| Young beeches | below old trees, not in the wet |
| Bilberry | dry slopes well above the water |
| Wood sorrel | moist shade with few fallen leaves |
| Nettles | rich ground in the light, also in the meadow |
| Horsetail | fens and springs |
| Lily of the valley | half dry shade |

## Risks

| Risk | Answer |
| --- | --- |
| A place lies outside of the valley, where the land would change its ground | `CLEARINGS` widens the valley there. Tests walk to most of them |
| The nearest part of a path or a brook changes in its bends, and the ground gets a step there | `createWay` blends all parts that are almost as near; a test looks for steps |
| A root plate gets a collider as thick as it is wide | The earth is not solid, thin spokes inside it are. A test walks against every large one from both sides |
| Things that were left out renumber all others, and piles elsewhere begin to rattle | Things in the way move to the nearest free place instead |
| A trail looks like a stripe that was painted across a slope | It keeps to ground that is level across, goes around knolls, and gets wider and barer only where people step onto planks |
| Every kind of plant costs a draw call for each strip of ground | Each region has only some of the kinds, about four of eight. Low ones are drawn up to 20 to 40 m only (`until`). They cast no shadow and are not in the mirror |
| A program for each kind takes long to compile when a walk begins | There are only three: for green leaves and petals, for all tones, and for leaves with a picture |
| A program that knows every tone makes the meadow about a tenth slower, because grass fills it | `paletteOf` gives each shape the shortest program that knows its tones |
| Leaves of ivy and beech need an outline and veins | The shader draws them on flat sheets (`leafPictures.ts`), the same ivy as on the tower |

## Tests

- `npx vitest run spots`: every place is there, and one can walk to most of them.
- `npx vitest run trails`: where they lead, room, slope, and somebody who follows them over the planks.
- `npx vitest run undergrowth`: height, months and place of each small plant, and that they stand in patches.
- `npx playwright test places`
