# Fallen leaves, tracks and ice

What boots do to the ground, and what comes down on it.

## Rules

- `BootMarks` records how deep a boot went into snow, earth and leaves.
  The ground shader shows each of them only where that material really is, so a mark on the edge of a snow patch is right on both sides.
  `Footwork` runs a `Gait` like the one that moves the visible boots, so every mark lies under a boot.
  In deep mud ([ground](ground.md)) the visible boots sink in, and every print is as deep as in soaked earth.
- Boots carry mud around (`player/dirt.ts`, `systems/boots.ts`).
  A sole takes it up from deep mud, wet earth and soil that was turned over, and leaves a share of it with every step, so prints get fainter.
  A print of mud lies on whatever the boot stood on: leaves, snow, and also trunks, stones and floors, which keep no other marks (`BootMark.on` is the height of that thing).
  Rain washes it off where it falls, which is not below a roof of mud ([building](building.md)), and so does water that covers it.
- What everybody sees of it is three numbers (`Dirt`): mud on boots and on trousers, and how high the cloth is wet.
  Whoever has just begun to walk is as dirty as in the photos, wading rinses the boots within seconds, and trousers only get clean in deep water.
  Moving water rinses, standing water leaves its own mud: nobody gets clean in a puddle.
- Prints of animals are only in deep mud (`world/animalTracks.ts`): roe deer that came to drink, foxes along the shore, wild boar through the mud and around their wallow.
  They were there before the player came; the animals that one meets leave none.
  They have a seed of their own and never change, so everybody finds the same ones, and they are neither saved nor sent.
- `WALKS` has the measures of trackers for each animal: the length of a step, how far apart the feet are, how deep they go in; `render/trackShapes.ts` has the shape of the foot.
- They have a small map of their own (`render/trackMap.ts`), so they never push out a mark of a boot.
  A boot covers them, they go with the mud where somebody digs or heaps up soil, and snow lies over them.
- `world/litter.ts` says how deep fallen leaves lie at every place.
  `sim/litter` keeps each leaf around the player: boots and things push it, it flies, comes to rest on the others or floats away.
  The boots are those of the picture, so leaves move once per picture, like the drifting ones on the water, and belong to the view.
  The rest of the simulation knows only how deep they lie (`looseDepth`), for the sound and for the kick.
- No leaf lies on ground that rises more than 1.3 m for every metre (`TOO_STEEP` in `world/litter.ts`).
  That is steeper than any bank of earth: it keeps the walls of the [canyon](canyon.md) free.
  What falls, flies or is kicked against such a wall slides down to its foot.
- Where water comes up, in a puddle or beside a stream that swells, leaves are soaked and lie on the bottom, where the picture of the ground shows them (`soakedLeaves.ts`).
  A few float: on still water they stay where they are and follow its level, a stream takes them along.
- `sim/leafFall` brings new leaves down from the trees around the player.
  How many let go follows the season (`EnvironmentState.leafFall`), the leaves that a tree still has, gusts and rain.
  Every leaf swings, tumbles or circles (`manners.ts`), lands on what is really there, and the boots of all players throw it up like the others.
  Like those it belongs to the view, so in a room everybody sees leaves of their own.
- `iceCover` says where water freezes, `IceSheet` how broken the ice is there.
  Everything that breaks ice goes through `Footwork.breakIce`.
  The shader draws the pieces from the same damage and the same limits (`LOOSE`).
- Ice has a strength, counted in kicks: it grows late with the frost, differs in patches of about a metre (`iceVariety`, seeded, the same for every player) and is less toward open water.
  A blow harms the ice by its share of that strength, a weight by the square of the share, and what is below `HOLDS` does nothing at all.
  So thick ice carries a walker for ever and still cracks under a kick, and thin ice gives way under a boot all at once.
- Ice has no collider.
  `Player` is told its height where it holds (`Carrying`) and stands on that: with more ice needed to step onto it than to stay on it, and only out of water that is shallow enough to step out of.
  Things do not lie on the ice: whatever falls on it with some weight goes through.

## Risks

| Risk | Answer |
| --- | --- |
| Boot marks need a finer picture than any map of the whole walk | The shader computes the shape of the sole; a small repeating map only says which marks are near. The oldest of 2048 marks goes first |
| A print on the floor of the tower also shows on the ground below it, and one on a trunk beside the trunk | Every mark knows the height of what it lies on. The ground shows only marks of the ground, a thing only marks at its own height |
| Mud on the boots of a player looks different for everybody | It travels with the pose like the steps do, in whole hundredths. The marks are deeds that the others repeat |
| All prints in the forest are brown | Dry earth and frozen mud do not stick, and after about six steps the soles are clean again |
| Prints of animals are deeper than wide, and look painted onto the mud | The shader follows the eye into the hole in six short steps, until it meets the wall or the water that stands in it |
| Prints of animals everywhere, like in a farmyard | One or two kinds of animals for each place, chosen by hand (`VISITORS`); a test counts the prints on a square metre |
| Every pixel of the ground pays for prints that are hardly anywhere | Only deep mud asks for them; elsewhere the shader does not even read their map |
| Thousands of loose leaves cost too much | Only within 5 to 8 m, in squares of 2 m with one draw call each; the graphics card reads the numbers of the simulation as they are. Further away the picture on the ground stands for them |
| One sees where the loose leaves end | The higher a leaf lies in its pile, the nearer to the player it shrinks away: deep piles get lower with the distance until only the ground is left. Kicked leaves go last, or on phones they would vanish where they land |
| A circle of another colour goes along with the player: the photo of the ground is paler and greyer than the leaves on it | Where they are not drawn, the ground takes on their mean colour (`LOOSE_TONE`), by the share of it that they would hide: `litterOver` tells every point of the ground how deep they lie there. Weak computers draw fewer leaves, so there the share is smaller (`layersOf`) |
| Leaves and the photo below them are darker and paler in other places | Both ask `patchy` |
| Kicked leaves pile up to towers | A leaf counts for the height of the heap as soon as it touches down, and slips down where the heap is steep |
| At the foot of a wall leaves dance on the spot: no leaves lie on the wall, so it looks like the lowest side of the heap | Sides that rise like a wall are left out when a leaf slips |
| Falling leaves are too far away to be noticed | Trees nearby lose more than those at the edge of the 26 m; the air is full of them already when the player arrives |
| Leaves that came down vanish, or fill the forest | They lie until their room is needed; the one that lies longest and furthest away goes first, and their colour turns into that of the others |
| A fallen leaf hangs in the air when boots sweep away what is below it | It looks for its bed about ten times a second, and falls again |
| Sticks get lost in deep leaves | Whatever lies there has pressed the leaves around it flat, over a wider strip where they are deeper |
| Ice that breaks under every step is only a picture of ice | It has a strength per place; below a share of it (`HOLDS`) a load does nothing. Walker, jump, kick, tool and falling thing differ only in how much they weigh on it |
| A walker crosses thin ice unharmed, because every boot comes down on a new place | A weight harms by the square of its share: where ice is much too thin, one step is enough. A blow stays linear, so the thickest ice takes several kicks and not one more than five |
| Nobody can tell thin ice from thick ice | The picture reads the same patches (`IceSheet.patchAt`, one small map for the whole stream): thin ice is darker and keeps no snow. Under a boot, ice that holds sounds dull, and ice that will not hold for long cracks at every step |
| The body is lifted onto ice from the bed of a deep pool, or by a jump from below | It steps up no more than `ONTO_ICE`; in the air it only lands on ice that it comes down on from above. Deeper water breaks the ice around the legs |
| The legs that are drawn reach through the ice for the bed, the own ones and those of others | The bodies in the picture ask `Footwork.footingAround` like the steps do; of another player the height of the feet tells whether they are on the ice |
| Ice flickers between carrying and not at the rim of a hole | Stepping onto it needs more ice than staying on it (`CARRIES`) |
| Steps on ice that holds flood the other players with deeds | A boot on ice that holds changes nothing and tells nothing; only harm is repeated, with the kind of load |

## Tests

- `npx vitest run bootMark dirt muddyBoots togetherMud animalTracks trackMap litter leaf soakedLeaves fallingLeaves Leaves tests/ice onIce playerOnIce footwork tests/steps irregularSteps`
- `npx playwright test leaves ice walking muddyBoots tracks.spec`
