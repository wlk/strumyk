# Places from photos

Locations 3 to 11: single places beside the stream, in `world/spots`.

## Rules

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

## Risks

| Risk | Answer |
| --- | --- |
| A place lies beyond the thickets, or where the ground has no collider | `CLEARINGS` widens the way there, up to a limit inside the outer colliders. Tests check it for every place and walk through most of them |
| The nearest part of a path or a brook changes in its bends, and the ground gets a step there | `createWay` blends all parts that are almost as near; a test looks for steps |
| A root plate gets a collider as thick as it is wide | The earth is not solid, thin spokes inside it are. A test walks against every large one from both sides |
| Things that were left out renumber all others, and piles elsewhere begin to rattle | Things in the way move to the nearest free place instead |

## Tests

- `npx vitest run spots`: every place is there, and one can walk to most of them.
- `npx playwright test places`
