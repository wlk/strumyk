# The ground and its surfaces

What earth, leaves, moss, bark and stone look like from close by.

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

## Risks

| Risk | Answer |
| --- | --- |
| One sees that a picture repeats | One dark place in it is enough, it shows as rows of spots from afar: the tools level each finished picture of the ground (`SPOTS`), and noise in the shader brings the broad differences back. Leaves also use two shifted copies that take turns |
| Leaves on a slope look like stripes | The kind of leaves changes over metres, and the border of old leaves is nearly as light as the fresh ones |
| Noise that depends on the place on the ground stands upright on a wall | `cutAt` uses the way along the wall and the height |
| Mud along all the water looks drawn, and is a nuisance | Ordinary mud comes and goes, with more on the inner sides of bends |
| Heights read slowly: a function for each pixel stopped the page for a second | Plain loops in `reliefMaps.ts` |
| All pictures unpacked at once fill 240 MB, and phones close pages that take too much | Six surfaces at a time (`core/lanes.ts`), all of them read through one canvas |
| Colours for one season are wrong in another | Leaves are tinted by `litterTint`, grass by `uHerbs` |

## Tests

- `npx vitest run surfaces reliefMaps litterKinds barks terrain quality`
- `npx playwright test walking settings`: all looks.
