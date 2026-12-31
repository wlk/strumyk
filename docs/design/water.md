# Water and splashes

The solver is `sim/waterSim.ts`, what lies in the water is worked out in `sim/blockage.ts`, and `sim/streamWater.ts` joins both to the stream.

## Rules

- A splash is worked out by the simulation, drop by drop (`sim/spatter.ts`): where each one leaves the water, how it flies and where it comes down.
  The picture draws exactly these drops, so a wet mark appears where a drop was seen to land.
  The splash event carries them.
  Only the fine spray around them belongs to the picture alone.
- `WetMarks` keeps the water that landed on dry ground.
  All marks dry at one pace that follows the weather, so there is one reading of how much has dried and every mark knows the reading at which it is gone: nothing is updated mark by mark, and the map for the shaders (`render/wetMap.ts`) is only written when a drop lands.
- Water holds whoever wades (`player/wading.ts`): the share of the speed that is left follows from the depth, by one curve for gravel and one for soft beds (`softBed` in `world/mires.ts`).
  Soft are ponds, the lake, deep mud, and all ground outside the bed of the stream: a puddle or a flooded bank.
  There a walker keeps half of the speed up to the ankles and a quarter up to the knees, and gets going slowly.
  Jumping does not help: in the air the boots keep the pace that they left the water with.
  Nobody is ever held for good.
- `Silt` is the mud that a splash churns up.
  It lives in the cells of the water, drifts with the flow, spreads, sinks, and costs nothing while the water is clear.
  Whatever makes a splash goes through `Splashes.splash`: drops, wet marks and silt come from there together.
  Boots and the shovel churn up the bed as well (`systems/churning.ts`).
  A boot raises more from deep silt than from clean sand (`terrainMasks`), and more at a run than on careful feet; the shovel clouds the water wherever it works.
  Both listen to the events of a step and of soil, and those of other players come the same way, so the water is brown for everybody in a room.
  Soil that the stream takes away by itself clouds it as well (`sim/sediment.ts`).
- Whoever comes down in water after a jump, runs through it or kicks it makes a splash like any other (`systems/paddling.ts`).
  Calm steps only make rings: a walk stays quiet.
  Only boots do that, and only where they reach the water: not a stick that is swung over it, nor a kick on the footbridge.
  The splash of a kick follows the boot (`Footwork.kickedTip`, `player/kickedBoot.ts`): it comes in the step in which the toes leave the water or something stops them, at that place and with their speed.
  A kick that meets nothing else sweeps low through shallow water, as it does through leaves.
- Rain stands in the hollows of the ground and in holes that somebody dug (`systems/rainwater.ts`).
  There is one number for the whole forest, how many metres of rain have gathered (`sim/rainfall.ts`); it follows the weather, and every season has some that never dries (`standingRain`).
  How high the water stands in a hollow follows from that number and the shape of the hollow, so nothing is kept for single puddles: a saved walk holds the one number, and so does the answer to a player who comes into a room.
- `sim/hollows.ts` finds the hollows: ground that is filled up to where water would run away.
  The stream takes all water that reaches it, so hollows end at its bed (`sim/streamBed.ts`).
  They are looked for in stretches of 4 m around the player, a small portion in every step, and again where the ground has changed, but no stretch more often than every second and a half.
  Only those worth a look hold rain (`NATURAL` in `rainwater.ts`), but every hole that somebody dug does.
  A roof of mud keeps its share away: what falls beside it still runs down to what is below it.
- The water of a puddle is ordinary water of the solver that rests (`WaterSim.rest`): it lies outside of the cells that are worked out, and costs nothing.
  Steps, things and ice find it like all water.
  Whatever touches it (`disturb`, a changed bed) wakes it, and `sim/rainPools.ts` puts it to rest again when it is calm.
- The picture draws the moving water of each column, and beside it the puddles, in pieces (`render/waterBands.ts`), as far as it shows them ([picture](picture-and-sound.md)).
  Water that rests is smooth, and dark like everything that stands on old leaves.
  What it mirrors is told in [picture](picture-and-sound.md).
- Water that has run the same way for a while is worked out in every fourth step only, column by column in turns (`WaterSim.takeTurns`).
  Whatever changes the water from outside has to `stir` it there: `WaterSim` does that by itself for water that is added, for splashes and for a new flow, `StreamWater` for a new bed.
  Things that come and go need not: they close the way of the water bit by bit, so steady water notices them within four steps.
- `Blockage` only works out the cells of what has come, gone or moved since the last time.
  It knows an obstacle by its identity: one that has not changed must stay the same object, and one that has changed must be a new one.
- Wood that is stuck in the stream sleeps, and the water leaves it alone until the water around it changes (`keepsAwake` in `physics/buoyancy.ts`).
  It never counts as lying still for good: saved walks and other players hear that it is on its way.
- Mud on wood holds the water back like a rock of the same shape, and so does wood that somebody stood up ([building](building.md)).
  It has no gaps that would have to clog.

## Risks

| Risk | Answer |
| --- | --- |
| Somebody who wades stands still for ever where the shore begins to rise | The body is pressed to the ground less, by as much as the water slows it down (`PRESS` in `player.ts`), or it would slide back as fast as it gets on; `tests/wading.test.ts` walks out at the places where this happened |
| Water solver blows up at depth | Substeps from the deepest cell, smoothed fluxes, Froude cap |
| Drying cells create water | Outflow of each cell is limited to what it holds; mass balance is tested |
| Dam never fills or never overflows | Blockage per 5 cm layer, small leaks, gaps clog over time |
| Floating sticks block the flow that moves them | Only items that lie still hold back water |
| Dams leak because the table of blocked cells is full | Capacity test on the full world |
| Wet marks are smaller than the cells of the ground, and hundreds dry at once | A map of 2 cm cells around the player holds for each cell the reading of `dried` at which it is dry. Drying is one number for the shaders; the oldest of 2048 marks goes first |
| The water flies up before the boot is there | The event that a leg begins to swing comes a tenth of a second before the boot is ahead of the body, so nothing may splash on that. A test compares place and moment of the splash with the boot that is drawn |
| Marks of a splash lie where no drop fell | The drops are simulated, not drawn at random: picture and marks use the same flights. Price: a hundred flights are followed in the step of the splash |
| Silt would have to be moved in every cell of a stream of 1.1 km | Only the cells between the first and last muddy one of each column are looked at, 15 times a second, and none while the water is clear |
| Somebody in a room sends steps without end, and every one of them goes on giving off silt | A bed is churned up at a hundred places at most, the newest ones: more than four runners cause |
| Most of the stream runs the same way for minutes, and costs as much as a flood | Steady columns take turns. A step of theirs counts for all that were left out, so nothing is lost and no wave gets slower |
| Steady water does not notice that something has changed | `stir` lets those columns answer at once, and a wave wakes the next ones. `tests/steadyWater.test.ts` compares with water that never rests |
| The gaps of dams clog in every step, although it takes minutes | They clog every 6 seconds, by as much |
| Hundreds of puddles are worked out for ever | Water that rests is not worked out at all, and a look at its level comes four times a second, only near the player. A step takes as long as without puddles |
| A puddle never comes to rest, because its thin edge creeps on | Calm is what moves slower than `CALM`; then it is levelled, and what is left thinner than a film counts as wet ground |
| The search for hollows holds up a step | It goes on in portions of about an eighth of a millisecond. Only where a player arrives all of it is done at once, before the first picture |
| Puddles rise or vanish before the eyes of whoever has just come | Beyond 45 m, after a jump, a reload or a change of the weather by hand the water is there at once |
| Every dent of the forest floor becomes a puddle | Hollows less than 4.5 cm deep or smaller than a third of a square metre take the rain at once: that leaves about one puddle every five metres |
| A long trench is cut open far from its deepest place, and rain goes on filling it to the old brim | Every hollow that touches the changed ground is searched again, wherever it is looked after (`RainPools.reshape`) |
| A dam washes away for minutes and changes the ground several times a second: every change begins the search anew, it is never done, and a hole beside the dam stays dry | A search is finished although the ground changed meanwhile, which finds too little rather than too much, and the next one waits (`REST`). That is also half the work |
| Leaves stand out of the water of a puddle | Water soaks the leaves that it reaches: they sink one by one, a few float ([leaves](leaves-and-tracks.md)) |

## Tests

- `npx vitest run tests/water wading faces steadyWater blockage rasterize drift dam flow trench splash spatter silt brownWater wetM hollows rain restingWater paddling`: also the balance of the water, dams in the real stream, drops one by one.
- `npx playwright test puddles digging`
