# Trees, bushes and dead wood

How they grow is in `world/treeGrowth.ts`, the kinds in `world/treeSkeleton.ts`.
What lies on the ground is in `world/deadwood.ts` and `world/spots/timber.ts`, and what is left on it in `world/woodDetail.ts`.
The picture is in `render/treeRenderer.ts`, `render/tubes.ts`, `render/foliage.ts` and `render/sprays.ts`.

## Rules

- Trees follow what real ones do, not what looks busy:
  - Where a branch forks, the areas of the parts add up to the area before (Leonardo's rule), and the thicker part keeps the direction.
  - Broad-leaved trees lose their leader: the trunk forks into rising limbs. Alders keep it (`fork` and `tops` of a species).
  - Limbs sag under their weight, and their tips turn up to the light.
  - Upright wood branches all around, level wood to the left and right. Young trees in the shade hold their twigs flat (`flat`).
  - Below the crown the shade killed the limbs: only stubs are left (`stubs`).
  - Main roots leave the trunk as ridges and dive into the ground.
- Trunks below 3 m and the nodes of solid wood belong to physics, water and saved walks.
  Everything else on trees and wood is only drawn: nobody bumps into a twig.
- Whoever moves through wet twigs brushes the water off them (`sim/wetTwigs.ts`, `game/systems/brushing.ts`).
  What a tree carries is in `Forest`; `WetTwigs` only knows which of its twigs somebody has emptied, and fills them as fast as rain and mist fill a shaken tree.
  Drops are counted by the way that a body goes along a twig, not by time: whoever stands still brushes nothing off.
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

## Tests

- `npx vitest run wetTwigs brushing`: which twigs drop how much on whom, alone and in a room.
- `npx vitest run treeGrowth treeFoot woodDetail woodTubes tubes`: how trees grow, paws on the bark, limbs of fallen wood, ridges and splinters.
- `npx vitest run uprooted uprootedWalk`: walls of earth that stick in the ground, hollows behind them, and somebody who walks around both.
- Look at the crowns against a clear sky (`?season=lateAutumn&weather=clear`), at a hazel close by, and at a fallen trunk from both ends.
