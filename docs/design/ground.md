# The ground and its surfaces

What earth, leaves, moss, bark and stone look like from close by, what a shovel brings to light, and where the banks are deep mud.

## Rules

- Every surface comes from the photos as two pictures: its colours, and how high each point is.
  Only the earth that a shovel brings to light and the grain of the walls of earth are not from there, see below.
  `tools/build_textures.py` makes them, one Python file for each kind (`ground_textures.py`, `bark_textures.py`, `stone_textures.py`, `wood_textures.py`, `grass_textures.py`), and `render/surfaces.ts` lists them.
- The photos have wider colours than the web (Display P3), and the tools read their numbers as they are.
  The average colours in the recipes are chosen for that: leaves in the game are as strong in colour as in the photos.
- Light and shade of the photo are taken out, and all pieces of a surface get one average colour.
  The game lights them itself: `render/reliefMaps.ts` works out from the heights how each point leans, and `RELIEF_DEPTH` says how deep the relief is.
- Leaves, sand and clods are as large as they were in the forest.
  `render/groundTiles.ts` and the tools use the same metres.
- A new surface needs a function in one of the tools, a line in `RELIEF_DEPTH`, and a line in `GROUND_TILES` if it lies on the ground.
  Each costs about 8 MB of graphics memory; `tests/quality.test.ts` adds them up.
- `terrainMasks` says what lies at a place: sand, soil, moss, mud, trodden leaves, grass.
  `render/groundShader.ts` chooses one surface for each pixel from that and reads a second one only near a border, where whatever sticks out further wins.
- Fallen leaves are those of the trees above them (`world/litterKinds.ts`): hornbeam, beech, oak, or a mixture.
  In hollows and near mud they are old and dark.
- **Steep ground is a cut through the earth** (`cutAt` in `render/groundShader.ts`), as in the photos of locations 1 and 9: black and full of roots below the upper edge, then loam with slumps and cracks, dark and damp at the foot.
  - The wall has one relief, that of the loam wall in the ravine. Stains change only its colour: brown loam, pale clay, a little rust.
    They are as broad as high, and follow no line. In the sand pit and at the bank of location 9 it is nearly all pale clay (`world/clay.ts`), and black earth is a thin seam.
  - The picture is laid on the wall from the direction it faces, one of eight, and from there tilted by 60 degrees at slopes. A straight wall shows it as large as it is.
  - Walls know their upper edge and their foot (`placeInCut`), along the stream and on the land beside it, measured straight out of the slope.
  - Hillsides keep their leaves up to about 40 degrees. Above that they hold in patches, and walls have none.
- The plates of earth at torn-out trees wear the same two surfaces in the same size. Each of their triangles takes the picture from the side it looks at most (`render/earthWall.ts`).
- Trees of one kind differ in their bark (`render/barks.ts`).
  Beeches are always smooth.
- Deep mud lies at the ten places in `world/mires.ts`, all beside slow water, about 4 % of the banks.
  They are chosen by hand, so that no tree, boulder or place from the photos stands in one.
  Each of them has its visitors, whose prints one can find there ([tracks](leaves-and-tracks.md)).
- The mud is flat and lies just above the usual level of the water.
  `flattened` only takes ground away and only there; everywhere else the shape of the ground is what it was.
- Mud on the bank never holds the player.
  Only the boots that are drawn sink in (`Footwork.sinksAt`), the body walks on `terrainHeight` as anywhere else.
  Prints are deeper there and fill with water, and steps squelch.
  In the frost it is as hard as other ground, and so is soil that somebody heaped on it.
- Wild boar have one wallow in the whole forest, beside the outlet of the pond at 155 m (`world/wallow.ts`): a hollow that was there already, between trees, with ways trodden to them and to the stream.
  For everything that asks `mireAt` it is deep mud, but the shape of the ground stays as it is.
- The trees beside it have dried mud on their bark, as high as the flanks of a boar and on the side toward the wallow (`render/rubbedBark.ts`).
- Soil that somebody heaped into the water goes soft and drifts off if nothing holds it (`world/looseSoil.ts`): a shovelful is gone after a minute in the stream, and after about three in a pond.
  Stones, wood and the bank hold it, and then only fast water tears it away.
  So a heap in the middle of the stream vanishes, and a dam between stones stays.
  A thin layer always settles where the water stands.
- What the water takes is on its way (`sim/sediment.ts`): it drifts with the stream, makes it muddy, and settles where it slows down.

### Digging and heaping up

- **A scoop is no bowl** (`world/scoops.ts`).
  It has a floor, walls and a ragged edge, and every cell of the ground gives a little more or less than the next one.
  How much follows from its place and from how deep the hole is already, and from nothing else: every player of a room and every saved walk gets the same hole.
- Soil stands at about 47 degrees, in some cells a little steeper and in some flatter (`REPOSE` in `world/ground.ts`).
- Of each scoop and each heap 5 % roll away and lie around as crumbs.
  They count like all other soil, and they are never higher than 2 cm.
- A heap has lumps that stick out, but no pits, because water finds every pit in a dam.
- **A heap grows when the soil lands**, in four portions within a sixth of a second (`POURING` in `game/gear.ts`; on wood and stones in fewer if they would be too small to stick), and in the picture the ground moves there softly instead of jumping (`render/dugMap.ts`).
  Water, things and boots feel the ground as it is.
- **What comes to light** (`render/dugShader.ts`) is dark earth, and from about 15 cm on the yellow one with its small stones.
  The border between them rises and sinks, and here and there roots hang out of the wall under the edge.
  A heap is a mixture of both.
  Fresh earth is damp, so it is darker than in the scans, which show dry ground, and no snow lies on it.
- Loose soil is half way between level and upright, so a picture is laid on it from above, from the side or aslant, whichever is stretched least.
- **Clods and crumbs** (`render/clods`) lie on heaps, in holes and around them.
  Which ones is worked out from the place and from the change of the ground there: nothing of it is stored or sent, and everybody sees the same ones.
  They show the earth on which they lie, as if it bulged there.
- **The photos do not show earth from half a metre away.**
  `soil` and `subsoil` are made from two photo scans of Poly Haven, both by Rob Tuytel: [Brown Mud 02](https://polyhaven.com/a/brown_mud_02) and [Brown Mud Dry](https://polyhaven.com/a/brown_mud_dry).
  Poly Haven gives all of its scans away under [CC0](https://polyhaven.com/license) (looked up on 28 December 2026).
  `tools/scans.py` names them, downloads them the first time, and checks that they are still the same files.
  They are not in the repository, only the textures made from them.
- `soil` is also the bare earth of banks and paths, and mud on wood.
- The photo of the loam wall is not sharp enough for a nose in front of it: the grain of `clay` comes from Brown Mud 02 (`fine_grain`), all else in it from the photos.

## Risks

| Risk | Answer |
| --- | --- |
| One sees that a picture repeats | One dark place in it is enough, it shows as rows of spots from afar: the tools level each finished picture of the ground (`SPOTS`), and noise in the shader brings the broad differences back. Leaves also use two shifted copies that take turns |
| Leaves on a slope look like stripes | The kind of leaves changes over metres, and the border of old leaves is nearly as light as the fresh ones |
| Noise that depends on the place on the ground stands upright on a wall, and one along `x + z` makes zebra stripes on every wall that runs the other way | The stains use noise in space (`solidNoise`) |
| A tile of a wall made from one root plate repeats its black holes as rows of dots | `clay` is a quilt of the loam wall, with colours pulled to their average (`calm` in `tools/texture_lib.py`); what is broad comes from the shader. Mirrored pieces showed as kaleidoscopes and V-shaped cracks, so there are none |
| Leaves and snow run up the foot of a wall in wedges, because light is smooth across the bend | Whether something can lie there is asked of the triangle too (`face` in `render/terrainMaterial.ts`), not only of the smooth normal |
| Black root earth covers metres of a rounded edge and looks like a carpet from afar | How far below the edge a place is counts straight out of the slope, and the stains go through the roots as well |
| A picture that is wound around a root plate gets drawn out to streaks at each lump, and to rays around the middle | Three flat sides instead of a ribbon; a test measures how much each triangle stretches it |
| Mud along all the water looks drawn, and is a nuisance | Ordinary mud comes and goes, with more on the inner sides of bends; deep mud only where the list says so |
| A shelf of mud changes where things lie, and all saved walks end | It keeps away from trees, boulders and fallen wood, which `tests/mires.test.ts` checks, and `forestMark` stays the same; loose rocks and sticks may lie in it |
| A tree beside the wallow moves with the layout, and its mud stays behind | `tests/wallow.test.ts` looks for a trunk of the same thickness at each of the places |
| Mud on a trunk looks like a coat of paint with a level edge | It fills the cracks of the bark first, sticks in patches and ends in single strokes; rain and leaves take some of it off again near the ground |
| What somebody left there in a walk from before the mud hangs in the air | A saved walk names the shape of the ground it was made for (`GROUND_SHAPE`); in older ones `readWalk` wakes what lies where the bank is lower now (`wornDownAt`: mostly a few centimetres, 21 at most, and up to 46 below torn-out trees), and it falls. All else sleeps on, or dams in the bed beside the mud would move |
| A hollow below a torn-out tree moves the tree itself, and all saved walks end | It begins behind the foot of the trunk and holds no tree, boulder or log, which `tests/uprooted.test.ts` checks together with the mark of the forest. `GROUND_SHAPE` went up, and things that lay there fall into it |
| Nobody gets out of a hollow at the foot of a hill | It is steep only below the wall of roots and shallow on the other side; a test walks out of each that can be reached |
| Heights read slowly: a function for each pixel stopped the page for a second | Plain loops in `reliefMaps.ts` |
| All pictures unpacked at once fill 240 MB, and phones close pages that take too much | Six surfaces at a time (`core/lanes.ts`), all of them read through one canvas |
| Colours for one season are wrong in another | Leaves are tinted by `litterTint`, grass by `uHerbs` |
| Many scoops at one spot make a cone, because high cells stay high | Which cells give more changes with every 4.5 cm of depth |
| Heaps that look natural make bad dams: with pits as deep as the lumps are high, a row of heaps was a third lower, and washed away after 45 seconds instead of 60 | Lumps only stick out. The lowest place of a row is a seventh lower than that of a smooth one with as much soil; a test measures it |
| Crumbs around a trench keep the water out of it | They are 2 cm high at most, and never fall into what is dug already; a test lets water into a trench |
| Clods lie in other places after a reload or for another player | They follow from the place and from the change of the ground alone; a test compares two players who know different stretches of the forest |
| The ground jumps under the shovel with every scoop | Its picture moves there within a quarter of a second. Whoever comes from afar, or could not see it, gets it as it is |
| After a long trench thousands of clods are looked up and drawn | The nearest 9000 crumbs and 1600 clods within 7 m, and fewer on lower quality; after a scoop two blocks of cells are looked up in each picture, not all at once. Whether a cell is sandy is asked only once, that takes longest |
| Half a layer of snow on the edge of a hole looks like a smear | The edge between snow and fresh earth is sharp |
| A scan is changed or taken down | Its checksum is in `tools/scans.py`, and the finished textures are in the repository |

## Tests

- `npx vitest run surfaces reliefMaps litterKinds barks mires wallow deepMud terrain quality`
- `npx vitest run land uprooted`: walls know their edges, and earth on root plates is as large as real earth.
- `npx vitest run ground digging roughDigging heapingUp trench looseSoil`: holes, crumbs and heaps, how they grow, and that no soil is lost.
- `npx vitest run dugMap clods bladeSoil`: how the picture follows the ground, which clods lie where, and soil on a shovel until it has landed or is in the bag.
- `npx playwright test walking settings tracks.spec`: all looks, prints and mud on bark.
- `npx playwright test digging`
