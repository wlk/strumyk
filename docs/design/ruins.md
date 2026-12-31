# The ruins of the tower

Everything about them is in `world/ruins`, and `world/site.ts` says where they stand.

## Rules

- The ruins are described once, in `world/ruins`: walls with openings give both the colliders and the single stones that are drawn.
  `world/site.ts` says where they stand and levels the ground for them.
- `daylightAt(p)` tells how much light of the sky gets into the tower.
  The shaders use the same formula and numbers (`render/daylightShader.ts`), so light, haze, snow, rain and the exposure of the eye agree with each other.
- Ivy, ferns and grass of the ruins belong to `world/ruins` too (`ivy.ts`, `growth.ts`): they know the walls, their broken edges and their doors, and stay out of the way of people and of the view from the top.
- The jackdaws on the tower are a function of the time since they were startled (`sim/jackdaws.ts`).
  The picture only reads it.
- Nobody falls from the tower.
  That is a rule of the body and not a wall (`player/brink.ts`): in the tower it does not go where nothing carries a foot within a metre below the last foothold, so it follows the floors, stairs and walls as they are built, and things still fly over every edge.
  The fallen tree is left out: there one balances.
  The edge of the [canyon](canyon.md) holds people back in the same way.

## Risks

| Risk | Answer |
| --- | --- |
| Character controller does not climb steps of 20 cm | The player walks on a smooth slope along each flight, things lie on the real steps |
| Somebody walks or jumps off the tower and lands on their feet six metres below, as if nothing had happened | In the tower the body stops at every edge with more than a metre below it, and goes on along it; tests press on over every edge walking, running, jumping and crouching, and measure the deepest fall |
| The edge holds for a moment and then lets go: right at it the same place carries in one step and not in the next | What already hangs over an edge may go back, but whether it does is asked a little wider than whether a step leads over it |
| Somebody comes to the rim from outside, up the stairs or off the fallen tree, stops in those few centimetres and never gets away: no slow step is long enough to reach hold | A boot without hold may go wherever hold lies near ahead, and nowhere else; a test starts every few millimetres around the rim and walks back, also crouching |
| A gap between two planks counts as an edge and bars the way | A boot finds hold 15 cm around: narrower gaps are stepped over. Stubs of beams and the sapling in the hole carry nobody |
| Nobody finds the tower | It shows above the bank between the trees, a trodden trail leads to its door, a short notice. No tree stands in the lines from the stream to the wall with the door (`VIEWS`): a test counts the places of the walls that are seen from there |
| From the top one sees only mist and stones | The mist gets thinner for eyes high above the ground; the walls have gaps toward the stream and the pond, and tests look through both |
| Thousands of ivy leaves cost too much | One draw call with 4 triangles per leaf; from far away fewer and larger ones |
| The ruins change the forest that people know | The forest grows as before; only trees in the way are taken out afterwards |

## Tests

- `npx vitest run ruins jackdaws shelter trunks tubes`: also walking up the tower, over the fallen tree, and on past every edge.
- `npx playwright test ruins`
