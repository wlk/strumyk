# The canyon

Between the fen and the cascades a ridge of sandstone lies across the valley, and the stream has cut its way through it (x from −408 to −338).
Its shape is in `world/canyon.ts`, the rock that one sees in `world/cliffs.ts` and `world/rockFace.ts`, its edge in `player/rim.ts`, and what has come off the walls in `world/fallenBlocks.ts`.
The picture is in `render/cliffs.ts` and `render/cliffMaterial.ts`.

## Rules

- **The water does not fill it.** Between the walls is a floor of about 12 m, many times as wide as the stream.
  The canyon follows the bends of the stream only a little, so the water swings from one wall to the other, and beside it is always room to walk.
- **The walls are ground.** `withCanyon` is a part of `terrainHeight`: feet, things, water, colliders and the map know them without further work.
  Whoever needs to know more asks how far `into` the rock a place lies (`intoRock`), or whether something of its size would hang on a wall (`isOnCliff`).
  Trees, bushes, plants, loose things, stones of a cheat and animals keep off that way, and so does the shovel.
- A wall is about 10 m high and has two storeys, with a ledge between them that is wide in some places and lost in others.
  Clefts divide it into pillars, and at both ends the ridge comes down to the land.
- **What one sees is a skin of rock in front of the ground.** The ground is a net seen from above: on a wall its meshes are drawn out to stripes, and nothing can overhang.
  The skin has beds of sandstone that lie at a slant, upright joints, a hollowed foot, moss and lines where water runs down.
  It is made in pieces around the player, each with three widths of meshes for near and far.
  Near the edge it is as even as the ground, because there somebody stands on it.
  Behind the skin the ground is drawn 1.1 m further back (`drawnHeight`), and only there: everything but the picture goes by `terrainHeight`.
- **Nobody falls off, and nobody looks into the rock** (`rimAround`).
  At the edge the body stops and goes on along it, by the same rule as on the [tower](ruins.md).
  A ledge may end nowhere, so from there a jump leads down.
  Below a wall the body keeps 42 cm away from it, because the rock stands out here and there.
- Blocks that came off lie at the foot of high walls, most of them small, and one can walk past them on both banks.
- No leaf hangs on the rock ([leaves](leaves-and-tracks.md)): those that fall, fly or are kicked against it slide down to its foot.
- The walls throw back every sound (`betweenWalls`).
- Fewer trees stand on the floor than in the forest above, so that one sees the rock.
- Closer to the spring are fewer falls than there were at first: too many followed one another.
  Those taken out stand in `WORN_DOWN` (`world/stream.ts`).

## Risks

| Risk | Answer |
| --- | --- |
| Loose things of the whole forest are strewn anew, because the ground near the spring is another one | They are strewn over the ground as it was first (`firstHeight`, `unshapedHeight`), and what would hang on a wall is moved to its foot and keeps its number |
| A body that is never let below the ground is lifted up a wall as soon as it touches it | Where the ground rises like a wall the step is taken back instead (`placeAfter` in `player/player.ts`) |
| Clefts are steep but narrow, and somebody works their way up in one | To the sides of the body nothing may stand out either (`SHOULDERS`). A test runs and jumps at the walls |
| Somebody is caught on a ledge | From a ledge one jumps down; only at the upper edge a jump does not lead over it |
| Between two pieces of rock with different meshes one looks through a gap | The outermost lines of each piece turn into the rock (`HEM`). A test looks along all seams |
| The ground comes through the rock, and shows its stripes | It is drawn further back than the widest mesh of the skin is |
| Beds of one height, each with its groove, look like masonry | Thin and thick beds follow by chance, and a groove deepens and vanishes along the wall |
| The camera of the flight flies through a wall | A test measures its distance to the rock on the whole way |
| Leaves lie on the lowest metres of the rock | How deep they lie is known every half metre only, and between two such places a wall may begin: every leaf looks at the slope below it (`TOO_STEEP`) |

## Tests

- `npx vitest run canyon canyonRim cliffs`: walls and not slopes, room beside the water, the edge from above and below, both banks on foot from one end to the other, and the skin of rock.
- `npx vitest run flyover leafLitter fallingLeaves`: the flight between the walls, and leaves at their foot.
- Look at it from the floor, from the edge and from the flight, in all seasons: `__strumyk.teleport(-362, -2)`.
