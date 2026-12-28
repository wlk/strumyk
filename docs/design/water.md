# Water and splashes

The solver is `sim/waterSim.ts`, what lies in the water is worked out in `sim/blockage.ts`, and `sim/streamWater.ts` joins both to the stream.

## Rules

- A splash is worked out by the simulation, drop by drop (`sim/spatter.ts`): where each one leaves the water, how it flies and where it comes down.
  The picture draws exactly these drops, so a wet mark appears where a drop was seen to land.
  The splash event carries them.
  Only the fine spray around them belongs to the picture alone.
- `WetMarks` keeps the water that landed on dry ground.
  All marks dry at one pace that follows the weather, so there is one reading of how much has dried and every mark knows the reading at which it is gone: nothing is updated mark by mark, and the map for the shaders (`render/wetMap.ts`) is only written when a drop lands.
- `Silt` is the mud that a splash churns up.
  It lives in the cells of the water, drifts with the flow, spreads, sinks, and costs nothing while the water is clear.
  Whatever makes a splash goes through `Splashes.splash`: drops, wet marks and silt come from there together.
  Boots and the shovel churn up the bed as well (`systems/churning.ts`).
  A boot raises more from deep silt than from clean sand (`terrainMasks`), and more at a run than on careful feet; the shovel clouds the water wherever it works.
  Both listen to the events of a step and of soil, and those of other players come the same way, so the water is brown for everybody in a room.
- Water that has run the same way for a while is worked out in every fourth step only, column by column in turns (`WaterSim.takeTurns`).
  Whatever changes the water from outside has to `stir` it there: `WaterSim` does that by itself for water that is added, for splashes and for a new flow, `StreamWater` for a new bed.
  Things that come and go need not: they close the way of the water bit by bit, so steady water notices them within four steps.
- `Blockage` only works out the cells of what has come, gone or moved since the last time.
  It knows an obstacle by its identity: one that has not changed must stay the same object, and one that has changed must be a new one.
- Wood that is stuck in the stream sleeps, and the water leaves it alone until the water around it changes (`keepsAwake` in `physics/buoyancy.ts`).
  It never counts as lying still for good: saved walks and other players hear that it is on its way.

## Risks

| Risk | Answer |
| --- | --- |
| Water solver blows up at depth | Substeps from the deepest cell, smoothed fluxes, Froude cap |
| Drying cells create water | Outflow of each cell is limited to what it holds; mass balance is tested |
| Dam never fills or never overflows | Blockage per 5 cm layer, small leaks, gaps clog over time |
| Floating sticks block the flow that moves them | Only items that lie still hold back water |
| Dams leak because the table of blocked cells is full | Capacity test on the full world |
| Wet marks are smaller than the cells of the ground, and hundreds dry at once | A map of 2 cm cells around the player holds for each cell the reading of `dried` at which it is dry. Drying is one number for the shaders; the oldest of 2048 marks goes first |
| Marks of a splash lie where no drop fell | The drops are simulated, not drawn at random: picture and marks use the same flights. Price: a hundred flights are followed in the step of the splash |
| Silt would have to be moved in every cell of a stream of 1.1 km | Only the cells between the first and last muddy one of each column are looked at, 15 times a second, and none while the water is clear |
| Most of the stream runs the same way for minutes, and costs as much as a flood | Steady columns take turns. A step of theirs counts for all that were left out, so nothing is lost and no wave gets slower |
| Steady water does not notice that something has changed | `stir` lets those columns answer at once, and a wave wakes the next ones. `tests/steadyWater.test.ts` compares with water that never rests |
| The gaps of dams clog in every step, although it takes minutes | They clog every 6 seconds, by as much |

## Tests

- `npx vitest run tests/water faces steadyWater blockage rasterize drift dam flow trench splash spatter silt brownWater wetM`: also the balance of the water, dams in the real stream, drops one by one.
- `npx playwright test digging`
