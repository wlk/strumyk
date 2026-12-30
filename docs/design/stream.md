# The long stream

Along which places the stream runs, and how 1.1 km of it exist without costing more than the part around the player.

## Rules

- `world/places.ts` is the list of places.
  Each is a set of numbers (slope, width, banks, trees, meadow, wet ground) that blend into the next one; terrain, plants, trees and water all read from it.
  Single things (mill, beaver dam, footbridge, jetty) are in `world/structures.ts`, and the walls of the [canyon](canyon.md) in `world/canyon.ts`.
- Nothing exists for the whole length at once except the list of what lies where.
  Ground, colliders, pictures of terrain and plants are made in pieces around the player: `core/rolling.ts` follows the player and spends a limited time per picture.
  A jump to another place makes everything at once.
- The water solver has one grid for the whole stream, but only a window around the player moves.
  Water outside stands still and keeps its state, and loose things there sleep.
  Water at the upper end of the window is fed with the flow the stream has there.
- Positions are computed relative to the camera on the graphics card.
  With absolute ones, 32-bit numbers are too coarse 600 m away from the origin and fine patterns flicker.
- `terrainHeight(x, z)` is the single source of truth for the original ground.
  Along the stream it is a smooth function, further away a net of triangles ([land](land.md)).
  `Ground` adds what the player dug out or heaped up, on the same 10 cm grid as the water.
  Water bed, colliders and the picture (as a texture that shifts the terrain) all follow `Ground.onChange`.

## Risks

| Risk | Answer |
| --- | --- |
| Collider differs from the mesh | Raycast test against `terrainHeight` |
| Player trapped in the ravine | Test climbs out from several spots |
| Pieces of the world appear late or make the picture stutter | Pieces are made beyond the visible range, 2.5 ms per picture at most; a test runs along the stream and checks the ground ahead |
| Long stream costs too much time | Water beyond 48 m runs at a quarter of the pace; far trees are sketches. Price: while the flow changes, water crossing that border is not balanced exactly. Near the player the stream behaves the same, which is tested |

## Tests

- `npx vitest run tests/stream terrain gridLevels layout sections rolling farAway exploring journey`: the way from the source to the lake, climbing out of the ravine, what happens while the player is far away.
- `npx playwright test stream journey flow`
