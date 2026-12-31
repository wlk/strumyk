# Trees, bushes and dead wood

How they grow is in `world/treeGrowth.ts`, the kinds in `world/treeSkeleton.ts`, and where the bushes stand in `world/bushes.ts`.
What lies on the ground is in `world/deadwood.ts` and `world/spots/timber.ts`, and what is left on it in `world/woodDetail.ts`.
The picture is in `render/treeRenderer.ts`, `render/treeCrowds.ts`, `render/tubes.ts`, `render/foliage.ts` and `render/sprays.ts`.

## Rules

- Trees follow what real ones do, not what looks busy:
  - Where a branch forks, the areas of the parts add up to the area before (Leonardo's rule), and the thicker part keeps the direction.
  - Broad-leaved trees lose their leader: the trunk forks into rising limbs. Alders keep it (`fork` and `tops` of a species).
  - Limbs sag under their weight, and their tips turn up to the light.
  - Upright wood branches all around, level wood to the left and right. Young trees in the shade hold their twigs flat (`flat`).
  - Below the crown the shade killed the limbs: only stubs are left (`stubs`).
  - Main roots leave the trunk as ridges and dive into the ground.
- Trunks below 3 m and the nodes of solid wood belong to physics, water and saved walks.
  Everything else on trees and wood is only drawn: a twig stops nobody, but it gives way.
- **Nobody walks through twigs as if they were not there** (`sim/bentTwigs.ts`, `game/systems/bending.ts`).
  They are taken along and pushed aside, part before the face, and swing back behind the walker.
  Which twigs there are is not known to the simulation: it only says around which places they bend, at most twelve, and `bentAside` says how.
  The shaders of wood, leaves and small plants do the same for every corner of them (`render/bending.ts`), so nothing is worked out twig by twig.
- How far wood gives way follows from how thin it is there and how far it is from what holds it (`gives` of a node): trunks stand, rods and twigs go along, and leaves with their twig.
  Plants on the ground lean over as a whole, away from the feet.
- What is nearer to the eyes than a hand is long fades (`CLOSE`): the camera would cut it open.
- Others in a room bend twigs too, and so does the camera of the flight. Nothing of it is saved or sent, because everybody knows where the others are.
- Whoever moves through wet twigs brushes the water off them (`sim/wetTwigs.ts`, `game/systems/brushing.ts`).
  What a tree carries is in `Forest`; `WetTwigs` only knows which of its twigs somebody has emptied, and fills them as fast as rain and mist fill a shaken tree.
  Drops are counted by the way that a body goes along a twig, not by time: whoever stands still brushes nothing off.
  The same way makes them rustle, and a twig that touches the face now and then leaves a bit of itself on the [lens](lens.md).
- `woodDetail` has random numbers of its own, made from the place of the wood.
  So limbs and stubs can change without moving the forest, and no saved walk ends.
- Solid wood is drawn as thick as its nodes say (`render/woodTubes.ts`), because bodies, water and fungi go by them.
  Limbs and roots that are only drawn stay thinner than an arm. Those of torn-out trees may be thicker, because they lie on what is solid.
- The shape of the foot of a trunk is in `world/treeFoot.ts`, for the picture and for the squirrels that run over it.
- Leaves fall one by one: each leaf of a spray has a number, and `isGone` in `foliage.ts` compares it with how many are left.
- Fallen trunks keep limbs only toward their thin end and at their sides.
  The top stays free, because people walk there. Very mossy trunks lay long enough to lose all but the stubs.
- A tree that a storm tore out has its roots at its foot (`world/uprooted.ts` lists the five along the stream; those on the land beside it have no hollow, see `world/land/timber.ts`): a wall of earth, jagged above and broad below, which still sticks in the ground.
  The trunk parts into main roots that run over its front, some roots on its sides still go into the ground, and thin pale ones hang from its edge.
  Behind it, where the tree stood, is a small hollow that fills with leaves. `hollowDepth` is part of `terrainHeight`, so feet, things and picture agree.
- The wall is a surface of its own (`world/rootWall.ts`, `render/earthWall.ts`), and most roots are only drawn (`world/plateRoots.ts`). Solid is what is inside the wall: thin capsules, close enough that nobody gets through. Their number belongs to saved walks, so they end a little inside the jagged edge, and a stone can fly through its outermost peaks.
- People saw trees off low and storms break them higher: stumps are flat, snags and broken logs have splinters.
- No tree stands in a pond or in the lake, nor so low beside one that its roots would drown (`isFlooded` in `world/pools.ts`).
  The dead trees of the beavers stand along the shore.
- **Nobody sees how a tree gets simpler with the distance** (`render/treeDetail.ts`).
  Its leaves have no versions: their number follows the distance, one by one, and the fewer there are the larger is each, so that the crown stays as dense.
  Its wood has three: with all twigs close by, with every third one, bolder, further away, and a sketch from 46 m on.
  Where one takes over from another both are there for a metre and a half, and twigs and branches come and go one after the other.
  The graphics card works this out for every tree in every picture; the lists of trees only say which versions may be needed until they are made anew.
- **Trees outside of the picture are not drawn for the eyes** (`isSeen` in `render/treeRenderer.ts`).
  An outline in storeys of three metres (`render/treeOutline.ts`) says how much room a tree of a shape takes, so a trunk behind the player is out although its crown hangs over them.
  They stay in the lists behind the others, for the shadows that they throw into the picture and for the water.
- A new kind of tree goes to the end of `SPECIES`, because the seeds of the shapes count the places there.
  It needs a row in `BARKS`, and one in `LEAVES_BELOW` if its leaves should cover the ground.

### Bushes

- Each kind has an outline that one knows from afar: elder is a fountain of coarse shoots, hawthorn a dense dome, dogwood a broom of thin rods, bramble a mound of canes that bend to the ground (`arch`), and juniper a column.
- They grow in small groups, each kind in its own `Niche` (see [places](places.md)), and never where one looks along the stream as in the first photos.
  A bit more variety is the aim, not a garden: whoever adds a kind to `BUSHES` takes some of the places of the others.
- They are planted last and have random numbers of their own, one set for every square.
  So trees, wood and loose things keep their places, and a change in one square leaves all others alone.
- People walk through canes and rods, and around the rest: what is solid follows from the thickness, as with trees (`trunkPieces`).
  A test looks for a free way along both banks.
- Trees share the colours of the season. Bushes have their own (`render/bushLooks.ts`): fresh, full and turned leaves, twigs, and the berries of the hawthorn.
- `leavesLeft` tells how many leaves a tree or bush still has. Ask it instead of the season.
  An `evergreen` share never falls: all of the juniper, a third of the bramble.

## Risks

| Risk | Answer |
| --- | --- |
| A new shape of wood ends all saved walks | `forestMark` knows only the number of nodes and the first node of a piece; both stay, and so does the order of the random numbers in `makeWood` |
| Fine twigs cost too much | They are ribbons of two triangles that turn to the eye, with a cheap material (`createTwigMaterial`) and without shadow. Far trees draw every third one, and none while they are full of leaves; sketches have none |
| Twigs vanish or turn into dots | Ribbons turn to the eye in the shader. Thinner than a pixel, they fade instead of getting thinner |
| Bare crowns wear a veil of half transparent leaves | Leaves are taken away before the edge of the texture is sharpened, and sprays with few leaves vanish in the distance |
| Moss is drawn out to streaks on steep sides | It is laid around the wood like the bark |
| A limb grows over fungi, which vanish inside it | `grownOn` leaves out limbs that touch one of `fungiOnWood` |
| Drops from touched twigs fall behind somebody who walks, who never sees them | A touched twig shakes those beside it on the same tree, up to about a metre around the body (`SHAKES`) |
| Looking for touched twigs costs time in every step | The twigs within reach are looked for once per metre, and the high ones are left out before anything is turned |
| Birds sit on twigs that cannot carry them | Twigs are kept apart from `branches`, where birds look for a perch |
| Trees behind the player cost as much as those ahead, because all of a kind are one mesh | Those in the picture come first in every list, and each viewer draws only as many as they see (`drawShares`). With it a fifth of all calls went away, which had drawn nothing |
| More kinds mean more draw calls, and there were none to spare | The water has trees of its own (`mirrored`, in `LAYERS.simple`): one coarse mesh of wood and one of leaves for each kind, and bushes only close by. A bush draws its twigs with its wood and casts a shadow only close by. Drops are left out on dry days |
| Every kind and level of detail is a crowd whose numbers go to the graphics card in every frame | Only crowds in which a tree has moved, or got wetter or whiter, are sent again (`NOTICED`). Trees rest most of the time |
| Coarse trees in the water look thin when they are bare | They keep all their branches, as ribbons. Only the finest twigs are missing |
| Low bushes in the distance cost as much as trees and nobody sees them | They end sooner the lower they are (`LOW`), and lose their leaves one by one on the last metres, so that none springs up |
| A tree is exchanged for another one when somebody gets closer | It was: leaves of another size and number, other twigs, all at once at 20 m. Now everything changes bit by bit, and `tests/treeDetail.test.ts` walks up to a tree and allows no step |
| All sixteen places for numbers of a corner are in use, and the shader has to know how much a twig matters | It is told by whole turns of the phase in which the wood sways, which make no difference there (`phaseOf`) |
| Dark leaves mirror the sky, and a whole twig looks like grey paper, or white against the sun | Every leaf of a bush turns its own way (`uTurn`), and no leaf at all is lit as if it faced away from the eye |
| A rod passes right through the face of whoever walks into it | Twigs part beside the middle of the body (`PARTING`), most of them to the side of their own trunk, and mostly to the sides instead of ahead. Tests walk through rods at every distance |
| A twig is torn apart where the push changes, or folds back on itself | The push has no jumps and ends softly at 1.15 m. A test compares neighbours, and none may pass another |
| Twigs jump when somebody turns round, or time runs back between two pictures | What takes them along follows the body with a delay, and the loop never hands out an earlier moment than before (`game/shell/loop.ts`) |
| Every corner of the forest asks whether somebody is near | One comparison with a circle around all of them is enough for nearly all (`nobodyNear`) |
| Berries need a material of their own | They are pieces of ribbon, told from wood by a height below the foot (`FRUIT`). A mark in the texture coordinates turned stumps black, whose bark is laid out by the place in the world |

## Tests

- `npx vitest run wetTwigs brushing`: which twigs drop how much on whom, alone and in a room.
- `npx vitest run bentTwigs`: how they give way, part before the face and swing back.
  In the forest: walk into the hazel at `__strumyk.standAt(14.8, -11)`, and look back at it.
- `npx vitest run pools`: which trees stand near still water.
- `npx vitest run treeGrowth treeFoot woodDetail woodTubes tubes`: how trees grow, paws on the bark, limbs of fallen wood, ridges and splinters.
- `npx vitest run uprooted uprootedWalk`: walls of earth that stick in the ground, hollows behind them, and somebody who walks around both.
- `npx vitest run bushes`: the outline of each kind, where it grows, room around it, and which leaves stay.
- `npx vitest run treeRenderer treeDetail edges`: which trees the picture draws, which the water, that resting trees are not sent again, and that nothing changes at once for somebody who walks up to a tree.
- `npx vitest run undergrowth`: the small plants below them, see [places](places.md).
- Look at the crowns against a clear sky (`?season=lateAutumn&weather=clear`), at a hazel close by, and at a fallen trunk from both ends.
- Look at each bush in all five seasons: dogwood is red in the snow, hawthorn white in May, juniper always green.
