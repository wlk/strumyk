# The ground and its surfaces

What earth, leaves, moss, bark and stone look like from close by, and where the banks are deep mud.

## Rules

- Every surface comes from the photos as two pictures: its colours, and how high each point is.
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
- Steep ground is a cut through the earth: black and full of roots below the edge, then grey soil with layers of ochre clay, dark at the foot.
- Trees of one kind differ in their bark (`render/barks.ts`).
  Beeches are always smooth.
- Deep mud lies at the ten places in `world/mires.ts`, all beside slow water, about 4 % of the banks.
  They are chosen by hand, so that no tree, boulder or place from the photos stands in one.
  Each of them has its visitors, whose prints one can find there ([tracks](leaves-and-tracks.md)).
- The mud is flat and lies just above the usual level of the water.
  `flattened` only takes ground away and only there; everywhere else the shape of the ground is what it was.
- Mud never holds the player.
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

## Risks

| Risk | Answer |
| --- | --- |
| One sees that a picture repeats | One dark place in it is enough, it shows as rows of spots from afar: the tools level each finished picture of the ground (`SPOTS`), and noise in the shader brings the broad differences back. Leaves also use two shifted copies that take turns |
| Leaves on a slope look like stripes | The kind of leaves changes over metres, and the border of old leaves is nearly as light as the fresh ones |
| Noise that depends on the place on the ground stands upright on a wall | `cutAt` uses the way along the wall and the height |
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

## Tests

- `npx vitest run surfaces reliefMaps litterKinds barks mires wallow deepMud terrain quality`
- `npx playwright test walking settings tracks.spec`: all looks, prints and mud on bark.
