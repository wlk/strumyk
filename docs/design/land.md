# The land beside the valley

Hills, gullies and a mountain on both sides of the stream, in `world/land`.

## Rules

- The valley is what was laid out along the stream, up to 12 m from it (`valleyWidth`).
  Nothing in it was changed for the land: ground, trees, boulders and loose things are where they always were.
  `valleyGround` is the ground without the land, for whatever has to be placed as before.
- The land begins outside of the valley and is itself after 8 m more (`landShare`).
  That is measured from the middle of the valley and not from the stream: in bends distances from the stream jump, and the slopes would be folded.
- `untroddenHeight` adds up the land: the slopes of the valley, swells, single forms (`forms.ts`) and the mountain (`mountain.ts`).
  `landHeight` cuts the path up the mountain into it (`trail.ts`).
- A new form is a row in `KNOLLS`, `CUTS`, `LEDGES` or `PLAINS`, and a place on the map a row in `ON_LAND` (`world/landmarks.ts`).
- Beyond 14 m from the axis of the world the ground is a net of triangles, half a metre wide (`net.ts`).
  Feet, colliders and the finest tiles of the picture use the same triangles, so nothing floats or sinks in.
- One can dig only within these 14 m, where the grid of the water is, and only there soil can be put down or stuck to wood and stones.
  Further out the shovel meets nothing but roots and stones, and says so.
  A grid that fine for the whole land would take ten times the memory.
- The player gets about 40 m away from the axis of the world, which is 27 to 44 m from the winding stream, and all around the mountain (`range.ts`).
  Trees stand up to 108 m, behind the mountain up to 138 m: from its top one looks over them.
- What lies and grows there is made after everything else (`createLand`), so all older things keep their numbers.
  New trees take over the numbers of those that had to go.
  Only bushes come later still (`world/bushes.ts`): they keep off everything that is there, and off the places where one climbs, looks and lets things roll (`isOpen`).
- Loose things lie only where they stay by themselves.
  The land has none of the small bumps that hold a stone in the valley, so the ground there has to be nearly level, also around the place.
- The top of the mountain is level and ends in a steep brow toward the stream.
  Rocks and logs lie behind the edge, the heavy ones closest to it, and nothing lies in front of a log.
  Below the edge a gully without trees leads down to the stream (`CHUTE`).
  It begins further down than the brow: both together were too steep to get up, also with a jump.
- At the foot of the mountain, toward the stream, there is a glade (`isInGlade`): only bushes stand there.
  Without it nobody saw the mountain from the stream, neither on foot nor from the camera of the [flight](flyover.md).
- The picture of the land is made of tiles of 32 m with meshes from half a metre to four (`tiles.ts`, `render/landMesh.ts`).
  Tiles hang down a little at their edges, and so do the strips along the stream: beside a tile with other meshes no crack opens.
- Small plants of the valley also grow on the land if their kind has a share `onLand`: fewer than along the stream, more in glades than in the shade (`render/landPlants.ts`).
  They begin where the strips along the stream end, and are drawn up to 30 m away, all kinds of one tile of 32 m at once.

## Risks

| Risk | Answer |
| --- | --- |
| Things roll off the mountain as soon as somebody comes near | The top is level, with an edge that rises a little; a test waits and looks where they are |
| What is kicked stops at the edge | The edge rises by 3 cm only, and the ground behind it falls away by more than a metre |
| Stones on the slopes roll into the stream while nobody looks, and all of them cost time | `isCalm` looks at the ground up to 2.5 m around a place |
| The path is too steep, or its bends are, or somebody who climbs straight up is stopped just below the top | Tests walk up the path at the usual speed, and straight up from every side with jumps |
| Whoever sneaks, crouches or carries a rock slides back on the slopes as fast as they get on | Uphill they are pressed to the ground less, by as much as they are slower (`PRESS` in `player/player.ts`), and so is everybody who sets off. From 40 to 45 degrees that ends: such banks still hold back whoever does not run or jump. Tests set off at many places of the mountain, and at the foot of smooth slopes |
| Heights of the land cost more than those of the valley, and are asked for a million times | Forms are looked up by stretches of 16 m, heights that are needed often are worked out once (`prepareLand`), and the net keeps the last knots that somebody asked for |
| Twice as many things near the player | The water only looks at those close to it |
| All saved walks end, because the forest is another one | That happened with the land, and with the glade at the mountain. Whatever is added comes after what is there, but trees that are taken away change the mark of the forest |
| Somebody passes the mountain and never knows of it | A test counts how much of its slope is seen from the stream, through all that grows there |

## Tests

- `npx vitest run land mountain layout landmarks rolling exploring`: the valley is as it was, tiles fit, the way up, what rolls down, and where the shovel stops.
- `npx vitest run landPlants bushes`: what grows there, that paths and sand stay free, and what it costs to draw.
- `npx vitest run togetherLand`: a room can be entered while somebody in it stands far away from the stream.
- `npx playwright test mountain`
